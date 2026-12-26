import "server-only";
import { collectOnline } from "../billing/online";
import { joinPromise, promisedDay } from "../billing/promised-day";
import { getDb, rows, sql, withTransaction, type Tx } from "../db";
import { payTo } from "../messages/details";
import { queueMessage } from "../messages";
import { dateText } from "@/shared/dates";
import type { RemindersDone } from "@/shared/schemas/reminders";
import type { ToolKind } from "@/shared/schemas/tools";

// Reminders go to the Messages list, where staff send them. Each one is checked again just before it is saved.
// ASSUMPTION: a bill past its date is reminded once a week, and a late tool once a day. Harvest money comes late, and staff send every message by hand.

const today = sql`(now() AT TIME ZONE 'Asia/Kolkata')::date`;
const BILL_DAYS = 7;
const TOOL_NAMES: Record<ToolKind, { en: string; hi: string }> = {
  battery_sprayer: { en: "battery sprayer", hi: "बैटरी स्प्रेयर" },
  water_pump: { en: "water pump", hi: "पानी का पंप" },
};

/** Farmers whose payments do not cover the bills that are past their date, and who have not promised a day still to come. */
const lateBalance = sql`farmer_balance fb ${joinPromise} WHERE fb.balance_due > 0
  AND (SELECT coalesce(sum(il.amount), 0) FROM invoice i JOIN invoice_line il ON il.invoice_id = i.id
       WHERE i.farmer_id = fb.farmer_id AND NOT i.is_void AND i.due_on < ${today}) > fb.total_paid
  -- Whoever gave a day is not asked again before it.
  AND coalesce(${promisedDay}::date < ${today}, true)`;
const billKey = (farmer: ReturnType<typeof sql>) => sql`'dues-reminder:farmer:' || ${farmer} || ':'`;
const toolKey = (checkout: ReturnType<typeof sql>) => sql`'tool-overdue:checkout:' || ${checkout} || ':'`;
const remindedLately = (farmer: ReturnType<typeof sql>) => sql`EXISTS (SELECT 1 FROM notification_outbox o WHERE starts_with(o.dedupe_key, ${billKey(farmer)})
  AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date > ${today} - ${BILL_DAYS}::int)`;
const remindToolWhere = sql`tc.returned_at IS NULL AND (now() AT TIME ZONE 'Asia/Kolkata')::date > (tc.due_back_at AT TIME ZONE 'Asia/Kolkata')::date`;

/** Takes back a reminder that is not sent yet. Call it when a farmer pays or a bill is cancelled: its amount is now wrong. */
export async function dropBillReminder(tx: Tx, farmerId: number): Promise<void> {
  await tx.execute(sql`DELETE FROM notification_outbox WHERE status <> 'sent' AND starts_with(dedupe_key, ${billKey(sql`${farmerId}::text`)})`);
}
/** The same for a tool that is back. */
export async function dropToolReminder(tx: Tx, checkoutId: number): Promise<void> {
  await tx.execute(sql`DELETE FROM notification_outbox WHERE status <> 'sent' AND starts_with(dedupe_key, ${toolKey(sql`${checkoutId}::text`)})`);
}

async function remindBill(tx: Tx, farmerId: number): Promise<boolean> {
  // A payment being saved now finishes first, and is then counted.
  await tx.execute(sql`SELECT 1 FROM farmer WHERE id = ${farmerId} FOR UPDATE`);
  const [owes] = await rows<{ due: string; day: string }>(
    tx,
    sql`SELECT fb.balance_due::text AS due, ${today}::text AS day FROM ${lateBalance} AND fb.farmer_id = ${farmerId} AND NOT ${remindedLately(sql`fb.farmer_id`)}`,
  );
  if (!owes) return false;
  await dropBillReminder(tx, farmerId);
  return queueMessage(tx, {
    farmerId,
    template: "dues_reminder",
    key: `dues-reminder:farmer:${farmerId}:${owes.day}`,
    values: () => ({ balance: Number(owes.due).toLocaleString("en-IN") }),
    details: payTo,
  });
}

const remindedToday = (checkout: ReturnType<typeof sql>) => sql`EXISTS (SELECT 1 FROM notification_outbox o WHERE o.dedupe_key = ${toolKey(checkout)} || ${today})`;

async function remindTool(tx: Tx, checkoutId: number): Promise<boolean> {
  await tx.execute(sql`SELECT 1 FROM tool_checkout WHERE id = ${checkoutId} FOR UPDATE`);
  const [late] = await rows<{ farmerId: number; kind: ToolKind; code: string; due: string; rate: string; day: string }>(
    tx,
    sql`SELECT tc.farmer_id AS "farmerId", t.kind, t.code, tc.due_back_at AS due, tc.daily_rate::text AS rate, ${today}::text AS day
        FROM tool_checkout tc JOIN tool t ON t.id = tc.tool_id
        WHERE tc.id = ${checkoutId} AND ${remindToolWhere} AND NOT ${remindedToday(sql`tc.id`)}`,
  );
  if (!late) return false;
  await dropToolReminder(tx, checkoutId);
  return queueMessage(tx, {
    farmerId: late.farmerId,
    template: "tool_overdue",
    key: `tool-overdue:checkout:${checkoutId}:${late.day}`,
    values: (language) => ({
      tool_name: `${TOOL_NAMES[late.kind][language]} (${late.code})`,
      due_date: dateText(new Date(late.due), language),
      daily_rate: Number(late.rate).toLocaleString("en-IN"),
    }),
  });
}

/** Runs one at a time per farmer or tool, so one that fails does not stop the others. */
async function each(ids: number[], remind: (tx: Tx, id: number) => Promise<boolean>) {
  let [added, failed] = [0, 0];
  const waiting = [...ids];
  const worker = async () => {
    for (let id = waiting.shift(); id !== undefined; id = waiting.shift()) {
      const next = id;
      try {
        if (await withTransaction((tx) => remind(tx, next))) added += 1;
      } catch (error) {
        console.error(error);
        failed += 1;
      }
    }
  };
  // The app has 5 database connections. Leave some for people using it.
  await Promise.all([worker(), worker(), worker()]);
  return { added, failed };
}

/** Adds every reminder that is due. Running it again adds nothing. */
export async function sendReminders(): Promise<RemindersDone> {
  // Whoever paid online and closed the page must not be asked again.
  await collectOnline();
  const db = getDb();
  const farmers = await rows<{ id: number }>(db, sql`SELECT fb.farmer_id AS id FROM ${lateBalance} AND NOT ${remindedLately(sql`fb.farmer_id`)} ORDER BY fb.balance_due DESC`);
  const tools = await rows<{ id: number }>(db, sql`SELECT tc.id FROM tool_checkout tc WHERE ${remindToolWhere} AND NOT ${remindedToday(sql`tc.id`)} ORDER BY tc.due_back_at`);
  const late = await each(tools.map((row) => row.id), remindTool);
  const bills = await each(farmers.map((row) => row.id), remindBill);
  return { bills: bills.added, tools: late.added, failed: bills.failed + late.failed };
}
