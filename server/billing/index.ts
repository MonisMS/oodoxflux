import "server-only";
import { rows, sql, type Db, type Tx } from "../db";
import { AppError } from "../errors";
import { billDetails } from "../messages/details";
import { queueMessage } from "../messages";
import { dropBillReminder } from "../reminders";
import { joinPromise, promisedDay } from "./promised-day";
import { audit, type Actor } from "../scheduling/bookings";
import { dateText, indiaDay } from "@/shared/dates";
import { acresLookWrong, formatMoney, fromPaise, toPaise, toScaled } from "@/shared/money";
import type { BillJob, BillPart, CashWithOperator, FarmerKhata, Invoice, KhataFarmer, KhataList, KhataPayment, PaymentInput } from "@/shared/schemas/billing";

// The bill follows from the job card: hours or acres the farmer agreed to, at the price fixed when booked.
// Payments go to the farmer's account, not to one bill.

export const DAYS_TO_PAY = 30;
const notFound = () => new AppError(404, "NOT_FOUND", "Not found.");

const liveBill = sql`(SELECT il.invoice_id FROM invoice_line il JOIN invoice i ON i.id = il.invoice_id AND NOT i.is_void WHERE il.job_card_id = jc.id LIMIT 1)`;

/**
 * Jobs with agreed work that is not on a live bill yet. The parts of a field split by a breakdown come together,
 * and the job is ready only when every part is agreed. A cancelled part had no work, so it is left out.
 */
export async function jobsToBill(db: Db, farmerId?: number): Promise<BillJob[]> {
  const found = await rows<BillPart & { root: number; farmerId: number; booked: string | null }>(
    db,
    sql`WITH RECURSIVE part AS (
          SELECT id, id AS root, 1 AS place FROM booking WHERE continues_booking_id IS NULL AND ${farmerId ? sql`farmer_id = ${farmerId}` : sql`true`}
          UNION ALL SELECT b.id, part.root, part.place + 1 FROM booking b JOIN part ON b.continues_booking_id = part.id
        ), todo AS (
          SELECT DISTINCT part.root FROM part JOIN booking b ON b.id = part.id AND b.status <> 'cancelled'
          JOIN job_card jc ON jc.booking_id = part.id WHERE jc.farmer_confirmed_at IS NOT NULL AND ${liveBill} IS NULL
        )
        SELECT part.root, b.farmer_id AS "farmerId", jc.id AS "jobCardId", b.id AS "bookingId", rs.name AS "serviceName", rs.name_hi AS "serviceNameHi",
               fi.label AS "fieldLabel", m.code AS "machineCode", to_json(jc.ended_at) #>> '{}' AS "doneAt", trim_scale(jc.area_covered_acres)::text AS acres,
               trim_scale(jc.hour_meter_end - jc.hour_meter_start)::text AS "meterHours", jc.downtime_minutes AS "stuckMinutes",
               rs.billing_unit AS unit, trim_scale(v.billable_quantity)::text AS quantity, b.quoted_rate::text AS rate,
               v.minimum_charge::text AS "minimumCharge", v.minimum_charge_adjustment::text AS "minimumAdjustment",
               v.billable_amount::text AS amount,
               CASE WHEN jc.farmer_confirmed_at IS NOT NULL THEN 'agreed' WHEN jc.farmer_disputed_at IS NOT NULL THEN 'disputed' ELSE 'waiting' END AS state,
               coalesce((SELECT a.details->>'on' = 'office' FROM audit_log a WHERE jc.farmer_confirmed_at IS NOT NULL AND a.entity = 'booking' AND a.entity_id = b.id
                         AND a.action = 'job.agreed' ORDER BY a.id DESC LIMIT 1), false) AS "agreedByOffice",
               ${liveBill} AS "invoiceId",
               (SELECT trim_scale(CASE rs.billing_unit WHEN 'acre' THEN first.estimated_quantity ELSE fi.area_acres END)::text FROM booking first WHERE first.id = part.root) AS booked
        FROM todo JOIN part USING (root) JOIN booking b ON b.id = part.id AND b.status <> 'cancelled'
        JOIN rental_service rs ON rs.id = b.rental_service_id LEFT JOIN field fi ON fi.id = b.field_id
        LEFT JOIN job_card jc ON jc.booking_id = b.id LEFT JOIN machine m ON m.id = jc.machine_id
        LEFT JOIN job_card_billable v ON v.job_card_id = jc.id
        ORDER BY part.root, part.place`,
  );
  const jobs = new Map<number, typeof found>();
  for (const part of found) jobs.set(part.root, [...(jobs.get(part.root) ?? []), part]);
  return [...jobs.values()].map((parts) => {
    const ready = parts.every((part) => part.state === "agreed");
    const done = Number(fromPaise(parts.reduce((total, part) => total + toScaled(part.acres, 2), BigInt(0))));
    const booked = Number(parts[0]!.booked);
    const totalPaise = parts.reduce((total, part) => total + (part.invoiceId ? BigInt(0) : toPaise(part.amount)), BigInt(0));
    return {
      farmerId: parts[0]!.farmerId,
      parts,
      ready,
      total: fromPaise(totalPaise),
      acresWarning: ready && acresLookWrong(done, booked) ? { done: String(done), booked: String(booked) } : null,
    };
  });
}

/** Bills and payments of one farmer run one after the other. */
export async function lockFarmer(tx: Tx, farmerId: number) {
  const [farmer] = await rows<{ language: "hi" | "en" }>(tx, sql`SELECT preferred_language AS language FROM farmer WHERE id = ${farmerId} FOR UPDATE`);
  if (!farmer) throw notFound();
  return farmer;
}

/** The next number of this money year (April to March), such as DAR/2026-27/000124. The lock keeps two bills from taking one number. */
export async function nextInvoiceNo(tx: Tx, today: string): Promise<string> {
  const [year, month] = today.split("-").map(Number) as [number, number];
  const start = month >= 4 ? year : year - 1;
  const prefix = `DAR/${start}-${String((start + 1) % 100).padStart(2, "0")}/`;
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('invoice_no'))`);
  const [last] = await rows<{ n: number }>(
    tx,
    sql`SELECT coalesce(max(substring(invoice_no FROM '[0-9]+$')::int), 0) AS n FROM invoice WHERE starts_with(invoice_no, ${prefix})`,
  );
  return prefix + String(last!.n + 1).padStart(6, "0");
}

/**
 * One bill for one or more agreed jobs of a farmer. Asking again for the same jobs returns the same bill.
 * Every part of a split job must be on it, so the farmer gets one bill for the field.
 */
export async function createInvoice(tx: Tx, farmerId: number, jobCardIds: number[], actor: Actor): Promise<{ id: number; invoiceNo: string }> {
  const { language } = await lockFarmer(tx, farmerId);
  const wanted = [...new Set(jobCardIds)];
  const cards = sql.join(wanted.map((id) => sql`${id}`), sql`, `);
  const known = await rows<{ invoiceId: number | null; agreed: boolean }>(
    tx,
    sql`SELECT ${liveBill} AS "invoiceId", jc.farmer_confirmed_at IS NOT NULL AS agreed
        FROM job_card jc JOIN booking b ON b.id = jc.booking_id WHERE jc.id IN (${cards}) AND b.farmer_id = ${farmerId} AND b.status <> 'cancelled' FOR UPDATE OF jc`,
  );
  if (known.length !== wanted.length) throw notFound();
  if (known.some((card) => !card.agreed)) throw new AppError(409, "NOT_AGREED", "The farmer has not agreed to this job yet.");
  if (known.some((card) => card.invoiceId !== null)) {
    const before = known[0]!.invoiceId;
    const [same] = before !== null && known.every((card) => card.invoiceId === before)
      ? await rows<{ id: number; invoiceNo: string; cards: number }>(
          tx,
          sql`SELECT i.id, i.invoice_no AS "invoiceNo", (SELECT count(DISTINCT job_card_id) FROM invoice_line WHERE invoice_id = i.id) AS cards FROM invoice i WHERE i.id = ${before}`,
        )
      : [];
    if (same?.cards === wanted.length) return { id: same.id, invoiceNo: same.invoiceNo };
    throw new AppError(409, "ALREADY_BILLED", "One of these jobs is already on a bill.");
  }

  const jobs = (await jobsToBill(tx, farmerId)).filter((job) => job.parts.some((part) => wanted.includes(part.jobCardId!)));
  if (jobs.some((job) => !job.ready)) throw new AppError(409, "PART_NOT_READY", "Another machine is still finishing this field. Bill both parts together.");
  const parts = jobs.flatMap((job) => job.parts).filter((part) => part.invoiceId === null);
  if (parts.some((part) => !wanted.includes(part.jobCardId!))) throw new AppError(409, "PARTS_TOGETHER", "Put every part of this field on the same bill.");
  if (parts.every((part) => toPaise(part.amount) === BigInt(0))) throw new AppError(409, "NOTHING_TO_BILL", "There are no hours or acres to bill on this job.");

  const today = indiaDay(new Date());
  const [invoice] = await rows<{ id: number; invoiceNo: string }>(
    tx,
    sql`INSERT INTO invoice (invoice_no, farmer_id, issued_on, due_on, created_by)
        VALUES (${await nextInvoiceNo(tx, today)}, ${farmerId}, ${today}::date, ${today}::date + ${DAYS_TO_PAY}::int, ${actor.id})
        RETURNING id, invoice_no AS "invoiceNo"`,
  );
  // The farmer reads these lines on their private link, so they are in the farmer's language, with acres and hours on each.
  const hindi = language === "hi";
  for (const part of parts) {
    const work = `${[(hindi && part.serviceNameHi) || part.serviceName, part.fieldLabel, dateText(new Date(part.doneAt!), language), part.machineCode].filter(Boolean).join(", ")}`;
    const done = hindi ? `${part.acres ?? 0} एकड़, ${part.meterHours} मीटर घंटे` : `${part.acres ?? 0} acres, ${part.meterHours} meter hours`;
    const line = (description: string, quantity: string, unit: string, rate: string) =>
      tx.execute(sql`INSERT INTO invoice_line (invoice_id, job_card_id, description, quantity, unit, rate)
        VALUES (${invoice!.id}, ${part.jobCardId}, ${description}, ${quantity}::numeric, ${unit}::line_unit, ${rate}::numeric)`);
    if (Number(part.quantity) > 0) await line(`${work}: ${done}`, part.quantity!, part.unit, part.rate);
    if (toPaise(part.minimumAdjustment) > BigInt(0)) await line(`${work}: ${hindi ? "न्यूनतम शुल्क समायोजन" : "minimum charge adjustment"}`, "1", "item", part.minimumAdjustment!);
    // Shown at ₹0, so the farmer can see that it was not charged.
    if (part.stuckMinutes) await line(`${work}: ${hindi ? "फँसा समय, पैसे नहीं लगे" : "stuck time, not charged"}`, (part.stuckMinutes / 60).toFixed(2), "hour", "0");
  }
  const [{ total }] = (await rows<{ total: string }>(tx, sql`SELECT sum(amount)::text AS total FROM invoice_line WHERE invoice_id = ${invoice!.id}`)) as [{ total: string }];
  await dropBillReminder(tx, farmerId);
  await queueMessage(tx, {
    farmerId, template: "bill_ready", key: `bill_ready:${invoice!.id}`,
    values: () => ({ amount: formatMoney(total).replace(/^₹/, "") }),
    details: await billDetails(tx, invoice!.id),
  });
  await audit(tx, actor, "invoice.created", "invoice", invoice!.id, { jobCardIds: wanted, total });
  return invoice!;
}

/** A wrong bill is kept, marked as void with the reason. Its jobs can then go on a new bill. */
export async function voidInvoice(tx: Tx, id: number, reason: string, actor: Actor): Promise<void> {
  const [bill] = await rows<{ is_void: boolean; farmer_id: number }>(tx, sql`SELECT is_void, farmer_id FROM invoice WHERE id = ${id} FOR UPDATE`);
  if (!bill) throw notFound();
  if (bill.is_void) return;
  await tx.execute(sql`UPDATE invoice SET is_void = true, void_reason = ${reason} WHERE id = ${id}`);
  await dropBillReminder(tx, bill.farmer_id);
  await audit(tx, actor, "invoice.void", "invoice", id, { reason });
}

/** A wrong payment is kept, marked with the reason. It stops counting, so the farmer owes that money again. */
export async function cancelPayment(tx: Tx, id: number, reason: string, actor: Actor): Promise<void> {
  const [found] = await rows<{ farmer_id: number }>(tx, sql`SELECT farmer_id FROM payment WHERE id = ${id}`);
  if (!found) throw notFound();
  await lockFarmer(tx, found.farmer_id);
  const [before] = await rows<{ reference: string | null }>(tx, sql`SELECT reference FROM payment WHERE id = ${id}`);
  // The number of a UPI payment is free again, so the right payment can be saved with it. One made online keeps its number: it proves the money came.
  const [payment] = await rows<{ amount: string }>(
    tx,
    sql`UPDATE payment SET cancelled_at = now(), cancelled_by = ${actor.id}, cancel_reason = ${reason},
          reference = CASE WHEN method = 'upi' AND reference NOT LIKE 'pay\\_%' THEN reference || ' #' || id ELSE reference END
        WHERE id = ${id} AND cancelled_at IS NULL RETURNING amount::text`,
  );
  // A second tap: the first one has cancelled it already.
  if (!payment) return;
  await dropBillReminder(tx, found.farmer_id);
  await audit(tx, actor, "payment.cancelled", "payment", id, { reason, amount: payment.amount, reference: before?.reference ?? null });
}

/** Cash an operator took, unless its payment was cancelled as a mistake. */
export const countedCash = sql`NOT EXISTS (SELECT 1 FROM payment cp WHERE cp.reference = 'FIELD CASH ' || fc.id::text AND cp.cancelled_at IS NOT NULL)`;

/** Saves money from a farmer to their account. The same `key` is saved only once. `ago`: seconds since it was given. */
export async function recordPayment(tx: Tx, input: PaymentInput, actor: Actor, ago = 0): Promise<{ id: number }> {
  await lockFarmer(tx, input.farmerId);
  const [before] = await rows<{ id: number; farmerId: number; amount: string; method: string; reference: string | null }>(
    tx,
    sql`SELECT a.entity_id AS id, p.farmer_id AS "farmerId", p.amount::text AS amount, p.method::text AS method, p.reference
        FROM audit_log a JOIN payment p ON p.id = a.entity_id
        WHERE a.action = 'payment.recorded' AND a.entity = 'payment' AND a.details->>'key' = ${input.key}`,
  );
  if (before) {
    const refMatches = (before.reference ?? "") === (input.reference ?? "");
    if (Number(before.farmerId) !== input.farmerId || toPaise(before.amount) !== toPaise(input.amount) || before.method !== input.method || !refMatches)
      throw new AppError(409, "IDEMPOTENCY_KEY_REUSED", "That payment key was already used for a different payment.");
    return { id: before.id };
  }
  const [payment] = await rows<{ id: number }>(
    tx,
    sql`INSERT INTO payment (farmer_id, amount, method, reference, received_by, received_at)
        VALUES (${input.farmerId}, ${input.amount}::numeric, ${input.method}::payment_method, ${input.reference || null}, ${actor.id}, now() - make_interval(secs => ${ago})) RETURNING id`,
  );
  await dropBillReminder(tx, input.farmerId);
  await audit(tx, actor, "payment.recorded", "payment", payment!.id, { key: input.key, amount: input.amount, method: input.method });
  return payment!;
}

const farmerRow = sql`SELECT f.id, f.full_name AS name, f.phone, v.name AS "villageName", v.name_hi AS "villageNameHi",
    fb.total_billed::text AS billed, fb.total_paid::text AS paid, fb.balance_due::text AS due, late.since AS "overdueSince",
    ${promisedDay} AS "promisedOn"
  FROM farmer_balance fb JOIN farmer f ON f.id = fb.farmer_id JOIN village v ON v.id = f.village_id
  ${joinPromise}
  -- The oldest bill that the payments so far do not cover, once its date has passed.
  LEFT JOIN LATERAL (
    SELECT min(due_on)::text AS since FROM (
      SELECT i.due_on, sum(sum(il.amount)) OVER (ORDER BY i.issued_on, i.id) AS so_far
      FROM invoice i JOIN invoice_line il ON il.invoice_id = i.id WHERE i.farmer_id = f.id AND NOT i.is_void GROUP BY i.id
    ) bill WHERE so_far > fb.total_paid AND due_on < (now() AT TIME ZONE 'Asia/Kolkata')::date
  ) late ON true`;

/** What one farmer owes now, and since when a bill is late. */
export async function moneyOf(db: Db, farmerId: number): Promise<Pick<KhataFarmer, "due" | "overdueSince">> {
  const [farmer] = await rows<KhataFarmer>(db, sql`${farmerRow} WHERE f.id = ${farmerId}`);
  return { due: farmer?.due ?? "0", overdueSince: farmer?.overdueSince ?? null };
}

/** Everyone who owes money, for the Excel file. */
export const farmersWhoOwe = (db: Db) => rows<KhataFarmer>(db, sql`${farmerRow} WHERE fb.balance_due > 0 ORDER BY fb.balance_due DESC, f.full_name`);

/** Farmers who owe money or have a job to bill, or who match the search. */
export async function khataList(db: Db, search: string): Promise<KhataList> {
  const ready = new Map<number, number>();
  for (const job of await jobsToBill(db)) if (job.ready) ready.set(job.farmerId, (ready.get(job.farmerId) ?? 0) + 1);
  const wanted = search
    ? sql`strpos(lower(f.full_name), lower(${search})) > 0 OR strpos(f.phone, ${search}) > 0 OR strpos(lower(v.name), lower(${search})) > 0 OR strpos(v.name_hi, ${search}) > 0`
    : sql`fb.balance_due <> 0 OR f.id = ANY(${`{${[...ready.keys()].join(",")}}`}::bigint[])`;
  const farmers = await rows<KhataFarmer>(db, sql`${farmerRow} WHERE ${wanted} ORDER BY fb.balance_due DESC, f.full_name LIMIT 1000`);
  const cash = await rows<CashWithOperator>(
    db,
    sql`SELECT fc.id, fc.amount::text, to_json(fc.collected_at) #>> '{}' AS "collectedAt", u.full_name AS operator, f.id AS "farmerId", f.full_name AS "farmerName"
        FROM field_cash fc JOIN app_user u ON u.id = fc.collected_by JOIN job_card jc ON jc.id = fc.job_card_id
        JOIN booking b ON b.id = jc.booking_id JOIN farmer f ON f.id = b.farmer_id
        WHERE fc.handed_over_at IS NULL AND ${countedCash} ORDER BY fc.collected_at DESC, fc.id DESC`,
  );
  const list = farmers.map((farmer) => ({ ...farmer, readyJobs: ready.get(farmer.id) ?? 0 }));
  // Work that has no bill yet comes first: nobody can pay for it.
  return { farmers: list.sort((a, b) => Number(b.readyJobs > 0) - Number(a.readyJobs > 0)), cash };
}

export async function farmerKhata(db: Db, farmerId: number): Promise<FarmerKhata> {
  const [farmer] = await rows<KhataFarmer>(db, sql`${farmerRow} WHERE f.id = ${farmerId}`);
  if (!farmer) throw notFound();
  const invoices = await rows<Invoice>(
    db,
    sql`SELECT bill.id, bill.invoice_no AS "invoiceNo", bill.issued_on::text AS "issuedOn", bill.due_on::text AS "dueOn", bill.tax_note AS "taxNote",
               bill.void_reason AS "voidReason", bill.total::text,
               CASE WHEN bill.is_void THEN 0 ELSE greatest(least(${farmer.paid}::numeric - (bill.so_far - bill.total), bill.total), 0) END::text AS paid,
               (SELECT json_agg(json_build_object('id', il.id, 'description', il.description, 'quantity', trim_scale(il.quantity)::text, 'unit', il.unit,
                  'rate', il.rate::text, 'amount', il.amount::text,
                  'lineKind', CASE
                    WHEN il.tool_checkout_id IS NOT NULL THEN 'tool'
                    WHEN il.job_card_id IS NOT NULL AND il.rate = 0 THEN 'stuck'
                    WHEN il.job_card_id IS NOT NULL AND il.unit = 'item' THEN 'minimum'
                    WHEN il.job_card_id IS NOT NULL THEN 'job'
                    ELSE 'other'
                  END,
                  'job', CASE WHEN jc.id IS NOT NULL THEN json_build_object(
                    'serviceName', rs.name, 'serviceNameHi', rs.name_hi, 'fieldLabel', fi.label, 'machineCode', m.code, 'doneAt', jc.ended_at,
                    'acres', trim_scale(jc.area_covered_acres)::text, 'meterStart', jc.hour_meter_start::text, 'meterEnd', jc.hour_meter_end::text,
                    'meterHours', trim_scale(jc.hour_meter_end - jc.hour_meter_start)::text) END) ORDER BY il.id)
                FROM invoice_line il LEFT JOIN job_card jc ON jc.id = il.job_card_id LEFT JOIN machine m ON m.id = jc.machine_id
                LEFT JOIN booking b ON b.id = jc.booking_id LEFT JOIN rental_service rs ON rs.id = b.rental_service_id LEFT JOIN field fi ON fi.id = b.field_id
                WHERE il.invoice_id = bill.id) AS lines,
               coalesce((SELECT json_agg(json_build_object(
                  'code', t.code,
                  'held', tc.deposit_amount::text,
                  'fromDeposit', least(tc.damage_charge, tc.deposit_amount)::text,
                  'extra', greatest(tc.damage_charge - tc.deposit_amount, 0)::text,
                  'refunded', coalesce(tc.deposit_refunded, 0)::text
                ) ORDER BY tc.id)
                FROM (SELECT DISTINCT tool_checkout_id FROM invoice_line WHERE invoice_id = bill.id AND tool_checkout_id IS NOT NULL) link
                JOIN tool_checkout tc ON tc.id = link.tool_checkout_id
                JOIN tool t ON t.id = tc.tool_id), '[]'::json) AS "toolDeposits"
        FROM (SELECT i.*, t.total, sum(CASE WHEN i.is_void THEN 0 ELSE t.total END) OVER (ORDER BY i.issued_on, i.id) AS so_far
              FROM invoice i CROSS JOIN LATERAL (SELECT coalesce(sum(amount), 0) AS total FROM invoice_line WHERE invoice_id = i.id) t
              WHERE i.farmer_id = ${farmerId}) bill
        ORDER BY bill.issued_on DESC, bill.id DESC`,
  );
  const payments = await rows<KhataPayment>(
    db,
    sql`SELECT p.id, p.amount::text, p.method, p.reference, to_json(p.received_at) #>> '{}' AS "receivedAt", u.full_name AS "receivedBy", p.cancel_reason AS "cancelReason"
        FROM payment p JOIN app_user u ON u.id = p.received_by WHERE p.farmer_id = ${farmerId} ORDER BY p.received_at DESC, p.id DESC`,
  );
  return { farmer, jobs: await jobsToBill(db, farmerId), invoices: invoices.map((bill) => ({ ...bill, lines: bill.lines ?? [], toolDeposits: bill.toolDeposits ?? [] })), payments };
}

/** One bill to print. With `farmerId` it must be that farmer's own bill. A cancelled bill is never printed. */
export async function billToPrint(db: Db, invoiceId: number, farmerId?: number): Promise<{ bill: Invoice; farmer: KhataFarmer } | null> {
  if (!Number.isSafeInteger(invoiceId) || invoiceId <= 0) return null;
  const [owner] = await rows<{ farmer_id: number }>(db, sql`SELECT farmer_id FROM invoice WHERE id = ${invoiceId} AND NOT is_void`);
  if (!owner || (farmerId !== undefined && owner.farmer_id !== farmerId)) return null;
  const { farmer, invoices } = await farmerKhata(db, owner.farmer_id);
  const bill = invoices.find((one) => one.id === invoiceId);
  return bill ? { bill, farmer } : null;
}
