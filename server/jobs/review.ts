import "server-only";
import { rows, sql, type Db, type Tx } from "../db";
import { AppError } from "../errors";
import { REOPENED_FOLLOWUP_NOTE } from "../requests/straw-reaper";
import { audit } from "../scheduling/bookings";
import type { User } from "../auth/session";
import { acresLookWrong } from "@/shared/money";
import type { ReviewJob, ReviewRow, ReviewStep, Settle } from "@/shared/schemas/review";
import type { Job } from "@/shared/schemas/jobs";
import { checked, checkMeterEnd, confirmWork, getJob, lockJob, mustBeFinished, mustNotBeAgreed } from "./index";

// The office settles what a farmer does not accept. The record is corrected or kept, always with a reason, and then
// the farmer is asked again. Old values stay in audit_log.

const liveBill = sql`(SELECT il.invoice_id FROM invoice_line il JOIN invoice i ON i.id = il.invoice_id AND NOT i.is_void WHERE il.job_card_id = jc.id LIMIT 1)`;
const state = sql`CASE WHEN jc.farmer_confirmed_at IS NOT NULL THEN 'agreed' WHEN jc.farmer_disputed_at IS NOT NULL THEN 'disputed'
  WHEN jc.ended_at IS NOT NULL THEN 'waiting' ELSE 'working' END`;

async function finishedJobs(db: Db, id?: number): Promise<ReviewRow[]> {
  const found = await rows<Omit<ReviewRow, "acresWarning">>(
    db,
    sql`WITH RECURSIVE part AS (
          SELECT id, id AS root FROM booking WHERE continues_booking_id IS NULL
          UNION ALL SELECT b.id, part.root FROM booking b JOIN part ON b.continues_booking_id = part.id
        ), whole AS (
          SELECT part.root, sum(jc.area_covered_acres) AS acres, bool_and(jc.ended_at IS NOT NULL) AS complete
          FROM part JOIN booking b ON b.id = part.id AND b.status <> 'cancelled' LEFT JOIN job_card jc ON jc.booking_id = part.id GROUP BY part.root
        )
        SELECT b.id, ${state} AS state, fa.id AS "farmerId", fa.full_name AS "farmerName", fa.phone AS "farmerPhone", v.name AS "villageName", v.name_hi AS "villageNameHi",
               rs.name AS "serviceName", rs.name_hi AS "serviceNameHi", fi.label AS "fieldLabel", m.code AS "machineCode",
               u.full_name AS "operatorName", u.phone AS "operatorPhone", to_json(jc.ended_at) #>> '{}' AS "doneAt",
               said.details->>'about' AS about, CASE WHEN said.id IS NULL THEN jc.farmer_dispute_note ELSE said.details->>'note' END AS note,
               rs.billing_unit AS unit, b.quoted_rate::text AS rate,
               CASE WHEN EXISTS (SELECT 1 FROM booking next WHERE next.continues_booking_id = b.id AND next.status <> 'cancelled') THEN 0::numeric(10,2) ELSE b.minimum_charge END::text AS "minimumCharge",
               trim_scale(whole.acres)::text AS "acresDone", whole.complete,
               trim_scale(CASE rs.billing_unit WHEN 'acre' THEN first.estimated_quantity ELSE fi.area_acres END)::text AS "acresBooked", ${liveBill} AS "invoiceId"
        FROM job_card jc JOIN booking b ON b.id = jc.booking_id JOIN part ON part.id = b.id JOIN whole ON whole.root = part.root
        JOIN booking first ON first.id = part.root JOIN rental_service rs ON rs.id = b.rental_service_id
        JOIN farmer fa ON fa.id = b.farmer_id LEFT JOIN field fi ON fi.id = b.field_id JOIN village v ON v.id = coalesce(fi.village_id, fa.village_id)
        JOIN machine m ON m.id = jc.machine_id JOIN app_user u ON u.id = jc.operator_id
        LEFT JOIN LATERAL (SELECT a.id, a.details FROM audit_log a WHERE jc.farmer_disputed_at IS NOT NULL AND a.entity = 'booking' AND a.entity_id = b.id
                           AND a.action = 'job.disputed' ORDER BY a.id DESC LIMIT 1) said ON true
        WHERE jc.ended_at IS NOT NULL AND b.status <> 'cancelled' AND ${id === undefined ? sql`${liveBill} IS NULL` : sql`b.id = ${id}`}
        ORDER BY jc.ended_at, b.id`,
  );
  return found.map((row) => ({ ...row, acresWarning: row.complete && acresLookWrong(Number(row.acresDone), Number(row.acresBooked)) }));
}

/** Finished jobs that are not on a bill yet, the longest waiting first. */
export const reviewList = (db: Db) => finishedJobs(db);

const STEPS: Record<string, ReviewStep["action"]> = { "job.disputed": "disputed", "job.settled": "settled", "job.agreed": "agreed", "job.reopened": "reopened" };

/** Everything the office needs to settle one job. */
export async function reviewJob(db: Db, id: number, user: User): Promise<ReviewJob> {
  const [row] = await finishedJobs(db, id);
  if (!row) throw new AppError(404, "NOT_FOUND", "Not found.");
  const parts = await rows<ReviewJob["parts"][number]>(
    db,
    sql`WITH RECURSIVE up AS (
          SELECT id, continues_booking_id FROM booking WHERE id = ${id}
          UNION ALL SELECT b.id, b.continues_booking_id FROM booking b JOIN up ON b.id = up.continues_booking_id
        ), part AS (
          SELECT id, 1 AS place FROM up WHERE continues_booking_id IS NULL
          UNION ALL SELECT b.id, part.place + 1 FROM booking b JOIN part ON b.continues_booking_id = part.id
        )
        SELECT b.id, m.code AS "machineCode", trim_scale(jc.area_covered_acres)::text AS acres, ${state} AS state
        FROM part JOIN booking b ON b.id = part.id AND b.status <> 'cancelled' LEFT JOIN job_card jc ON jc.booking_id = b.id LEFT JOIN machine m ON m.id = jc.machine_id
        ORDER BY part.place`,
  );
  type Details = { reason?: string; note?: string | null; on?: string; before?: Record<string, unknown>; after?: Record<string, unknown> };
  const steps = await rows<{ id: number; action: string; at: string; by: string | null; details: Details }>(
    db,
    sql`SELECT a.id, a.action, to_json(a.at) #>> '{}' AS at, u.full_name AS by, a.details FROM audit_log a LEFT JOIN app_user u ON u.id = a.actor_id
        WHERE a.entity = 'booking' AND a.entity_id = ${id} AND a.action IN ('job.disputed', 'job.settled', 'job.agreed', 'job.reopened') ORDER BY a.id DESC`,
  );
  const text = (value: unknown) => (value === null || value === undefined ? "" : String(value));
  const history = steps.map(({ id: step, action, at, by, details }) => ({
    id: step, at, by,
    action: details.on === "office" ? ("agreed_by_office" as const) : STEPS[action]!,
    reason: details.reason ?? details.note ?? null,
    changes: Object.entries(details.after ?? {}).map(([what, to]) => ({ what: what as ReviewStep["changes"][number]["what"], from: text(details.before?.[what]), to: text(to) })),
  }));
  return { ...row, job: await getJob(db, id, user), parts, history };
}

/** Corrects the record, or keeps it as it is, and asks the farmer again. */
export async function settleJob(tx: Tx, id: number, input: Settle, user: User): Promise<Job> {
  const job = await lockJob(tx, id, user);
  mustBeFinished(job);
  mustNotBeAgreed(job);
  const stuck = input.stuckMinutes > 0;
  const old = { hourMeterEnd: Number(job.hourMeterEnd), acres: Number(job.acres), stuckMinutes: job.stuckMinutes ?? 0, stuckReason: job.stuckReason, stuckEngineOn: job.stuckEngineOn ?? true };
  const now: typeof old = {
    hourMeterEnd: Number(input.hourMeterEnd), acres: Number(input.acres), stuckMinutes: input.stuckMinutes,
    stuckReason: stuck ? input.stuckReason! : null, stuckEngineOn: stuck ? input.stuckEngineOn! : true,
  };
  const changed = (Object.keys(now) as (keyof typeof now)[]).filter((what) => now[what] !== old[what]);
  // A second tap: the first one has settled it already.
  if (changed.length === 0 && job.stage === "finished") return job;
  const meter = changed.includes("hourMeterEnd");
  if (meter) {
    checkMeterEnd(job, input.hourMeterEnd);
    const [next] = await rows<{ start: string }>(
      tx,
      sql`SELECT later.hour_meter_start::text AS start FROM job_card jc JOIN job_card later ON later.machine_id = jc.machine_id AND later.started_at > jc.started_at
          WHERE jc.booking_id = ${id} ORDER BY later.started_at LIMIT 1`,
    );
    // Those hours are on the next farmer's job.
    if (next && now.hourMeterEnd > old.hourMeterEnd && now.hourMeterEnd > Number(next.start))
      throw new AppError(400, "METER_OVER_NEXT", `The next job on this machine started at ${next.start}.`, { hourMeterEnd: "review.errors.meterNext" });
  }
  // The meter is named only when it changes: the database checks a reading again each time it is written.
  await checked(() =>
    tx.execute(sql`UPDATE job_card SET area_covered_acres = ${input.acres}::numeric, downtime_minutes = ${now.stuckMinutes}, downtime_reason = ${now.stuckReason},
        stuck_engine_on = ${now.stuckEngineOn}, farmer_disputed_at = NULL, farmer_dispute_note = NULL ${meter ? sql`, hour_meter_end = ${input.hourMeterEnd}::numeric` : sql``}
      WHERE booking_id = ${id}`),
  );
  const only = (values: typeof old) => Object.fromEntries(changed.map((what) => [what, values[what]]));
  await audit(tx, user, "job.settled", "booking", id, { reason: input.reason, before: only(old), after: only(now) });
  return getJob(tx, id, user);
}

/** The farmer is away and said yes on the phone. A dispute is settled first, so the record is right before anyone agrees. */
export async function agreeForFarmer(tx: Tx, id: number, reason: string, user: User): Promise<Job> {
  const job = await lockJob(tx, id, user);
  mustBeFinished(job);
  if (job.stage === "agreed") return job;
  if (job.stage === "disputed") throw new AppError(409, "SETTLE_FIRST", "Settle what the farmer disputed first.");
  return confirmWork(tx, job, user, { on: "office", reason });
}

/** Opens an agreed job again, such as after its wrong bill was cancelled. The farmer must agree once more. */
export async function reopenJob(tx: Tx, id: number, reason: string, user: User): Promise<Job> {
  const job = await lockJob(tx, id, user);
  mustBeFinished(job);
  if (job.stage !== "agreed") return job;
  // Waits for a bill that is being made with this job.
  await tx.execute(sql`SELECT 1 FROM job_card WHERE booking_id = ${id} FOR UPDATE`);
  const [bill] = await rows<{ id: number | null }>(tx, sql`SELECT ${liveBill} AS id FROM job_card jc WHERE jc.booking_id = ${id}`);
  if (bill?.id) throw new AppError(409, "ON_A_BILL", "This job is on a bill. Cancel the bill first.");
  await tx.execute(sql`UPDATE job_card SET farmer_confirmed_at = NULL, farmer_disputed_at = NULL, farmer_dispute_note = NULL, farmer_confirm_method = NULL, farmer_signature_path = NULL WHERE booking_id = ${id}`);
  // D3: Close any unhandled straw-reaper follow-up request linked to this harvest chain (root or split part).
  await tx.execute(sql`WITH RECURSIVE up AS (
      SELECT id, continues_booking_id FROM booking WHERE id = ${id}
      UNION ALL SELECT b.id, b.continues_booking_id FROM booking b JOIN up ON b.id = up.continues_booking_id
    ), part AS (
      SELECT id FROM up WHERE continues_booking_id IS NULL
      UNION ALL SELECT b.id FROM booking b JOIN part ON b.continues_booking_id = part.id
    )
    UPDATE booking_request SET status = 'declined', note = coalesce(note || E'\n', '') || ${REOPENED_FOLLOWUP_NOTE}, handled_by = ${user.id}, handled_at = now()
    WHERE channel = 'system_followup' AND status = 'new' AND parent_booking_id IN (SELECT id FROM part)`);
  await audit(tx, user, "job.reopened", "booking", id, { reason });
  return getJob(tx, id, user);
}
