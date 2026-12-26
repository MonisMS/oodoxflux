import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { rows, sql, type Db, type Tx } from "../db";
import { AppError } from "../errors";
import { toPaise } from "@/shared/money";
import type { OnlineOrder, OnlinePaid } from "@/shared/schemas/billing";
import { recordPayment } from "./index";

// A farmer pays online with Razorpay from their own page. Razorpay says the money came, so staff need not check it.
// Nothing the phone says is believed: the signature is checked here, and the amount and the farmer are read from Razorpay.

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

async function razorpay<T>(path: string, body?: object): Promise<T> {
  const key = keys();
  if (!key) throw failed();
  try {
    const response = await fetch(`${process.env.RAZORPAY_URL || "https://api.razorpay.com"}/v1/${path}`, {
      method: body ? "POST" : "GET",
      headers: { authorization: `Basic ${Buffer.from(`${key.id}:${key.secret}`).toString("base64")}`, "content-type": "application/json" },
      ...(body && { body: JSON.stringify(body) }),
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) throw new Error(`Razorpay answered ${response.status} to ${path.split("/")[0]}`);
    return (await response.json()) as T;
  } catch (error) {
    console.error(error);
    throw failed();
  }
}

/** Starts a payment for everything this farmer owes. */
export async function startOnline(db: Db, farmerId: number): Promise<OnlineOrder> {
  const [farmer] = await rows<{ due: string; name: string; phone: string }>(
    db,
    sql`SELECT fb.balance_due::text AS due, f.full_name AS name, f.phone FROM farmer f JOIN farmer_balance fb ON fb.farmer_id = f.id WHERE f.id = ${farmerId}`,
  );
  const amount = Math.min(Number(toPaise(farmer?.due ?? "0")), MOST_PAISE);
  if (!farmer || amount < 100) throw new AppError(409, "NOTHING_DUE", "There is nothing to pay.");
  const order = await razorpay<{ id: string }>("orders", { amount, currency: "INR", payment_capture: 1, receipt: `khata-${farmerId}-${Date.now()}`, notes: { farmerId: String(farmerId) } });
  return { key: keys()!.id, orderId: order.id, amount, name: farmer.name, phone: farmer.phone };
}

/** What Razorpay itself says about a payment the farmer's phone reported. */
async function checkPaid(farmerId: number, paid: OnlinePaid): Promise<{ amount: string; upi: boolean }> {
  const wrong = () => new AppError(400, "PAYMENT_NOT_FOUND", "This payment could not be confirmed.");
  const expected = createHmac("sha256", keys()?.secret ?? "").update(`${paid.orderId}|${paid.paymentId}`).digest();
  if (!keys() || !timingSafeEqual(expected, Buffer.from(paid.signature, "hex"))) throw wrong();
  type Payment = { order_id: string; amount: number; currency: string; status: string; method: string };
  const [order, first] = await Promise.all([
    razorpay<{ notes: { farmerId?: string } }>(`orders/${paid.orderId}`),
    razorpay<Payment>(`payments/${paid.paymentId}`),
  ]);
  if (first.order_id !== paid.orderId || first.currency !== "INR" || order.notes.farmerId !== String(farmerId)) throw wrong();
  // The bank has agreed but the money was not taken yet.
  const payment = first.status === "authorized" ? await razorpay<Payment>(`payments/${paid.paymentId}/capture`, { amount: first.amount, currency: "INR" }) : first;
  if (payment.status !== "captured") throw wrong();
  return { amount: (payment.amount / 100).toFixed(2), upi: payment.method === "upi" };
}

/** Adds the payment to the farmer's account. The same payment sent twice is counted once. */
export async function finishOnline(farmerId: number, paid: OnlinePaid, transaction: <T>(work: (tx: Tx) => Promise<T>) => Promise<T>): Promise<{ amount: string }> {
  const { amount, upi } = await checkPaid(farmerId, paid);
  return transaction(async (tx) => {
    // A payment needs a receiver. Nobody in the office touched this one, so it goes to the owner's name.
    const [owner] = await rows<{ id: number }>(tx, sql`SELECT id FROM app_user WHERE role = 'owner' ORDER BY is_active DESC, id LIMIT 1`);
    if (!owner) throw new AppError(404, "NOT_FOUND", "Not found.");
    await recordPayment(tx, { farmerId, amount, method: upi ? "upi" : "bank_transfer", reference: paid.paymentId, key: `razorpay:${paid.paymentId}` }, owner);
    return { amount };
  });
}
