import "server-only";
import { rows, sql, type Db, type Tx } from "../db";
import { AppError } from "../errors";
import { bookingDetails } from "../messages/details";
import { queueMessage } from "../messages";
import { dateText, indiaDay, timeText } from "@/shared/dates";
import type { StopJob, StopJobResult } from "@/shared/schemas/jobs";
import type { User } from "../auth/session";
import type { RepairDone } from "@/shared/schemas/machines";
import { takeParts } from "../machines";
import { audit, type Actor } from "./bookings";
import { lockSchedule } from "./calendar";
import { bookFirstFree, endReplan, loadSearch, SEARCH_DAYS, tellMechanic } from "./replan";

const MINUTE = 60_000;
const round = (value: number) => Math.round(value * 100) / 100;

/** Acres this booking was meant to cover. An hour job has no acres of its own: the field, less what earlier machines did. */
export const JOB_ACRES = sql`CASE rs.billing_unit WHEN 'acre' THEN b.estimated_quantity ELSE fi.area_acres - (
    WITH RECURSIVE earlier AS (
      SELECT b.continues_booking_id AS id
      UNION ALL SELECT e.continues_booking_id FROM booking e JOIN earlier ON e.id = earlier.id
    ) SELECT coalesce(sum(done.area_covered_acres), 0) FROM earlier JOIN job_card done ON done.booking_id = earlier.id
  ) END::float8`;

/** The operator's jobs that are running now. Staff see everyone's. */
export function runningJobs(db: Db, user: User, bookingId?: number) {
  return rows<{
    id: number; bookingId: number; farmerName: string; villageName: string; villageNameHi: string | null; field: string; serviceName: string;
    serviceNameHi: string | null; acres: number; meterStart: number; machines: { id: number; code: string; type: string }[];
  }>(
    db,
    sql`SELECT jc.id, b.id AS "bookingId", f.full_name AS "farmerName", v.name AS "villageName", v.name_hi AS "villageNameHi", fi.label AS field,
               rs.name AS "serviceName", rs.name_hi AS "serviceNameHi", ${JOB_ACRES} AS acres, jc.hour_meter_start::float8 AS "meterStart",
               (SELECT json_agg(json_build_object('id', m.id, 'code', m.code, 'type', t.name) ORDER BY m.id <> jc.machine_id, m.id)
                FROM machine m JOIN machine_type t ON t.id = m.machine_type_id
                WHERE m.id = jc.machine_id OR m.id IN (SELECT ms.machine_id FROM machine_schedule ms WHERE ms.booking_id = b.id AND NOT ms.is_cancelled)) AS machines
        FROM job_card jc JOIN booking b ON b.id = jc.booking_id JOIN farmer f ON f.id = b.farmer_id JOIN field fi ON fi.id = b.field_id
        JOIN village v ON v.id = fi.village_id JOIN rental_service rs ON rs.id = b.rental_service_id
        WHERE jc.ended_at IS NULL AND b.status = 'in_progress'
          AND (${user.role !== "operator"} OR jc.operator_id = ${user.id}) AND (${bookingId ?? null}::bigint IS NULL OR b.id = ${bookingId ?? null}::bigint)
        ORDER BY jc.started_at`,
  );
}

/**
 * A machine broke down in the middle of a field. In one step: closes this job with what was done, sends the machine
 * for repair, tells the mechanic and same-day waiting farmers, and books the rest on another machine at the same price
 * and queue place. Keyed by `bookingId` (matching every other `/api/jobs/[id]/*` route).
 * `ago`: seconds since the operator saved it, when the phone had no signal. The other machine is still found from now on.
 */
export async function stopJob(tx: Tx, bookingId: number, input: StopJob, user: User, ago = 0): Promise<StopJobResult> {
  await lockSchedule(tx);
  const [job] = await rows<{
    job_card_id: number; booking_id: number; operator_id: number; machine_id: number; ended_at: string | null; started_at: string; meter_start: number; acres: number; billing_unit: string; quantity: number;
    farmer_id: number; service_id: number; service_code: string; village_id: number; village_name: string; village_name_hi: string | null; crop: string | null; hours: number | null; machine_ids: number[];
  }>(
    tx,
    sql`SELECT jc.id AS job_card_id, b.id AS booking_id, jc.operator_id, jc.machine_id, jc.ended_at, to_json(jc.started_at) #>> '{}' AS started_at, jc.hour_meter_start::float8 AS meter_start, ${JOB_ACRES} AS acres, rs.billing_unit,
               b.estimated_quantity::float8 AS quantity, b.farmer_id, rs.id AS service_id, rs.code AS service_code, fi.village_id,
               v.name AS village_name, v.name_hi AS village_name_hi, b.crop,
               (SELECT max(schedule_work_hours(ms.starts_at, ms.ends_at, ms.travel_minutes))::float8 FROM machine_schedule ms WHERE ms.booking_id = b.id AND NOT ms.is_cancelled) AS hours,
               ARRAY(SELECT ms.machine_id FROM machine_schedule ms WHERE ms.booking_id = b.id AND NOT ms.is_cancelled) AS machine_ids
        FROM job_card jc JOIN booking b ON b.id = jc.booking_id JOIN field fi ON fi.id = b.field_id JOIN village v ON v.id = fi.village_id JOIN rental_service rs ON rs.id = b.rental_service_id
        WHERE jc.booking_id = ${bookingId} FOR UPDATE OF jc, b`,
  );
  // Someone else's job looks the same as no job.
  if (!job || (user.role === "operator" && job.operator_id !== user.id)) throw new AppError(404, "NOT_FOUND", "That job does not exist.");
  const jobCardId = job.job_card_id;
  if (job.ended_at) {
    // A second tap, or a phone that sent it again after losing signal.
    const before = await stopResult(tx, bookingId);
    if (before) return before;
    throw new AppError(409, "JOB_FINISHED", "This job is already finished.");
  }
  if (input.machineId !== job.machine_id && !job.machine_ids.includes(input.machineId))
    throw new AppError(400, "WRONG_MACHINE", "That machine is not on this job.", { machineId: "Choose a machine on this job" });
  if (input.meterEnd < job.meter_start)
    throw new AppError(400, "METER_ORDER", "The reading cannot be lower than at the start.", { meterEnd: `It was ${job.meter_start} at the start` });
  const left = round(job.acres - input.acresDone);
  if (left <= 0) throw new AppError(400, "FIELD_DONE", "The whole field is done. Finish the job in the normal way.", { acresDone: `Less than ${round(job.acres)}` });

  const now = new Date();
  const stoppedAt = ago ? new Date(Math.max(now.getTime() - ago * 1000, new Date(job.started_at).getTime() + 1000)).toISOString() : now.toISOString();
  // The card first: the machine's hours and the block depend on it.
  await tx.execute(sql`UPDATE job_card SET ended_at = ${stoppedAt}, hour_meter_end = ${input.meterEnd}, area_covered_acres = ${input.acresDone || null} WHERE id = ${jobCardId}`);
  if (input.acresDone > 0) await tx.execute(sql`UPDATE booking SET status = 'completed' WHERE id = ${job.booking_id}`);
  // Nothing was done, so there is nothing to bill. Cancelling also frees its calendar.
  else await tx.execute(sql`UPDATE booking SET status = 'cancelled', cancel_reason = 'The machine broke down before any work was done' WHERE id = ${job.booking_id}`);

  // The rest of the booked time is free again. A job started before its booked time has no past block to keep.
  await tx.execute(sql`UPDATE machine_schedule SET
      is_cancelled = starts_at >= ${now.toISOString()}::timestamptz - interval '2 minutes',
      travel_minutes = CASE WHEN starts_at >= ${now.toISOString()}::timestamptz - interval '2 minutes' THEN travel_minutes
                            ELSE least(travel_minutes, floor(extract(epoch FROM ${now.toISOString()}::timestamptz - starts_at) / 60) - 1) END,
      ends_at = CASE WHEN starts_at >= ${now.toISOString()}::timestamptz - interval '2 minutes' THEN ends_at ELSE ${now.toISOString()}::timestamptz END
    WHERE booking_id = ${job.booking_id} AND NOT is_cancelled AND ends_at > ${now.toISOString()}::timestamptz`);
  await tx.execute(sql`UPDATE operator_schedule SET
      is_cancelled = starts_at >= ${now.toISOString()}::timestamptz - interval '2 minutes',
      ends_at = CASE WHEN starts_at >= ${now.toISOString()}::timestamptz - interval '2 minutes' THEN ends_at ELSE ${now.toISOString()}::timestamptz END
    WHERE booking_id = ${job.booking_id} AND NOT is_cancelled AND ends_at > ${now.toISOString()}::timestamptz`);

  const [machine] = await rows<{ code: string; engine_hours: string }>(
    tx,
    sql`UPDATE machine SET status = 'under_repair' WHERE id = ${input.machineId} RETURNING code, engine_hours`,
  );
  const [event] = await rows<{ id: number }>(
    tx,
    sql`INSERT INTO maintenance_event (machine_id, kind, reported_by, engine_hours, description, job_card_id)
        VALUES (${input.machineId}, 'breakdown', ${user.id}, ${machine!.engine_hours}, ${input.note}, ${jobCardId}) RETURNING id`,
  );
  await tellMechanic(tx, { eventId: event!.id, machineId: input.machineId, code: machine!.code, engineHours: machine!.engine_hours, note: input.note, at: stoppedAt, village: job.village_name_hi ?? job.village_name });

  // D4: Warn affected same-day farmers waiting behind this broken machine immediately.
  const todayDay = indiaDay(now);
  const waitingBehind = await rows<{ booking_id: number; farmer_id: number }>(
    tx,
    sql`SELECT DISTINCT later.id AS booking_id, later.farmer_id
        FROM machine_schedule ms
        JOIN booking later ON later.id = ms.booking_id
        WHERE ms.machine_id = ${input.machineId} AND NOT ms.is_cancelled
          AND later.id <> ${job.booking_id} AND later.status = 'scheduled'
          AND ms.ends_at > ${now.toISOString()}::timestamptz
          AND (ms.starts_at AT TIME ZONE 'Asia/Kolkata')::date = ${todayDay}::date
        ORDER BY later.id`,
  );
  for (const waiting of waitingBehind) {
    await queueMessage(tx, {
      farmerId: waiting.farmer_id,
      template: "breakdown_delay",
      key: `breakdown_delay:${event!.id}:${waiting.booking_id}`,
      values: (language) => ({
        machine_name: machine!.code,
        new_time: language === "hi" ? "जल्द नया समय बताएँगे" : "a new time shortly",
      }),
      details: await bookingDetails(tx, waiting.booking_id),
    });
  }

  // The rest of the field: same farmer, price, crop and place in the queue. The database allows only one.
  const share = left / job.acres;
  const quantity = job.billing_unit === "acre" ? left : Math.max(round(job.quantity * share), 0.01);
  const [next] = await rows<{ id: number }>(
    tx,
    sql`INSERT INTO booking (farmer_id, field_id, rental_service_id, season_id, crop, preferred_date, queued_at, queue_priority, queue_override_reason, queue_override_by,
                             quoted_rate, estimated_quantity, created_by, continues_booking_id, booked_by_name, booked_by_phone)
        SELECT farmer_id, field_id, rental_service_id, season_id, crop, preferred_date, queued_at, queue_priority, queue_override_reason, queue_override_by,
               quoted_rate, ${quantity}, ${user.id}, id, booked_by_name, booked_by_phone
        FROM booking WHERE id = ${job.booking_id} RETURNING id`,
  );
  const hours = Math.min(Math.max(Math.ceil((job.hours ?? 1) * share * 2) / 2, 0.5), 12);
  const until = new Date(now.getTime() + SEARCH_DAYS * 24 * 60 * MINUTE);
  const placed = await bookFirstFree(
    tx,
    await loadSearch(tx, now, until),
    { id: next!.id, service_id: job.service_id, service_code: job.service_code, village_id: job.village_id, crop: job.crop, hours, machine_ids: job.machine_ids, operator_id: job.operator_id },
    now,
  );
  if (placed) await tx.execute(sql`UPDATE booking SET status = 'scheduled' WHERE id = ${next!.id}`);
  const [operator] = placed?.operatorId ? await rows<{ phone: string }>(tx, sql`SELECT phone FROM app_user WHERE id = ${placed.operatorId}`) : [];
  await queueMessage(tx, {
    farmerId: job.farmer_id,
    template: placed ? "job_continues" : "job_waits",
    key: `job_stopped:${jobCardId}`,
    values: (language) => ({
      acres_done: String(input.acresDone),
      acres_left: String(left),
      ...(placed && {
        new_time: `${dateText(new Date(placed.startsAt), language)}, ${timeText(new Date(placed.startsAt), language)}`,
        operator_name: placed.operator ?? "",
        operator_phone: operator?.phone ?? "",
      }),
    }),
    details: await bookingDetails(tx, next!.id, ["operator"]),
  });
  await audit(tx, user, "job.stopped_by_breakdown", "job_card", jobCardId, { ...input, acresLeft: left, nextBookingId: next!.id, placed, ...(ago >= 60 && { minutesLate: Math.round(ago / 60) }) });
  return (await stopResult(tx, bookingId))!;
}

/** What happened when this job was stopped, or null if it ended normally. */
async function stopResult(db: Db, bookingId: number): Promise<StopJobResult | null> {
  const [row] = await rows<{ next_id: number; done: number; acres_left: number; starts_at: string | null; machines: string[]; operator: string | null }>(
    db,
    sql`SELECT b.id AS next_id, coalesce(jc.area_covered_acres, 0)::float8 AS done, ${JOB_ACRES} AS acres_left,
               (SELECT min(ms.starts_at + make_interval(mins => ms.travel_minutes::int)) FROM machine_schedule ms WHERE ms.booking_id = b.id AND NOT ms.is_cancelled) AS starts_at,
               ARRAY(SELECT m.code FROM machine_schedule ms JOIN machine m ON m.id = ms.machine_id WHERE ms.booking_id = b.id AND NOT ms.is_cancelled ORDER BY m.id) AS machines,
               (SELECT u.full_name FROM operator_schedule os JOIN app_user u ON u.id = os.operator_id WHERE os.booking_id = b.id AND NOT os.is_cancelled LIMIT 1) AS operator
        FROM job_card jc JOIN booking b ON b.continues_booking_id = jc.booking_id JOIN field fi ON fi.id = b.field_id JOIN rental_service rs ON rs.id = b.rental_service_id
        WHERE jc.booking_id = ${bookingId}`,
  );
  if (!row) return null;
  return {
    acresDone: row.done, acresLeft: round(row.acres_left), nextBookingId: row.next_id,
    next: row.starts_at ? { startsAt: new Date(row.starts_at).toISOString(), machines: row.machines, operator: row.operator } : null,
  };
}

/** Machines that broke in a field and are not repaired yet, for staff. */
export function fieldBreakdowns(db: Db) {
  return rows<{
    machineId: number; code: string; note: string; reportedAt: string; villageName: string; farmerName: string; farmerPhone: string;
    nextBookingId: number | null; nextStatus: string | null; nextStartsAt: string | null; nextMachines: string[]; laterJobs: number;
  }>(
    db,
    sql`SELECT DISTINCT ON (m.id) m.id AS "machineId", m.code, e.description AS note, to_json(e.reported_at) #>> '{}' AS "reportedAt", v.name AS "villageName",
               f.full_name AS "farmerName", f.phone AS "farmerPhone", n.id AS "nextBookingId", n.status AS "nextStatus",
               (SELECT to_json(min(ms.starts_at + make_interval(mins => ms.travel_minutes::int))) #>> '{}' FROM machine_schedule ms WHERE ms.booking_id = n.id AND NOT ms.is_cancelled) AS "nextStartsAt",
               ARRAY(SELECT x.code FROM machine_schedule ms JOIN machine x ON x.id = ms.machine_id WHERE ms.booking_id = n.id AND NOT ms.is_cancelled ORDER BY x.id) AS "nextMachines",
               (SELECT count(*)::int FROM machine_schedule ms JOIN booking later ON later.id = ms.booking_id
                WHERE ms.machine_id = m.id AND NOT ms.is_cancelled AND later.status = 'scheduled' AND ms.ends_at > now()) AS "laterJobs"
        FROM machine m JOIN maintenance_event e ON e.machine_id = m.id AND e.kind = 'breakdown' AND e.resolved_at IS NULL
        JOIN job_card jc ON jc.id = e.job_card_id JOIN booking b ON b.id = jc.booking_id JOIN farmer f ON f.id = b.farmer_id
        JOIN field fi ON fi.id = b.field_id JOIN village v ON v.id = fi.village_id LEFT JOIN booking n ON n.continues_booking_id = b.id
        WHERE m.status = 'under_repair' ORDER BY m.id, e.id DESC`,
  );
}

/** The machine works again. Saves the parts and labour, and frees its calendar, whichever screen the repair came from. */
export async function machineRepaired(tx: Tx, machineId: number, done: RepairDone, actor: Actor) {
  await lockSchedule(tx);
  const [machine] = await rows<{ status: string; engine_hours: string }>(tx, sql`SELECT status, engine_hours FROM machine WHERE id = ${machineId} FOR UPDATE`);
  if (!machine) throw new AppError(404, "NOT_FOUND", "That machine does not exist.");
  if (machine.status !== "under_repair") throw new AppError(409, "NOT_BROKEN", "That machine is not under repair.");
  // The newest open report carries the costs. A repair that nobody reported gets its own.
  const [event] = await rows<{ id: number }>(
    tx,
    sql`WITH open AS (SELECT id FROM maintenance_event WHERE machine_id = ${machineId} AND kind <> 'scheduled_service' AND resolved_at IS NULL ORDER BY id DESC LIMIT 1),
             made AS (INSERT INTO maintenance_event (machine_id, kind, reported_by, engine_hours, description)
                      SELECT ${machineId}, 'repair', ${actor.id}, ${machine.engine_hours}, 'Repair' WHERE NOT EXISTS (SELECT 1 FROM open) RETURNING id)
        SELECT id FROM open UNION ALL SELECT id FROM made`,
  );
  const open = await rows<{ id: number }>(
    tx,
    sql`SELECT id FROM replan WHERE cause = 'breakdown' AND machine_id = ${machineId} AND ended_at IS NULL AND ends_at > now()`,
  );
  for (const { id } of open) await endReplan(tx, id, actor);
  await tx.execute(sql`UPDATE machine_schedule SET is_cancelled = starts_at >= now(), ends_at = CASE WHEN starts_at < now() THEN now() ELSE ends_at END
    WHERE machine_id = ${machineId} AND kind = 'breakdown' AND NOT is_cancelled AND ends_at > now()`);
  await tx.execute(sql`UPDATE maintenance_event SET labour_cost = labour_cost + ${done.labourCost}, description = description || ${done.note ? `. Repair: ${done.note}` : ""}
    WHERE id = ${event!.id}`);
  await takeParts(tx, event!.id, done.parts, actor);
  await tx.execute(sql`UPDATE maintenance_event SET resolved_at = now() WHERE machine_id = ${machineId} AND kind <> 'scheduled_service' AND resolved_at IS NULL`);
  await tx.execute(sql`UPDATE machine SET status = 'available' WHERE id = ${machineId}`);
  await audit(tx, actor, "machine.repaired", "machine", machineId, done);
}
