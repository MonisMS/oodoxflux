import "server-only";
import { rows, sql, type Db, type Tx } from "../db";
import { AppError, pgError } from "../errors";
import { createStrawReaperRequest } from "../requests/straw-reaper";
import { audit } from "../scheduling/bookings";
import { lockSchedule } from "../scheduling/calendar";
import { BOOKING_NOTE } from "../scheduling/note";
import { JOB_ACRES } from "../scheduling/stop-job";
import type { User } from "../auth/session";
import { FUEL_METER_SLIP, type Job, type JobDispute, type JobFinish, type JobFuel, type JobStage, type JobSummary } from "@/shared/schemas/jobs";

// A job is one booking on an operator's day. Its record is the booking's job_card, made when the operator starts.
// Repeating an action that is already done returns the job as it is, so a second tap or a resend is safe.

export const MAX_PHOTOS = 10;
const notFound = () => new AppError(404, "NOT_FOUND", "Not found.");

const stage = sql`CASE WHEN jc.id IS NULL THEN 'scheduled' WHEN jc.ended_at IS NULL THEN 'started'
  WHEN jc.farmer_confirmed_at IS NOT NULL THEN 'agreed' WHEN jc.farmer_disputed_at IS NOT NULL THEN 'disputed' ELSE 'finished' END`;
const summary = sql`b.id, ${stage} AS stage, to_json(coalesce(slot.starts_at, jc.started_at)) #>> '{}' AS "startsAt", to_json(coalesce(slot.ends_at, jc.ended_at, jc.started_at)) #>> '{}' AS "endsAt",
  rs.name AS "serviceName", rs.name_hi AS "serviceNameHi", fa.full_name AS "farmerName", fa.phone AS "farmerPhone",
  v.name AS "villageName", v.name_hi AS "villageNameHi", fi.label AS "fieldLabel", trim_scale(fi.area_acres)::text AS "fieldAcres",
  m.code AS "machineCode", m.engine_hours::text AS "machineMeter",
  (SELECT string_agg(pulled.code, ' + ' ORDER BY pulled.code) FROM machine_schedule ps JOIN machine pulled ON pulled.id = ps.machine_id JOIN machine_type pt ON pt.id = pulled.machine_type_id
   WHERE ps.booking_id = b.id AND ps.kind = 'job' AND NOT ps.is_cancelled AND NOT pt.has_engine) AS "pulls",
  v.latitude::float8 AS latitude, v.longitude::float8 AS longitude`;
// The slot is the machine with the engine: its meter is the one the operator reads. Work starts after the drive.
// A breakdown can free the slot of a job that has started, so a started job keeps its last slot.
// A job card without a slot, such as one brought in from old records, is still a job.
const jobs = sql`booking b
  JOIN rental_service rs ON rs.id = b.rental_service_id JOIN farmer fa ON fa.id = b.farmer_id
  LEFT JOIN field fi ON fi.id = b.field_id JOIN village v ON v.id = coalesce(fi.village_id, fa.village_id)
  LEFT JOIN job_card jc ON jc.booking_id = b.id
  LEFT JOIN LATERAL (
    SELECT ms.machine_id, ms.starts_at + make_interval(mins => ms.travel_minutes::int) AS starts_at, ms.ends_at
    FROM machine_schedule ms JOIN machine sm ON sm.id = ms.machine_id JOIN machine_type mt ON mt.id = sm.machine_type_id
    WHERE ms.booking_id = b.id AND ms.kind = 'job' AND (jc.id IS NOT NULL OR NOT ms.is_cancelled) AND mt.has_engine
    ORDER BY ms.is_cancelled, ms.id DESC LIMIT 1
  ) slot ON true
  JOIN machine m ON m.id = coalesce(jc.machine_id, slot.machine_id)`;
/** The operator who started the job, or the one it is given to. */
const worker = sql`coalesce(jc.operator_id, (SELECT os.operator_id FROM operator_schedule os
  WHERE os.booking_id = b.id AND os.kind = 'job' AND NOT os.is_cancelled ORDER BY os.starts_at LIMIT 1))`;

/** An operator's jobs on an India day, and any job from an earlier day that still waits for them or the farmer. */
export const listJobs = (db: Db, operatorId: number, day: string) =>
  rows<JobSummary>(
    db,
    sql`SELECT ${summary} FROM ${jobs}
        WHERE b.status <> 'cancelled' AND ${worker} = ${operatorId}
          AND ((slot.starts_at AT TIME ZONE 'Asia/Kolkata')::date = ${day}::date OR ${stage} IN ('started', 'finished')
            OR (${stage} = 'scheduled' AND (slot.starts_at AT TIME ZONE 'Asia/Kolkata')::date < least(${day}::date, (now() AT TIME ZONE 'Asia/Kolkata')::date)))
        ORDER BY slot.starts_at`,
  );

/** What this operator does in the week after that day, so nobody has to ask the office. */
export const listNextJobs = (db: Db, operatorId: number, day: string) =>
  rows<JobSummary>(
    db,
    sql`SELECT ${summary} FROM ${jobs}
        WHERE b.status <> 'cancelled' AND ${worker} = ${operatorId} AND ${stage} = 'scheduled'
          AND (slot.starts_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${day}::date + 1 AND ${day}::date + 7
        ORDER BY slot.starts_at LIMIT 30`,
  );

/** One job. For an operator or a farmer, someone else's job is "not found". */
export async function getJob(db: Db, id: number, user: Who): Promise<Job> {
  const mine = "farmerId" in user ? sql`b.farmer_id = ${user.farmerId}` : user.role === "operator" ? sql`${worker} = ${user.id}` : sql`true`;
  const [job] = await rows<Omit<Job, "fuel" | "photos">>(
    db,
    sql`SELECT ${summary}, ${"farmerId" in user ? sql`NULL` : BOOKING_NOTE} AS note, jc.id AS "cardId", jc.hour_meter_start::text AS "hourMeterStart", jc.hour_meter_end::text AS "hourMeterEnd",
               trim_scale(jc.area_covered_acres)::text AS acres, jc.downtime_minutes AS "stuckMinutes", jc.downtime_reason AS "stuckReason",
               jc.stuck_engine_on AS "stuckEngineOn",
               CASE WHEN fi.id IS NOT NULL THEN json_build_object('acres', ${JOB_ACRES}, 'machines',
                 (SELECT json_agg(json_build_object('id', x.id, 'code', x.code, 'type', xt.name) ORDER BY x.id <> m.id, x.id)
                  FROM machine x JOIN machine_type xt ON xt.id = x.machine_type_id
                  WHERE x.id = m.id OR x.id IN (SELECT ms.machine_id FROM machine_schedule ms WHERE ms.booking_id = b.id AND NOT ms.is_cancelled))) END AS stop, to_json(jc.farmer_confirmed_at) #>> '{}' AS "agreedAt",
               CASE WHEN jc.farmer_disputed_at IS NOT NULL THEN coalesce(
                 (SELECT jsonb_build_object('about', a.details->'about', 'note', a.details->'note') FROM audit_log a
                  WHERE a.entity = 'booking' AND a.entity_id = b.id AND a.action = 'job.disputed' ORDER BY a.id DESC LIMIT 1),
                 jsonb_build_object('about', NULL, 'note', jc.farmer_dispute_note)) END AS dispute,
               (SELECT jsonb_build_object('reason', a.details->>'reason', 'changed', a.details->'after' <> '{}'::jsonb) FROM audit_log a
                WHERE a.entity = 'booking' AND a.entity_id = b.id AND a.action = 'job.settled' ORDER BY a.id DESC LIMIT 1) AS settled,
               CASE WHEN jc.farmer_confirmed_at IS NOT NULL THEN
                 (SELECT CASE WHEN a.details->>'on' = 'office' THEN jsonb_build_object('name', u.full_name, 'reason', a.details->>'reason') END
                  FROM audit_log a LEFT JOIN app_user u ON u.id = a.actor_id
                  WHERE a.entity = 'booking' AND a.entity_id = b.id AND a.action = 'job.agreed' ORDER BY a.id DESC LIMIT 1) END AS "agreedBy"
        FROM ${jobs} WHERE b.id = ${id} AND b.status <> 'cancelled' AND ${mine}`,
  );
  if (!job) throw notFound();
  const fuel = await rows<Job["fuel"][number]>(
    db,
    sql`SELECT id, trim_scale(litres)::text AS litres, amount::text, engine_hours_at_fill::text AS "hourMeter"
        FROM fuel_log WHERE job_card_id = ${job.cardId} ORDER BY id`,
  );
  const photos = await rows<{ id: number }>(db, sql`SELECT id FROM job_card_photo WHERE job_card_id = ${job.cardId} ORDER BY id`);
  return { ...job, fuel, photos: photos.map((p) => ({ id: p.id, url: `/api/jobs/${id}/photos/${p.id}` })) };
}

/** Locks the job, so two taps run one after the other, then reads it. */
export async function lockJob(tx: Tx, id: number, user: Who): Promise<Job> {
  await tx.execute(sql`SELECT 1 FROM booking WHERE id = ${id} FOR UPDATE`);
  return getJob(tx, id, user);
}

/** Who acts on a job: a login, or the farmer on their own private link. */
export type Who = User | { farmerId: number };
const actorOf = (who: Who) => ({ id: "farmerId" in who ? null : who.id });

const past = (job: Job, ...stages: JobStage[]) => stages.includes(job.stage);
function mustBeStarted(job: Job) {
  if (job.stage === "scheduled") throw new AppError(409, "JOB_NOT_STARTED", "Start the job first.");
}
export function mustNotBeAgreed(job: Job) {
  if (job.stage === "agreed") throw new AppError(409, "ALREADY_AGREED", "The farmer has already agreed to this job.");
}

/** The database refuses readings that cannot be right. This names the box to check. */
export async function checked<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    switch (pgError(error)?.constraint) {
      case "meter_start_matches_machine":
        throw new AppError(400, "METER_START", "This is far from the machine's last reading. Check the meter.", { hourMeterStart: "jobs.errors.meterStart" });
      case "meter_within_elapsed_time":
        throw new AppError(400, "METER_TOO_HIGH", "That is too many hours for this job. Check the meter.", { hourMeterEnd: "jobs.errors.meterTooHigh" });
      case "downtime_within_meter":
        throw new AppError(400, "STUCK_TOO_LONG", "The stuck time is longer than the engine ran.", { stuckMinutes: "jobs.errors.stuckTooLong" });
    }
    throw error;
  }
}

/** One operator and one machine do one job at a time, on working machines, and no engine hour is recorded twice. */
async function checkCanStart(tx: Tx, id: number, hourMeterStart: string, job: Job, user: User) {
  const [now] = await rows<{ broken: boolean; operatorBusy: boolean; machineBusy: boolean; lastEnd: string | null }>(
    tx,
    sql`SELECT EXISTS (SELECT 1 FROM machine_schedule ms JOIN machine sm ON sm.id = ms.machine_id
                 WHERE ms.booking_id = ${id} AND NOT ms.is_cancelled AND sm.status = 'under_repair') AS broken,
               EXISTS (SELECT 1 FROM job_card jc WHERE jc.ended_at IS NULL AND jc.operator_id = ${user.id}) AS "operatorBusy",
               EXISTS (SELECT 1 FROM job_card jc WHERE jc.ended_at IS NULL AND jc.machine_id = m.id) AS "machineBusy",
               (SELECT jc.hour_meter_end::text FROM job_card jc WHERE jc.machine_id = m.id AND jc.hour_meter_end IS NOT NULL
                ORDER BY jc.ended_at DESC, jc.id DESC LIMIT 1) AS "lastEnd"
        FROM machine m WHERE m.code = ${job.machineCode}`,
  );
  if (now!.broken) throw new AppError(409, "MACHINE_BROKEN", "This machine is under repair. Call the office.");
  if (now!.operatorBusy) throw new AppError(409, "FINISH_OTHER_JOB", "Finish your other job first.");
  if (now!.machineBusy) throw new AppError(409, "MACHINE_ON_OTHER_JOB", "This machine is still on another job. Call the office.");
  // Those hours are on the last farmer's bill already.
  if (now!.lastEnd !== null && Number(hourMeterStart) < Number(now!.lastEnd))
    throw new AppError(400, "METER_ALREADY_USED", `The last job on this machine ended at ${now!.lastEnd}. Check the meter.`, { hourMeterStart: "jobs.errors.meterUsed" });
}

/** Work sent late carries its own time, which counts for pay. The office can see that in the log. */
async function noteLate(tx: Tx, id: number, step: "start" | "finish", ago: number, user: User) {
  if (ago >= 60) await audit(tx, user, "job.sent_late", "booking", id, { step, minutes: Math.round(ago / 60) });
}

/** `ago`: seconds since the operator tapped Start, when the phone had no signal. */
export async function startJob(tx: Tx, id: number, hourMeterStart: string, user: User, ago = 0): Promise<Job> {
  // Also waits for staff who are moving or cancelling this job.
  await lockSchedule(tx);
  const job = await lockJob(tx, id, user);
  if (job.stage !== "scheduled") return job;
  await checkCanStart(tx, id, hourMeterStart, job, user);
  // Never before the last job of this operator or machine ended, so no hour is paid twice.
  const startedAt = ago
    ? sql`greatest(now() - make_interval(secs => ${ago}), (SELECT max(jc.ended_at) FROM job_card jc WHERE jc.operator_id = ${user.id} OR jc.machine_id = m.id))`
    : sql`now()`;
  await checked(() =>
    tx.execute(sql`INSERT INTO job_card (booking_id, machine_id, operator_id, started_at, hour_meter_start)
      SELECT ${id}, m.id, ${user.id}, ${startedAt}, ${hourMeterStart}::numeric FROM machine m WHERE m.code = ${job.machineCode}`),
  );
  await tx.execute(sql`UPDATE booking SET status = 'in_progress' WHERE id = ${id}`);
  await noteLate(tx, id, "start", ago, user);
  return getJob(tx, id, user);
}

/** The start reading was typed wrong. Without this the true end reading is refused, and the operator and machine are stuck. */
export async function correctStart(tx: Tx, id: number, hourMeterStart: string, user: User): Promise<Job> {
  const job = await lockJob(tx, id, user);
  mustBeStarted(job);
  if (job.stage !== "started") throw new AppError(409, "JOB_FINISHED", "This job is finished.");
  if (Number(hourMeterStart) === Number(job.hourMeterStart)) return job;
  const [last] = await rows<{ end: string }>(
    tx,
    sql`SELECT other.hour_meter_end::text AS end FROM job_card jc JOIN job_card other ON other.machine_id = jc.machine_id AND other.hour_meter_end IS NOT NULL
        WHERE jc.booking_id = ${id} ORDER BY other.ended_at DESC, other.id DESC LIMIT 1`,
  );
  if (last && Number(hourMeterStart) < Number(last.end))
    throw new AppError(400, "METER_ALREADY_USED", `The last job on this machine ended at ${last.end}. Check the meter.`, { hourMeterStart: "jobs.errors.meterUsed" });
  await checked(() => tx.execute(sql`UPDATE job_card SET hour_meter_start = ${hourMeterStart}::numeric WHERE booking_id = ${id}`));
  await audit(tx, user, "job.start_corrected", "booking", id, { from: job.hourMeterStart, to: hourMeterStart });
  return getJob(tx, id, user);
}

export async function addFuel(tx: Tx, id: number, fill: JobFuel, user: User, ago = 0): Promise<Job> {
  const job = await lockJob(tx, id, user);
  mustBeStarted(job);
  if (Number(fill.hourMeter) < Number(job.hourMeterStart))
    throw new AppError(400, "METER_ORDER", "The meter cannot be lower than at the start.", { hourMeter: "jobs.errors.meterOrder" });
  if (Number(fill.hourMeter) > Number(job.hourMeterEnd ?? job.hourMeterStart) + FUEL_METER_SLIP)
    throw new AppError(400, "METER_TOO_HIGH", "That reading is too high for this job. Check the meter.", { hourMeter: "jobs.errors.meterTooHigh" });
  if (fill.key) {
    const [seen] = await rows(
      tx,
      sql`SELECT 1 FROM audit_log WHERE action = 'fuel.logged' AND entity = 'booking' AND entity_id = ${id} AND details->>'key' = ${fill.key}`,
    );
    if (seen) return getJob(tx, id, user);
    await tx.execute(sql`INSERT INTO fuel_log (machine_id, job_card_id, litres, amount, engine_hours_at_fill, filled_by, filled_at)
      SELECT jc.machine_id, jc.id, ${fill.litres}::numeric, ${fill.amount}::numeric, ${fill.hourMeter}::numeric, ${user.id}, now() - make_interval(secs => ${ago})
      FROM job_card jc WHERE jc.booking_id = ${id}`);
    await audit(tx, user, "fuel.logged", "booking", id, { key: fill.key, litres: fill.litres, amount: fill.amount, hourMeter: fill.hourMeter });
    return getJob(tx, id, user);
  }
  // Without a key, the same litres, cost and meter reading on one job is a second tap, not a second fill.
  await tx.execute(sql`INSERT INTO fuel_log (machine_id, job_card_id, litres, amount, engine_hours_at_fill, filled_by, filled_at)
    SELECT jc.machine_id, jc.id, ${fill.litres}::numeric, ${fill.amount}::numeric, ${fill.hourMeter}::numeric, ${user.id}, now() - make_interval(secs => ${ago})
    FROM job_card jc WHERE jc.booking_id = ${id} AND NOT EXISTS (
      SELECT 1 FROM fuel_log f WHERE f.job_card_id = jc.id AND f.litres = ${fill.litres}::numeric
        AND f.amount = ${fill.amount}::numeric AND f.engine_hours_at_fill = ${fill.hourMeter}::numeric)`);
  return getJob(tx, id, user);
}

/** Refuses early, before the photo is stored. */
export async function checkPhotoAllowed(db: Db, id: number, user: User) {
  const job = await getJob(db, id, user);
  mustBeStarted(job);
  mustNotBeAgreed(job);
  if (job.photos.length >= MAX_PHOTOS) throw new AppError(409, "TOO_MANY_PHOTOS", `A job can have ${MAX_PHOTOS} photos.`);
}

/** Links a stored photo to the job. The same photo sent again is kept once. */
export async function addPhoto(tx: Tx, id: number, path: string, user: User): Promise<Job> {
  const job = await lockJob(tx, id, user);
  mustBeStarted(job);
  mustNotBeAgreed(job);
  const [known] = await rows(tx, sql`SELECT 1 FROM job_card_photo WHERE photo_path = ${path}`);
  if (known) return job;
  if (job.photos.length >= MAX_PHOTOS) throw new AppError(409, "TOO_MANY_PHOTOS", `A job can have ${MAX_PHOTOS} photos.`);
  await tx.execute(sql`INSERT INTO job_card_photo (job_card_id, photo_path, uploaded_by)
    SELECT id, ${path}, ${user.id} FROM job_card WHERE booking_id = ${id}`);
  await tx.execute(sql`UPDATE job_card SET finished_field_photo_path = coalesce(finished_field_photo_path, ${path}) WHERE booking_id = ${id}`);
  return getJob(tx, id, user);
}

export async function photoPath(db: Db, id: number, photoId: number, user: Who): Promise<string> {
  await getJob(db, id, user);
  const [photo] = await rows<{ path: string }>(
    db,
    sql`SELECT p.photo_path AS path FROM job_card_photo p JOIN job_card jc ON jc.id = p.job_card_id
        WHERE p.id = ${photoId} AND jc.booking_id = ${id}`,
  );
  if (!photo) throw notFound();
  return photo.path;
}

/** The rest of the booked time is free again. A job done before its booked time has no past block to keep. */
async function freeCalendar(tx: Tx, id: number) {
  const early = sql`starts_at >= now() - interval '2 minutes'`;
  await tx.execute(sql`UPDATE machine_schedule SET is_cancelled = ${early},
      travel_minutes = CASE WHEN ${early} THEN travel_minutes ELSE least(travel_minutes, floor(extract(epoch FROM now() - starts_at) / 60) - 1) END,
      ends_at = CASE WHEN ${early} THEN ends_at ELSE now() END
    WHERE booking_id = ${id} AND NOT is_cancelled AND ends_at > now()`);
  await tx.execute(sql`UPDATE operator_schedule SET is_cancelled = ${early}, ends_at = CASE WHEN ${early} THEN ends_at ELSE now() END
    WHERE booking_id = ${id} AND NOT is_cancelled AND ends_at > now()`);
}

export function checkMeterEnd(job: Job, hourMeterEnd: string) {
  if (Number(hourMeterEnd) < Number(job.hourMeterStart))
    throw new AppError(400, "METER_ORDER", "The end meter cannot be lower than the start.", { hourMeterEnd: "jobs.errors.meterOrder" });
  if (Number(hourMeterEnd) === Number(job.hourMeterStart))
    throw new AppError(400, "METER_NOT_MOVED", "The meter has not moved since the start. Read it again.", { hourMeterEnd: "jobs.errors.meterNotMoved" });
}

export async function finishJob(tx: Tx, id: number, input: JobFinish, user: User, ago = 0): Promise<Job> {
  await lockSchedule(tx);
  const job = await lockJob(tx, id, user);
  mustBeStarted(job);
  if (past(job, "finished", "agreed", "disputed")) return job;
  checkMeterEnd(job, input.hourMeterEnd);
  if (job.photos.length === 0) throw new AppError(409, "PHOTO_NEEDED", "Add a photo of the finished field first.");
  const stuck = input.stuckMinutes > 0;
  const endedAt = ago ? sql`greatest(now() - make_interval(secs => ${ago}), started_at + interval '1 second')` : sql`now()`;
  await checked(() =>
    tx.execute(sql`UPDATE job_card SET ended_at = ${endedAt}, hour_meter_end = ${input.hourMeterEnd}::numeric,
        area_covered_acres = ${input.acres}::numeric, downtime_minutes = ${input.stuckMinutes},
        downtime_reason = ${stuck ? input.stuckReason! : null}, stuck_engine_on = ${stuck ? input.stuckEngineOn! : true}
      WHERE booking_id = ${id}`),
  );
  await tx.execute(sql`UPDATE booking SET status = 'completed' WHERE id = ${id}`);
  await freeCalendar(tx, id);
  await noteLate(tx, id, "finish", ago, user);
  return getJob(tx, id, user);
}

export function mustBeFinished(job: Job) {
  if (past(job, "scheduled", "started")) throw new AppError(409, "JOB_NOT_FINISHED", "Finish the job first.");
}

/** The yes itself, from the farmer or from staff for them. A harvest is then offered a straw reaper. */
export async function confirmWork(
  tx: Tx,
  job: Job,
  user: Who,
  how: { on: "operator_phone" | "farmer_phone" | "office"; reason?: string; signaturePath?: string },
): Promise<Job> {
  // A job stopped by a breakdown ends before its photo is taken.
  if (job.photos.length === 0) throw new AppError(409, "PHOTO_NEEDED", "Add a photo of the finished field first.");
  const method = how.on === "office" ? "office" : how.signaturePath ? "signature" : "checkbox";
  await tx.execute(sql`UPDATE job_card SET farmer_confirmed_at = now(), farmer_confirm_method = ${method}, farmer_signature_path = ${how.signaturePath ?? null}
    WHERE booking_id = ${job.id}`);
  await audit(tx, actorOf(user), "job.agreed", "booking", job.id, { on: how.on, method, ...(how.reason && { reason: how.reason }) });
  await createStrawReaperRequest(tx, job.id, actorOf(user));
  return getJob(tx, job.id, user);
}

/** Looks before a signature is saved as a file. False when the farmer has agreed already. */
export async function checkAgreeAllowed(db: Db, id: number, user: User): Promise<boolean> {
  const job = await getJob(db, id, user);
  mustBeFinished(job);
  if (job.stage === "agreed") return false;
  if (job.stage === "disputed") throw new AppError(409, "JOB_DISPUTED", "The farmer disputed this job. The office will settle it.");
  if (job.photos.length === 0) throw new AppError(409, "PHOTO_NEEDED", "Add a photo of the finished field first.");
  return true;
}

/** The farmer agrees on the operator's phone, or on their own. From here the job can be billed. */
export async function agreeJob(tx: Tx, id: number, user: Who, signaturePath?: string): Promise<Job> {
  const job = await lockJob(tx, id, user);
  mustBeFinished(job);
  if (job.stage === "agreed") return job;
  if (job.stage === "disputed") throw new AppError(409, "JOB_DISPUTED", "The farmer disputed this job. The office will settle it.");
  return confirmWork(tx, job, user, { on: "farmerId" in user ? "farmer_phone" : "operator_phone", signaturePath });
}

/** The farmer does not agree. The record stays as it is, and the office settles it before any bill. */
export async function disputeJob(tx: Tx, id: number, input: JobDispute, user: Who): Promise<Job> {
  const job = await lockJob(tx, id, user);
  mustBeFinished(job);
  mustNotBeAgreed(job);
  if (job.stage === "disputed") return job;
  const note = input.note || null;
  await tx.execute(sql`UPDATE job_card SET farmer_disputed_at = now(), farmer_dispute_note = ${note ?? input.about} WHERE booking_id = ${id}`);
  await audit(tx, actorOf(user), "job.disputed", "booking", id, { about: input.about, note });
  return getJob(tx, id, user);
}
