import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { getDb, rows, sql, withTransaction } from "../db";
import { AppError } from "../errors";
import { toPaise } from "@/shared/money";
import type { OnlineOrder, OnlinePaid } from "@/shared/schemas/billing";
import { audit } from "../scheduling/bookings";
import { recordPayment } from "./index";

// A farmer pays online with Razorpay from their own page. Razorpay says the money came, so staff need not check it.
// Nothing the phone says is believed: the signature is checked here, and the amount and the farmer are read from Razorpay.

/** Kept in the audit log: a payment window was opened, and its money was counted. */
const [ORDERED, COLLECTED] = ["payment.online_started", "payment.online_received"];

/** Razorpay takes no more than this in one payment. */
const MOST_PAISE = 50_000_000;

function keys(): { id: string; secret: string } | null {
  const [id, secret] = [process.env.RAZORPAY_KEY_ID?.trim(), process.env.RAZORPAY_KEY_SECRET?.trim()];
  return id && secret ? { id, secret } : null;
}

/** Null without keys: then no button is shown. With a test key no real money moves, and the page says so. */
export function onlinePay(): { test: boolean } | null {
  const found = keys();
  return found && { test: found.id.startsWith("rzp_test_") };
}

const failed = () => new AppError(502, "ONLINE_PAY_DOWN", "Online payment is not working right now. Pay by UPI or cash instead.");

async function razorpay<T>(path: string, body?: object, wait = 12_000): Promise<T> {
  const key = keys();
  if (!key) throw failed();
  try {
    const response = await fetch(`${process.env.RAZORPAY_URL || "https://api.razorpay.com"}/v1/${path}`, {
      method: body ? "POST" : "GET",
      headers: { authorization: `Basic ${Buffer.from(`${key.id}:${key.secret}`).toString("base64")}`, "content-type": "application/json" },
      ...(body && { body: JSON.stringify(body) }),
      cache: "no-store",
      signal: AbortSignal.timeout(wait),
    });
    if (!response.ok) throw new Error(`Razorpay answered ${response.status} to ${path.split("/")[0]}`);
    return (await response.json()) as T;
  } catch (error) {
    console.error(error);
    throw failed();
  }
}

/** Starts a payment for everything this farmer owes. */
export async function startOnline(farmerId: number): Promise<OnlineOrder> {
  // Money already paid counts first, so nobody pays the same bill twice.
  await collectOnline(farmerId);
  const [farmer] = await rows<{ due: string; name: string; phone: string }>(
    getDb(),
    sql`SELECT fb.balance_due::text AS due, f.full_name AS name, f.phone FROM farmer f JOIN farmer_balance fb ON fb.farmer_id = f.id WHERE f.id = ${farmerId}`,
  );
  const amount = Math.min(Number(toPaise(farmer?.due ?? "0")), MOST_PAISE);
  if (!farmer || amount < 100) throw new AppError(409, "NOTHING_DUE", "There is nothing to pay.");
  const order = await razorpay<{ id: string }>("orders", { amount, currency: "INR", payment_capture: 1, receipt: `khata-${farmerId}-${Date.now()}`, notes: { farmerId: String(farmerId) } });
  await withTransaction((tx) => audit(tx, { id: null }, ORDERED, "farmer", farmerId, { orderId: order.id }));
  return { key: keys()!.id, orderId: order.id, amount, name: farmer.name, phone: farmer.phone };
}

type Payment = { id: string; order_id: string; amount: number; currency: string; status: string; method: string };

/** What Razorpay itself says about a payment the farmer's phone reported. */
async function checkPaid(farmerId: number, paid: OnlinePaid): Promise<Payment> {
  const wrong = () => new AppError(400, "PAYMENT_NOT_FOUND", "This payment could not be confirmed.");
  const expected = createHmac("sha256", keys()?.secret ?? "").update(`${paid.orderId}|${paid.paymentId}`).digest();
  if (!keys() || !timingSafeEqual(expected, Buffer.from(paid.signature, "hex"))) throw wrong();
  const [order, first] = await Promise.all([
    razorpay<{ notes: { farmerId?: string } }>(`orders/${paid.orderId}`),
    razorpay<Payment>(`payments/${paid.paymentId}`),
  ]);
  if (first.order_id !== paid.orderId || first.currency !== "INR" || order.notes.farmerId !== String(farmerId)) throw wrong();
  const payment = await take(first);
  if (payment.status !== "captured") throw wrong();
  return payment;
}

/** The bank may have agreed while the money was not taken yet. */
const take = async (payment: Payment) =>
  payment.status === "authorized" ? razorpay<Payment>(`payments/${payment.id}/capture`, { amount: payment.amount, currency: "INR" }) : payment;

/** Adds the payment to the farmer's account. The same payment sent twice is counted once. */
async function save(farmerId: number, payment: Payment): Promise<{ amount: string }> {
  const amount = (payment.amount / 100).toFixed(2);
  return withTransaction(async (tx) => {
    // A payment needs a receiver. Nobody in the office touched this one, so it goes to the owner's name.
    const [owner] = await rows<{ id: number }>(tx, sql`SELECT id FROM app_user WHERE role = 'owner' ORDER BY is_active DESC, id LIMIT 1`);
    if (!owner) throw new AppError(404, "NOT_FOUND", "Not found.");
    await recordPayment(tx, { farmerId, amount, method: payment.method === "upi" ? "upi" : "bank_transfer", reference: payment.id, key: `razorpay:${payment.id}` }, owner);
    await audit(tx, { id: null }, COLLECTED, "farmer", farmerId, { orderId: payment.order_id });
    return { amount };
  });
}

/** The farmer's phone says the payment is done. */
export const finishOnline = async (farmerId: number, paid: OnlinePaid): Promise<{ amount: string }> => save(farmerId, await checkPaid(farmerId, paid));

/**
 * A farmer may pay and close the page before their phone tells us. So Razorpay is asked about every payment that was
 * started and not heard of again: when the farmer opens their page or pays again, and for everybody before reminders go out.
 * It never fails: when Razorpay is down, the next time finds the payment.
 */
export async function collectOnline(farmerId?: number): Promise<void> {
  if (!keys()) return;
  const open = await rows<{ farmerId: number; orderId: string }>(
    getDb(),
    sql`SELECT al.entity_id::int AS "farmerId", al.details ->> 'orderId' AS "orderId" FROM audit_log al
        WHERE al.action = ${ORDERED} AND al.at > now() - interval '3 days' ${farmerId === undefined ? sql`` : sql`AND al.entity = 'farmer' AND al.entity_id = ${farmerId}`}
          AND NOT EXISTS (SELECT 1 FROM audit_log done WHERE done.action = ${COLLECTED} AND done.details ->> 'orderId' = al.details ->> 'orderId')
        ORDER BY al.at DESC LIMIT ${farmerId === undefined ? 100 : 5}`,
  );
  const collect = async (order: (typeof open)[number]) => {
    const { items } = await razorpay<{ items: Payment[] }>(`orders/${order.orderId}/payments`, undefined, 4_000);
    const good = items.find((payment) => payment.currency === "INR" && (payment.status === "captured" || payment.status === "authorized"));
    const payment = good && (await take(good));
    if (payment?.status === "captured") await save(order.farmerId, payment);
  };
  // A few at a time, so a long list does not hold up the reminders or flood Razorpay.
  for (let i = 0; i < open.length; i += 10) {
    const results = await Promise.allSettled(open.slice(i, i + 10).map(collect));
    for (const result of results) if (result.status === "rejected" && !(result.reason instanceof AppError)) console.error(result.reason);
    // Nothing answered: Razorpay is down, so the rest waits for the next time.
    if (results.every((result) => result.status === "rejected")) return;
  }
}
