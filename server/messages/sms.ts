import "server-only";
import { upiAccount } from "../billing/upi";
import { rows, sql, type Db } from "../db";
import { dateText, timeText } from "@/shared/dates";

// An SMS is sent from the office phone and paid from its plan. One Hindi SMS holds 70 letters, so these say only what
// the farmer must know. They have no link: a farmer who can open links gets the WhatsApp message.

type Language = "hi" | "en";
export type SmsSource = { id: number; template: string; language: Language; body: string; bookingId: number | null; invoiceId: number | null; checkoutId: number | null; farmerId: number | null };

const day = (value: string, language: Language) => dateText(new Date(value.length > 10 ? value : `${value}T12:00:00+05:30`), language);
const TOOLS: Record<string, { hi: string; en: string }> = {
  battery_sprayer: { hi: "बैटरी स्प्रेयर", en: "Battery sprayer" },
  water_pump: { hi: "पानी का पंप", en: "Water pump" },
};
const UNITS: Record<string, { hi: string; en: string }> = { acre: { hi: "एकड़", en: "acre" }, hour: { hi: "घंटा", en: "hour" }, day: { hi: "दिन", en: "day" } };

const idList = (ids: (number | null)[]) => {
  const known = [...new Set(ids.filter((id): id is number => id !== null))];
  return known.length ? sql.join(known.map((id) => sql`${id}`), sql`, `) : sql`NULL`;
};
const byId = <T extends { id: number }>(list: T[]) => new Map(list.map((row) => [row.id, row]));

/** The short text for each message, by its id. A message with no short form keeps its own words. */
export async function shortTexts(db: Db, messages: SmsSource[]): Promise<Map<number, string>> {
  if (messages.length === 0) return new Map();
  const [bookings, bills, balances, tools] = await Promise.all([
    rows<{ id: number; name: string; name_hi: string | null; starts_at: string | null; phone: string | null; rate: string; unit: string; day: string; position: number | null; tool_kind: string | null; deposit: string }>(
      db,
      sql`SELECT b.id, rs.name, rs.name_hi, b.quoted_rate::text AS rate, rs.billing_unit AS unit, b.preferred_date::text AS day, q.queue_position::int AS position,
                 b.tool_kind::text AS tool_kind, rs.deposit_amount::text AS deposit,
                 (SELECT to_json(min(ms.starts_at + make_interval(mins => ms.travel_minutes::int))) #>> '{}' FROM machine_schedule ms WHERE ms.booking_id = b.id AND NOT ms.is_cancelled) AS starts_at,
                 (SELECT u.phone FROM operator_schedule os JOIN app_user u ON u.id = os.operator_id WHERE os.booking_id = b.id AND NOT os.is_cancelled ORDER BY os.starts_at LIMIT 1) AS phone
          FROM booking b JOIN rental_service rs ON rs.id = b.rental_service_id LEFT JOIN booking_queue q ON q.booking_id = b.id
          WHERE b.id IN (${idList(messages.map((m) => m.bookingId))})`,
    ),
    rows<{ id: number; no: string; due_on: string; total: string }>(
      db,
      sql`SELECT i.id, i.invoice_no AS no, i.due_on::text AS due_on, (SELECT coalesce(sum(il.amount), 0)::text FROM invoice_line il WHERE il.invoice_id = i.id) AS total
          FROM invoice i WHERE i.id IN (${idList(messages.map((m) => m.invoiceId))})`,
    ),
    rows<{ id: number; due: string }>(db, sql`SELECT farmer_id AS id, balance_due::text AS due FROM farmer_balance WHERE farmer_id IN (${idList(messages.map((m) => m.farmerId))})`),
    rows<{ id: number; kind: string; code: string; due: string; rate: string }>(
      db,
      sql`SELECT tc.id, t.kind, t.code, to_json(tc.due_back_at) #>> '{}' AS due, tc.daily_rate::text AS rate FROM tool_checkout tc JOIN tool t ON t.id = tc.tool_id
          WHERE tc.id IN (${idList(messages.map((m) => m.checkoutId))})`,
    ),
  ]);
  const [booking, bill, balance, tool] = [byId(bookings), byId(bills), byId(balances), byId(tools)];
  const upi = upiAccount()?.id;

  const write = (message: SmsSource): string | null => {
    const hi = message.language === "hi";
    const say = (hindi: string, english: string) => (hi ? hindi : english);
    // ₹ would turn an English SMS into the 70-letter kind.
    const money = (amount: string) => `${say("₹", "Rs ")}${Number(amount).toLocaleString("en-IN")}`;
    const parts = (list: (string | false | null | undefined)[]) => list.filter(Boolean).join(say("। ", ". ")).replace(/[\u202f\u00a0]/g, " ");
    const from = say("धरती रेंटल्स", "Dharti Rentals");
    const job = message.bookingId === null ? undefined : booking.get(message.bookingId);
    if (job) {
      const name = job.tool_kind ? (TOOLS[job.tool_kind]?.[message.language] ?? job.tool_kind) : (hi && job.name_hi) || job.name;
      const deposit = job.tool_kind && Number(job.deposit) > 0 ? say(`जमा ${money(job.deposit)}`, `Deposit ${money(job.deposit)}`) : null;
      const at = job.starts_at && new Date(job.starts_at);
      const when = at ? `${dateText(at, message.language)}, ${timeText(at, message.language)}` : "";
      const operator = job.phone && say(`ऑपरेटर ${job.phone}`, `Operator ${job.phone}`);
      const rate = `${money(job.rate)}/${UNITS[job.unit]?.[message.language] ?? job.unit}`;
      const code = `DHR-${String(job.id).padStart(4, "0")}`;
      switch (message.template) {
        case "booking_confirmed":
          return when ? parts([`${from}: ${name} ${when}`, operator, rate, code]) : null;
        case "new_time":
          return when ? parts([`${from}: ${name} ${say("का नया समय", "new time")} ${when}`, operator, say("बदलना हो तो इसी नंबर पर फ़ोन करें", "To change it, call this number"), code]) : null;
        case "job_continues":
          return when ? parts([`${from}: ${say("मशीन खराब हुई। बाकी काम", "Machine broke down. The rest is on")} ${when}`, operator, code]) : null;
        case "job_waits":
          return parts([`${from}: ${say("मशीन खराब हुई। बाकी काम का समय जल्द बताएँगे", "Machine broke down. We will tell you the new time soon")}`, code]);
        case "breakdown_delay":
          return parts([`${from}: ${say("मशीन खराब हुई। नया समय जल्द बताएँगे", "Machine broke down. New time shortly")}`, code]);
        case "booking_queued":
          return parts([`${from}: ${name}, ${day(job.day, message.language)}`, job.position !== null && say(`कतार में नंबर ${job.position}`, `Number ${job.position} in the queue`), rate, deposit, code]);
        case "back_in_queue":
          return parts([`${from}: ${name} ${say("के लिए अभी समय नहीं है। कतार में आपकी जगह वही है", "has no free time yet. You keep your place in the queue")}`, code]);
      }
    }
    const pay = upi && `UPI ${upi}`;
    const owes = message.farmerId === null ? undefined : balance.get(message.farmerId)?.due;
    const total = owes !== undefined && Number(owes) > 0 && `${say("कुल बाकी", "Total due")} ${money(owes)}`;
    const invoice = message.invoiceId === null ? undefined : bill.get(message.invoiceId);
    if (message.template === "bill_ready" && invoice)
      return parts([`${from}: ${say("बिल", "Bill")} ${money(invoice.total)}, ${say(`${day(invoice.due_on, "hi")} तक दें`, `pay by ${day(invoice.due_on, "en")}`)}`, total, pay, invoice.no]);
    if (message.template === "dues_reminder" && total) return parts([`${from}: ${total}`, say("नकद या UPI से दें", "Please pay by cash or UPI"), pay]);
    const loan = message.checkoutId === null ? undefined : tool.get(message.checkoutId);
    if (message.template === "tool_overdue" && loan)
      return parts([
        `${from}: ${TOOLS[loan.kind]?.[message.language] ?? loan.kind} ${loan.code} ${say(`${day(loan.due, "hi")} तक लौटाना था`, `was due back on ${day(loan.due, "en")}`)}`,
        say(`देरी पर ${money(loan.rate)}/दिन`, `Late days cost ${money(loan.rate)} each`),
      ]);
    return null;
  };
  return new Map(messages.map((message) => [message.id, write(message) ?? message.body]));
}
