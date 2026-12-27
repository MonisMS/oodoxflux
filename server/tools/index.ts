import "server-only";
import { DAYS_TO_PAY, lockFarmer, nextInvoiceNo } from "../billing";
import { rows, sql, type Db, type Tx } from "../db";
import { AppError } from "../errors";
import { billDetails } from "../messages/details";
import { queueMessage } from "../messages";
import { dropBillReminder, dropToolReminder } from "../reminders";
import { audit, type Actor } from "../scheduling/bookings";
import { lockSchedule } from "../scheduling/calendar";
import { indiaDay } from "@/shared/dates";
import { formatMoney, fromPaise, toPaise } from "@/shared/money";
import type { HandOutInput, Settlement, StoreTool, TakeBackInput, ToolBoard, ToolInspectionEntry, ToolOut, ToolWaiting } from "@/shared/schemas/tools";

// Rent and late days go on the farmer's bill. Damage comes out of the deposit, and only what the deposit cannot cover
// is billed. The deposit itself is never income.
// Days are India days: out on Monday for 2 days is due by the end of Wednesday, and Thursday is 1 day late.
// ASSUMPTION: a tool brought back early is charged for the days it was kept, at least one.

const notFound = () => new AppError(404, "NOT_FOUND", "Not found.");
const day = (at: ReturnType<typeof sql>) => sql`(${at} AT TIME ZONE 'Asia/Kolkata')::date`;
const back = sql`coalesce(tc.returned_at, now())`;
const rentDays = sql`greatest(least(${day(sql`tc.due_back_at`)}, ${day(back)}) - ${day(sql`tc.checked_out_at`)}, 1)`;
const lateDays = sql`greatest(${day(back)} - ${day(sql`tc.due_back_at`)}, 0)`;
const today = sql`(now() AT TIME ZONE 'Asia/Kolkata')::date`;
const person = sql`f.id AS "farmerId", f.full_name AS "farmerName", f.phone, v.name AS "villageName", v.name_hi AS "villageNameHi"`;

const noLiveBill = sql`NOT EXISTS (SELECT 1 FROM invoice_line il JOIN invoice i ON i.id = il.invoice_id AND NOT i.is_void WHERE il.tool_checkout_id = tc.id)`;

async function saveInspection(tx: Tx, checkoutId: number, stage: "out" | "in", items?: ToolInspectionEntry[]) {
  if (!items || items.length === 0) return;
  for (const entry of items) {
    await tx.execute(sql`INSERT INTO tool_inspection (tool_checkout_id, stage, item, is_ok, note)
      VALUES (${checkoutId}, ${stage}::inspection_stage, ${entry.item}::tool_check_item, ${entry.ok}, ${entry.ok ? null : (entry.note ?? null)})
      ON CONFLICT (tool_checkout_id, stage, item) DO UPDATE SET is_ok = EXCLUDED.is_ok, note = EXCLUDED.note`);
  }
}

export async function toolBoard(db: Db): Promise<ToolBoard> {
  const [service] = await rows<{ id: number; deposit: string }>(
    db,
    sql`SELECT id, deposit_amount::text AS deposit FROM rental_service WHERE is_take_home ORDER BY id LIMIT 1`,
  );
  if (!service) throw notFound();
  const out = await rows<ToolOut>(
    db,
    sql`SELECT tc.id, t.code, t.kind, ${person}, to_json(tc.checked_out_at) #>> '{}' AS "outAt", ${day(sql`tc.due_back_at`)}::text AS "dueOn",
               tc.condition_out AS "conditionOut", ${rentDays} AS "rentDays", ${lateDays} AS "lateDays", tc.daily_rate::text AS "dailyRate",
               (${rentDays} * tc.daily_rate)::text AS rent, (${lateDays} * tc.daily_rate)::text AS "lateFee", tc.deposit_amount::text AS deposit,
               coalesce((SELECT json_agg(json_build_object('item', ti.item, 'ok', ti.is_ok, 'note', ti.note) ORDER BY ti.item)
                         FROM tool_inspection ti WHERE ti.tool_checkout_id = tc.id AND ti.stage = 'out'), '[]'::json) AS "inspectionOut",
               to_json(tc.last_contact_at) #>> '{}' AS "lastContactAt", tc.last_contact_note AS "lastContactNote"
        FROM tool_checkout tc JOIN tool t ON t.id = tc.tool_id JOIN farmer f ON f.id = tc.farmer_id JOIN village v ON v.id = f.village_id
        WHERE tc.returned_at IS NULL ORDER BY ${lateDays} DESC, tc.due_back_at, t.code`,
  );
  const store = await rows<StoreTool>(
    db,
    sql`SELECT t.id, t.code, t.kind, t.condition FROM tool t
        WHERE t.is_active AND t.condition <> 'lost' AND NOT EXISTS (SELECT 1 FROM tool_checkout tc WHERE tc.tool_id = t.id AND tc.returned_at IS NULL)
        ORDER BY t.kind, t.code`,
  );
  const waiting = await rows<Omit<ToolWaiting, "ready">>(
    db,
    sql`SELECT q.booking_id AS "bookingId", q.tool_kind AS kind, q.queue_position::int AS position, ${person}, q.preferred_date::text AS "preferredDate",
               greatest(ceil(b.estimated_quantity), 1)::int AS days, CASE WHEN q.queue_priority > 0 THEN q.queue_override_reason END AS "movedUp"
        FROM booking_queue q JOIN booking b ON b.id = q.booking_id JOIN farmer f ON f.id = q.farmer_id JOIN village v ON v.id = f.village_id
        WHERE q.tool_kind IS NOT NULL ORDER BY q.tool_kind, q.queue_position`,
  );
  const unbilled = await rows<ToolBoard["unbilled"][number]>(
    db,
    sql`SELECT tc.id, t.code, f.id AS "farmerId", f.full_name AS "farmerName", to_json(tc.returned_at) #>> '{}' AS "returnedAt"
        FROM tool_checkout tc JOIN tool t ON t.id = tc.tool_id JOIN farmer f ON f.id = tc.farmer_id
        WHERE tc.returned_at IS NOT NULL AND ${noLiveBill} ORDER BY tc.returned_at DESC LIMIT 50`,
  );
  // Same rule as handOut: a farmer is ready when fewer people are ahead of them than tools in the store.
  const now = indiaDay(new Date());
  const ahead = new Map<string, number>();
  const marked = waiting.map((row) => {
    const before = ahead.get(row.kind) ?? 0;
    if (row.preferredDate <= now) ahead.set(row.kind, before + 1);
    const available = store.filter((tool) => tool.kind === row.kind && tool.condition !== "damaged").length;
    return { ...row, ready: row.preferredDate <= now && before < available };
  });
  return { serviceId: service.id, deposit: service.deposit, out, waiting: marked, store, unbilled };
}

/** Gives a tool to a waiting farmer, in the order of the queue, and completes their booking. */
export async function handOut(tx: Tx, input: HandOutInput, actor: Actor): Promise<{ id: number }> {
  await lockSchedule(tx); // The queue must not change while we check whose turn it is.
  const [booking] = await rows<{ farmer_id: number; status: string; tool_kind: string | null; rate: string; deposit: string }>(
    tx,
    sql`SELECT b.farmer_id, b.status, b.tool_kind, b.quoted_rate::text AS rate, rs.deposit_amount::text AS deposit
        FROM booking b JOIN rental_service rs ON rs.id = b.rental_service_id WHERE b.id = ${input.bookingId} FOR UPDATE OF b`,
  );
  if (!booking?.tool_kind) throw notFound();
  if (booking.status !== "queued") throw new AppError(409, "TOOL_BOOKING_DONE", "This farmer is not waiting any more. Refresh the list.");
  const [tool] = await rows<{ code: string; kind: string; condition: string; free: boolean }>(
    tx,
    sql`SELECT t.code, t.kind, t.condition, t.is_active AND t.condition IN ('good', 'worn')
               AND NOT EXISTS (SELECT 1 FROM tool_checkout tc WHERE tc.tool_id = t.id AND tc.returned_at IS NULL) AS free
        FROM tool t WHERE t.id = ${input.toolId} FOR UPDATE`,
  );
  if (!tool || tool.kind !== booking.tool_kind) throw new AppError(400, "WRONG_TOOL", "Choose a tool of the kind the farmer asked for.", { toolId: "tools.errors.tool" });
  if (!tool.free) throw new AppError(409, "TOOL_NOT_FREE", "This tool is not in the store. Choose another one.", { toolId: "tools.errors.tool" });
  const [turn] = await rows<{ ready: boolean }>(
    tx,
    sql`SELECT (SELECT count(*) FROM booking_queue q WHERE q.tool_kind = me.tool_kind AND q.queue_position < me.queue_position AND q.preferred_date <= ${today})
             < (SELECT count(*) FROM tool t WHERE t.kind = me.tool_kind AND t.is_active AND t.condition IN ('good', 'worn')
                  AND NOT EXISTS (SELECT 1 FROM tool_checkout tc WHERE tc.tool_id = t.id AND tc.returned_at IS NULL)) AS ready
        FROM booking_queue me WHERE me.booking_id = ${input.bookingId} AND me.preferred_date <= ${today}`,
  );
  if (!turn?.ready) throw new AppError(409, "NOT_THEIR_TURN", "Other farmers are ahead in the queue. Give it to the next farmer, or move this one up with a reason.");

  const hasDeposit = toPaise(booking.deposit) > BigInt(0);
  const [saved] = await rows<{ id: number }>(
    tx,
    sql`INSERT INTO tool_checkout (tool_id, farmer_id, booking_id, due_back_at, daily_rate, deposit_amount, condition_out, checked_out_by, deposit_method, deposit_reference)
        VALUES (${input.toolId}, ${booking.farmer_id}, ${input.bookingId}, ((${today} + ${input.days}::int + 1)::timestamp AT TIME ZONE 'Asia/Kolkata') - interval '1 minute',
                ${booking.rate}::numeric, ${booking.deposit}::numeric, ${input.condition}::tool_condition, ${actor.id},
                ${hasDeposit ? input.method : null}::payment_method, ${(hasDeposit && input.reference) || null}) RETURNING id`,
  );
  await saveInspection(tx, saved!.id, "out", input.inspection);
  await tx.execute(sql`UPDATE booking SET status = 'completed', estimated_quantity = ${input.days} WHERE id = ${input.bookingId}`);
  await audit(tx, actor, "tool.handed_out", "tool_checkout", saved!.id, { tool: tool.code, bookingId: input.bookingId, days: input.days });
  return saved!;
}

/** Takes a tool back: condition, damage, the deposit to return, and the bill, all or nothing. */
export async function takeBack(tx: Tx, id: number, input: TakeBackInput, actor: Actor): Promise<Settlement> {
  await lockSchedule(tx);
  const [out] = await rows<{ tool_id: number; returned: boolean; deposit: string }>(
    tx,
    sql`SELECT tool_id, returned_at IS NOT NULL AS returned, deposit_amount::text AS deposit FROM tool_checkout WHERE id = ${id} FOR UPDATE`,
  );
  if (!out) throw notFound();
  if (out.returned) throw new AppError(409, "ALREADY_RETURNED", "This tool is already back.");
  const depositPaise = toPaise(out.deposit);
  const damagePaise = toPaise(String(input.damageCharge ?? 0));
  const refundPaise = depositPaise > damagePaise ? depositPaise - damagePaise : BigInt(0);
  const refund = fromPaise(refundPaise);
  if (refundPaise > BigInt(0) && input.method === "upi" && !/^[A-Z0-9]{6,35}$/.test(input.reference ?? ""))
    throw new AppError(400, "CHECK_FORM", "Check the form and try again.", { reference: "khata.errors.reference" });
  await tx.execute(sql`UPDATE tool_checkout SET returned_at = now(), condition_in = ${input.condition}::tool_condition, damage_charge = ${fromPaise(damagePaise)}::numeric,
      damage_note = ${input.damageNote || null}, deposit_refunded = ${refund}::numeric, checked_in_by = ${actor.id},
      refund_method = ${refundPaise > BigInt(0) ? input.method : null}::payment_method, refund_reference = ${(refundPaise > BigInt(0) && input.reference) || null}
    WHERE id = ${id}`);
  await saveInspection(tx, id, "in", input.inspection);
  await tx.execute(sql`UPDATE tool SET condition = ${input.condition}::tool_condition, is_active = ${input.condition !== "lost"} WHERE id = ${out.tool_id}`);
  await dropToolReminder(tx, id);
  await audit(tx, actor, "tool.taken_back", "tool_checkout", id, {
    condition: input.condition,
    damage: fromPaise(damagePaise),
    refund,
    ...(input.confirmLostRefund ? { confirmLostRefund: true } : {}),
  });
  return billTool(tx, id, actor);
}

/** The bill for a returned tool. Used again only when its first bill was cancelled. */
export async function billTool(tx: Tx, id: number, actor: Actor): Promise<Settlement> {
  const [owner] = await rows<{ farmer_id: number }>(tx, sql`SELECT farmer_id FROM tool_checkout WHERE id = ${id} FOR UPDATE`);
  if (!owner) throw notFound();
  const { language } = await lockFarmer(tx, owner.farmer_id);
  const [use] = await rows<{
    code: string; kind: string; returned: boolean; unbilled: boolean; rentDays: number; lateDays: number; rate: string; note: string | null;
    rent: string; lateFee: string; damage: string; fromDeposit: string; extra: string; refund: string;
  }>(
    tx,
    sql`SELECT t.code, t.kind, tc.returned_at IS NOT NULL AS returned, ${noLiveBill} AS unbilled, ${rentDays} AS "rentDays", ${lateDays} AS "lateDays",
               tc.daily_rate::text AS rate, tc.damage_note AS note, (${rentDays} * tc.daily_rate)::text AS rent, (${lateDays} * tc.daily_rate)::text AS "lateFee",
               tc.damage_charge::text AS damage, least(tc.damage_charge, tc.deposit_amount)::text AS "fromDeposit",
               greatest(tc.damage_charge - tc.deposit_amount, 0)::text AS extra, tc.deposit_refunded::text AS refund
        FROM tool_checkout tc JOIN tool t ON t.id = tc.tool_id WHERE tc.id = ${id}`,
  );
  if (!use!.returned) throw new AppError(409, "NOT_RETURNED", "Take the tool back first.");
  if (!use!.unbilled) throw new AppError(409, "TOOL_BILLED", "This tool is already on a bill.");

  const now = indiaDay(new Date());
  const [invoice] = await rows<{ id: number }>(
    tx,
    sql`INSERT INTO invoice (invoice_no, farmer_id, issued_on, due_on, created_by)
        VALUES (${await nextInvoiceNo(tx, now)}, ${owner.farmer_id}, ${now}::date, ${now}::date + ${DAYS_TO_PAY}::int, ${actor.id}) RETURNING id`,
  );
  const hindi = language === "hi";
  const name = `${use!.kind === "water_pump" ? (hindi ? "वॉटर पंप" : "Water pump") : hindi ? "बैटरी स्प्रेयर" : "Battery sprayer"} ${use!.code}`;
  const line = (text: string, quantity: number, unit: "day" | "item", rate: string) =>
    tx.execute(sql`INSERT INTO invoice_line (invoice_id, tool_checkout_id, description, quantity, unit, rate)
      VALUES (${invoice!.id}, ${id}, ${`${name}: ${text}`}, ${quantity}, ${unit}::line_unit, ${rate}::numeric)`);
  await line(hindi ? "किराया" : "rent", use!.rentDays, "day", use!.rate);
  if (use!.lateDays > 0) await line(hindi ? "देरी के दिन" : "late days", use!.lateDays, "day", use!.rate);
  // At ₹0, so the farmer sees why the deposit came back smaller, without paying for the damage twice.
  if (toPaise(use!.fromDeposit) > BigInt(0)) {
    const taken = formatMoney(use!.fromDeposit);
    await line(hindi ? `नुकसान (${use!.note}), ${taken} जमा राशि से कटे` : `damage (${use!.note}), ${taken} taken from the deposit`, 1, "item", "0");
  }
  if (toPaise(use!.extra) > BigInt(0)) await line(hindi ? "जमा राशि से ज़्यादा नुकसान" : "damage beyond the deposit", 1, "item", use!.extra);
  const [{ total }] = (await rows<{ total: string }>(tx, sql`SELECT sum(amount)::text AS total FROM invoice_line WHERE invoice_id = ${invoice!.id}`)) as [{ total: string }];
  await dropBillReminder(tx, owner.farmer_id);
  await queueMessage(tx, { farmerId: owner.farmer_id, template: "bill_ready", key: `bill_ready:${invoice!.id}`, values: () => ({ amount: formatMoney(total).replace(/^₹/, "") }), details: await billDetails(tx, invoice!.id) });
  await audit(tx, actor, "invoice.created", "invoice", invoice!.id, { toolCheckoutId: id, total });
  const { rentDays: days, rent, lateDays: late, lateFee, damage, fromDeposit, refund } = use!;
  return { rentDays: days, rent, lateDays: late, lateFee, damage, fromDeposit, refund, billed: total, invoiceId: invoice!.id };
}

/** A damaged tool goes back on the shelf once it is mended. */
export async function toolRepaired(tx: Tx, id: number, actor: Actor): Promise<void> {
  const [tool] = await rows<{ condition: string }>(tx, sql`SELECT condition FROM tool WHERE id = ${id} FOR UPDATE`);
  if (!tool) throw notFound();
  if (tool.condition !== "damaged") return;
  await tx.execute(sql`UPDATE tool SET condition = 'worn' WHERE id = ${id}`);
  await audit(tx, actor, "tool.repaired", "tool", id, {});
}
