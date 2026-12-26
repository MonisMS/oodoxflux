import "server-only";
import { rows, sql, withTransaction, type Db, type Tx } from "../db";
import { AppError, toAppError } from "../errors";
import { bookingDetails } from "../messages/details";
import { queueMessage, queueMessageToPhone } from "../messages";
import { dateText, fromIndia, indiaDay, indiaHour, timeText } from "@/shared/dates";
import type { Answer, NewTime, ReplanApply, ReplanEvent, ReplanJob, ReplanReason, ReplanResult } from "@/shared/schemas/replan";
import { audit, freeSlot, lockOpenBooking, placeInSlot, tellScheduled, WORK_DAY, type Actor } from "./bookings";
import { addToCalendar, checkSlot, loadCalendar, loadServiceNeeds, lockSchedule, villagePlace, type ServiceNeeds, type SlotCheck } from "./calendar";
import type { Place } from "./travel";

// Rain, a breakdown or leave stops some booked jobs. The preview really makes the changes in a transaction and then
// undoes them, so what staff see is what would happen. Approving does it again and checks everything afresh.

export const SEARCH_DAYS = 5;
const DAY = 86_400_000;

interface Affected {
  id: number;
  farmer_id: number;
  farmer_name: string;
  farmer_phone: string;
  service_id: number;
  service_code: string;
  service_name: string;
  service_name_hi: string | null;
  village_id: number;
  village_name: string;
  village_name_hi: string | null;
  crop: string | null;
  starts_at: string;
  hours: number;
  machine_ids: number[];
  machine_codes: string[];
  operator_id: number | null;
  operator_name: string | null;
}

/** Jobs with a time that this event stops and that have not started, in queue order: first asked, first served. */
function findAffected(tx: Tx, event: ReplanEvent) {
  const stopped =
    event.cause === "rain"
      ? sql`j.village_id = ANY(${sql.param(event.villageIds)}::int[]) AND j.work_starts_at < ${event.endsAt}::timestamptz AND j.ends_at > ${event.startsAt}::timestamptz`
      : event.cause === "breakdown"
        ? sql`EXISTS (SELECT 1 FROM machine_schedule x WHERE x.booking_id = j.id AND NOT x.is_cancelled AND x.machine_id = ${event.machineId}
                AND x.starts_at < ${event.endsAt}::timestamptz AND x.ends_at > ${event.startsAt}::timestamptz)`
        : sql`EXISTS (SELECT 1 FROM operator_schedule x WHERE x.booking_id = j.id AND NOT x.is_cancelled AND x.operator_id = ${event.operatorId}
                AND x.starts_at < ${event.endsAt}::timestamptz AND x.ends_at > ${event.startsAt}::timestamptz)`;
  return rows<Affected & Record<string, unknown>>(
    tx,
    sql`SELECT j.id, j.farmer_id, fa.full_name AS farmer_name, fa.phone AS farmer_phone, j.rental_service_id AS service_id,
               rs.code AS service_code, rs.name AS service_name, rs.name_hi AS service_name_hi, j.village_id, v.name AS village_name, v.name_hi AS village_name_hi, j.crop,
               j.work_starts_at AS starts_at, (extract(epoch FROM j.ends_at - j.work_starts_at) / 3600)::float8 AS hours,
               j.machine_ids, j.machine_codes, os.operator_id, u.full_name AS operator_name
        FROM (
          SELECT b.*, coalesce(fi.village_id, f.village_id) AS village_id,
                 min(ms.starts_at + make_interval(mins => ms.travel_minutes::int)) AS work_starts_at, max(ms.ends_at) AS ends_at,
                 array_agg(m.id ORDER BY m.id) AS machine_ids, array_agg(m.code ORDER BY m.id) AS machine_codes
          FROM booking b JOIN farmer f ON f.id = b.farmer_id LEFT JOIN field fi ON fi.id = b.field_id
          JOIN machine_schedule ms ON ms.booking_id = b.id AND NOT ms.is_cancelled JOIN machine m ON m.id = ms.machine_id
          WHERE b.status = 'scheduled' AND NOT EXISTS (SELECT 1 FROM job_card jc WHERE jc.booking_id = b.id)
          GROUP BY b.id, fi.village_id, f.village_id
        ) j
        JOIN farmer fa ON fa.id = j.farmer_id JOIN rental_service rs ON rs.id = j.rental_service_id JOIN village v ON v.id = j.village_id
        LEFT JOIN operator_schedule os ON os.booking_id = j.id AND NOT os.is_cancelled LEFT JOIN app_user u ON u.id = os.operator_id
        WHERE ${stopped}
        ORDER BY j.queue_priority DESC, j.queued_at, j.id`,
  );
}

/** Saves the event and blocks what stopped. The affected jobs must be freed first. */
async function saveEvent(tx: Tx, event: ReplanEvent, actor: Actor, key: string | null): Promise<number> {
  let machineBlock: number | null = null;
  let operatorBlock: number | null = null;
  let maintenance: number | null = null;
  // A job already done or running today stays on the calendar, so the block starts after it.
  let from = new Date(event.startsAt).toISOString();
  const untilMs = Date.parse(event.endsAt);
  if (event.cause !== "rain") {
    const table = event.cause === "breakdown" ? sql`machine_schedule s` : sql`operator_schedule s`;
    const owner = event.cause === "breakdown" ? sql`s.machine_id = ${event.machineId}` : sql`s.operator_id = ${event.operatorId}`;
    const left = await rows<{ kind: string; status: string | null; booking_id: number | null; ends_at: string }>(
      tx,
      sql`SELECT s.kind, b.status, s.booking_id, s.ends_at FROM ${table} LEFT JOIN booking b ON b.id = s.booking_id
          WHERE ${owner} AND NOT s.is_cancelled AND s.starts_at < ${event.endsAt}::timestamptz AND s.ends_at > ${event.startsAt}::timestamptz
          ORDER BY s.ends_at`,
    );
    for (const block of left) {
      if (block.status === "completed") {
        if (Date.parse(block.ends_at) > Date.parse(from)) from = new Date(block.ends_at).toISOString();
      } else if (block.booking_id !== null)
        throw new AppError(409, "JOB_IN_PROGRESS", `Job #${block.booking_id} is running then. Finish that job first.`);
      else throw new AppError(409, "ALREADY_BLOCKED", event.cause === "leave" ? "This operator already has leave then." : "This machine is already in the workshop then.");
    }
    if (Date.parse(from) >= untilMs) throw new AppError(409, "ALREADY_BLOCKED", "There is nothing left to block in that time.");
  }
  if (event.cause === "breakdown") {
    const [machine] = await rows<{ code: string; engine_hours: string }>(tx, sql`SELECT code, engine_hours FROM machine WHERE id = ${event.machineId}`);
    if (!machine) throw new AppError(404, "NOT_FOUND", "That machine does not exist.");
    // Already reported from the field: the same breakdown, and the mechanic knows.
    const [known] = await rows<{ id: number }>(
      tx,
      sql`SELECT id FROM maintenance_event WHERE machine_id = ${event.machineId} AND kind = 'breakdown' AND resolved_at IS NULL AND job_card_id IS NOT NULL ORDER BY id DESC LIMIT 1`,
    );
    if (known) maintenance = known.id;
    else {
      const [saved] = await rows<{ id: number }>(
        tx,
        sql`INSERT INTO maintenance_event (machine_id, kind, reported_by, engine_hours, description)
            VALUES (${event.machineId}, 'breakdown', ${actor.id}, ${machine.engine_hours}, ${event.note}) RETURNING id`,
      );
      maintenance = saved!.id;
    }
    const [block] = await rows<{ id: number }>(
      tx,
      sql`INSERT INTO machine_schedule (machine_id, kind, starts_at, ends_at, note)
          VALUES (${event.machineId}, 'breakdown', ${from}, ${event.endsAt}, ${event.note}) RETURNING id`,
    );
    machineBlock = block!.id;
    if (Date.parse(from) <= Date.now()) {
      await tx.execute(sql`UPDATE machine SET status = 'under_repair' WHERE id = ${event.machineId}`);
    }
    if (!known) await tellMechanic(tx, { eventId: maintenance, machineId: event.machineId, code: machine.code, engineHours: machine.engine_hours, note: event.note, at: event.startsAt });
  }
  if (event.cause === "leave") {
    const [operator] = await rows(tx, sql`SELECT 1 FROM app_user WHERE id = ${event.operatorId} AND role = 'operator' AND is_active`);
    if (!operator) throw new AppError(404, "NOT_FOUND", "That operator does not exist.");
    const [block] = await rows<{ id: number }>(
      tx,
      sql`INSERT INTO operator_schedule (operator_id, kind, starts_at, ends_at, note)
          VALUES (${event.operatorId}, 'leave', ${from}, ${event.endsAt}, ${event.note ?? null}) RETURNING id`,
    );
    operatorBlock = block!.id;
  }
  const [saved] = await rows<{ id: number }>(
    tx,
    sql`INSERT INTO replan (cause, machine_id, operator_id, starts_at, ends_at, note, created_by, client_key, machine_block_id, operator_block_id, maintenance_event_id)
        VALUES (${event.cause}, ${event.cause === "breakdown" ? event.machineId : null}, ${event.cause === "leave" ? event.operatorId : null},
                ${event.startsAt}, ${event.endsAt}, ${event.note ?? null}, ${actor.id}, ${key}::uuid, ${machineBlock}, ${operatorBlock}, ${maintenance})
        RETURNING id`,
  );
  if (event.cause === "rain")
    await tx.execute(sql`INSERT INTO replan_village (replan_id, village_id)
      SELECT ${saved!.id}, v FROM unnest(${sql.param([...new Set(event.villageIds)])}::int[]) AS v`);
  return saved!.id;
}

/** The place is the given village, the village of the machine's last job that day, or the depot. */
export async function tellMechanic(
  tx: Tx,
  alert: { eventId: number; machineId: number; code: string; engineHours: string; note: string; at: string; village?: string | null },
) {
  let villageName = alert.village?.trim() ? alert.village : null;
  if (!villageName) {
    const [place] = await rows<{ name_hi: string | null; name: string }>(
      tx,
      sql`SELECT v.name, v.name_hi FROM machine_schedule ms JOIN booking b ON b.id = ms.booking_id JOIN field f ON f.id = b.field_id JOIN village v ON v.id = f.village_id
          WHERE ms.machine_id = ${alert.machineId} AND NOT ms.is_cancelled
            AND ms.starts_at <= ${alert.at}::timestamptz AND ms.ends_at > ${alert.at}::timestamptz - interval '12 hours'
          ORDER BY ms.starts_at DESC LIMIT 1`,
    );
    villageName = place ? (place.name_hi ?? place.name) : "डिपो";
  }
  const [mechanic] = await rows<{ mechanic_phone: string }>(tx, sql`SELECT mechanic_phone FROM app_settings`);
  await queueMessageToPhone(tx, {
    phone: mechanic!.mechanic_phone,
    language: "hi",
    template: "breakdown_alert",
    key: `breakdown_alert:${alert.eventId}`,
    values: { machine_name: alert.code, village_name: villageName, description: alert.note, engine_hours: alert.engineHours },
  });
}

/** Starting times to try: the same time first, then every half hour after it, day by day. */
export function* startingTimes(old: Date, hours: number, until: number, workDay = WORK_DAY): Generator<Date> {
  const fits = (at: Date) => at.getTime() > Date.now() && indiaHour(at) >= workDay.start && indiaHour(at) + hours <= workDay.end;
  if (fits(old)) yield old;
  for (let day = fromIndia(indiaDay(old), 0).getTime(); day <= until; day += DAY) {
    for (let hour = workDay.start; hour + hours <= workDay.end; hour += 0.5) {
      const at = fromIndia(indiaDay(day), hour);
      if (at > old && at.getTime() <= until && fits(at)) yield at;
    }
  }
}

class Undo extends Error {
  constructor(public jobs: ReplanJob[]) {
    super("Preview finished");
  }
}

/** Works out new times for every affected job. It changes nothing: everything is undone before it returns. */
export async function previewReplan(event: ReplanEvent, actor: Actor): Promise<ReplanJob[]> {
  try {
    await withTransaction(async (tx) => {
      await lockSchedule(tx);
      const affected = await findAffected(tx, event);
      for (const job of affected) await freeSlot(tx, job.id);
      await saveEvent(tx, event, actor, null);
      throw new Undo(await findNewTimes(tx, event, affected));
    });
  } catch (error) {
    if (error instanceof Undo) return error.jobs;
    throw error;
  }
  throw new Error("The preview was not undone");
}

/** Reads what is free and which villages are too wet, once, to search for several jobs. */
export async function loadSearch(tx: Db, from: Date, until: Date) {
  const calendar = await loadCalendar(tx, from, until);
  const wet = await rows<{ village_id: number; starts_at: string; ends_at: string }>(
    tx,
    sql`SELECT rv.village_id, r.starts_at, coalesce(r.ended_at, r.ends_at) AS ends_at FROM replan r JOIN replan_village rv ON rv.replan_id = r.id
        WHERE r.cause = 'rain' AND coalesce(r.ended_at, r.ends_at) > greatest(r.starts_at, now())`,
  );
  return { calendar, wet, until, needs: new Map<number, ServiceNeeds>() };
}

/** Every time from `from` on when the village is dry and the machines and an operator are free, the first one first. It saves nothing. */
export function* freeTimes(
  search: Pick<Awaited<ReturnType<typeof loadSearch>>, "calendar" | "wet" | "until">,
  service: ServiceNeeds,
  place: Place,
  job: { village_id: number; hours: number; machine_ids: number[]; operator_id: number | null },
  from: Date,
  mayLeave: (departure: number) => boolean,
  workDay = WORK_DAY,
): Generator<{ start: Date; pick: NonNullable<SlotCheck["pick"]> }> {
  const closed = search.wet.filter((w) => w.village_id === job.village_id).map((w) => [Date.parse(w.starts_at), Date.parse(w.ends_at)] as const);
  for (const start of startingTimes(from, job.hours, search.until.getTime(), workDay)) {
    const end = start.getTime() + job.hours * 3_600_000;
    if (closed.some(([wetFrom, wetTo]) => start.getTime() < wetTo && end > wetFrom)) continue;
    const { pick } = checkSlot(search.calendar, service, place, start, job.hours, {}, { machineIds: job.machine_ids, operatorId: job.operator_id });
    if (pick && mayLeave(pick.departure)) yield { start, pick };
  }
}

/** Books the first free time from `from` on, or returns null. Keeps the same machines and operator if it can. */
export async function bookFirstFree(
  tx: Tx,
  search: Awaited<ReturnType<typeof loadSearch>>,
  job: { id: number; service_id: number; service_code: string; village_id: number; crop: string | null; hours: number; machine_ids: number[]; operator_id: number | null },
  from: Date,
  /** Refuses a time by when the machine and operator would have to set off. */
  mayLeave: (departure: number) => boolean = () => true,
): Promise<(NonNullable<ReplanJob["new"]> & { travelMinutes: number }) | null> {
  const { calendar, needs } = search;
  const service = needs.get(job.service_id) ?? (await loadServiceNeeds(tx, job.service_id));
  needs.set(job.service_id, service);
  const place = await villagePlace(tx, job.village_id);
  // Times the farmer already said no to, and those around them, are not offered again.
  const refused = (
    await rows<{ at: string }>(tx, sql`SELECT new_starts_at AS at FROM replan_item WHERE booking_id = ${job.id} AND answer = 'another_time' AND new_starts_at IS NOT NULL`)
  ).map((row) => Date.parse(row.at));
  for (const { start, pick } of freeTimes(search, service, place, job, from, mayLeave)) {
    if (refused.some((at) => Math.abs(at - start.getTime()) < 3 * 3_600_000)) continue;
    const machineIds = pick.machines.map((m) => m.machineId);
    const slot = { startsAt: start.toISOString(), hours: job.hours, machineIds, ...(pick.operatorId === null ? {} : { operatorId: pick.operatorId }) };
    // Really book it, so the database's own rules agree. A step of its own, so a refusal undoes only this try.
    const booked = await tx
      .transaction((step) => placeInSlot(step, { bookingId: job.id, serviceId: job.service_id, serviceCode: job.service_code, villageId: job.village_id, crop: job.crop }, slot, pick))
      .catch((error: unknown) => {
        if (toAppError(error)) return null;
        throw error;
      });
    if (!booked) continue;
    addToCalendar(calendar, place, start, job.hours, pick);
    return {
      startsAt: start.toISOString(), machineIds, machines: pick.machines.map((m) => m.code), operatorId: pick.operatorId,
      operator: calendar.operators.find((o) => o.id === pick.operatorId)?.name ?? null,
      travelMinutes: Math.max(0, ...pick.machines.map((m) => m.travelMinutes)),
    };
  }
  return null;
}

async function findNewTimes(tx: Tx, event: ReplanEvent, affected: Affected[]): Promise<ReplanJob[]> {
  if (affected.length === 0) return [];
  const starts = affected.map((job) => Date.parse(job.starts_at));
  const until = Math.max(Date.parse(event.endsAt), ...starts) + SEARCH_DAYS * DAY;
  const search = await loadSearch(tx, new Date(Math.min(...starts)), new Date(until));
  const jobs: ReplanJob[] = [];
  for (const job of affected) {
    jobs.push({
      bookingId: job.id, farmerName: job.farmer_name, farmerPhone: job.farmer_phone, villageName: job.village_name, villageNameHi: job.village_name_hi, serviceName: job.service_name, serviceNameHi: job.service_name_hi, hours: job.hours,
      old: { startsAt: new Date(job.starts_at).toISOString(), machines: job.machine_codes, operator: job.operator_name },
      new: await bookFirstFree(tx, search, job, new Date(job.starts_at)),
    });
  }
  return jobs;
}

const CAUSE = {
  rain: { hi: "बारिश", en: "rain" },
  breakdown: { hi: "मशीन खराब होने", en: "a machine breakdown" },
  leave: { hi: "ऑपरेटर की छुट्टी", en: "operator leave" },
} as const;

/**
 * Saves the re-plan staff approved. A job that appeared or moved since the preview stops everything, so staff look
 * again. A job that is no longer affected is left alone. A new time that was taken meanwhile sends that job to the queue.
 */
export async function applyReplan(tx: Tx, input: ReplanApply, actor: Actor): Promise<ReplanResult> {
  await lockSchedule(tx);
  const [done] = await rows<{ id: number }>(tx, sql`SELECT id FROM replan WHERE client_key = ${input.key}::uuid`);
  if (done) return { id: done.id, items: await savedItems(tx, done.id) };

  const affected = await findAffected(tx, input.event);
  const asked = new Map(input.items.map((item) => [item.bookingId, item]));
  if (affected.some((job) => Date.parse(asked.get(job.id)?.oldStartsAt ?? "") !== Date.parse(job.starts_at)))
    throw new AppError(409, "PREVIEW_OLD", "Bookings have changed since this preview. Preview again.");

  for (const job of affected) {
    if (asked.get(job.id)!.action === "keep") continue;
    await lockOpenBooking(tx, job.id);
    await freeSlot(tx, job.id);
  }
  const replanId = await saveEvent(tx, input.event, actor, input.key);
  const items: ReplanResult["items"] = [];
  const save = async (bookingId: number, oldStart: string, newStart: string | null, result: "moved" | "queued" | "failed", reason: ReplanReason | null) => {
    await tx.execute(sql`INSERT INTO replan_item (replan_id, booking_id, old_starts_at, new_starts_at, result, reason, answer)
      VALUES (${replanId}, ${bookingId}, ${oldStart}, ${newStart}, ${result}, ${reason}, ${newStart !== null && Date.parse(newStart) !== Date.parse(oldStart) ? "waiting" : null}::replan_answer)`);
    items.push({ bookingId, result, reason });
  };

  for (const job of affected) {
    const item = asked.get(job.id)!;
    if (item.action === "keep") {
      items.push({ bookingId: job.id, result: "kept", reason: null });
      continue;
    }
    let moved = false;
    if (item.action === "move") {
      const slot = { startsAt: item.startsAt, hours: job.hours, machineIds: item.machineIds, ...(item.operatorId === null ? {} : { operatorId: item.operatorId }) };
      // A step of its own, so one refused job does not undo the others.
      moved = await tx
        .transaction((step) => placeInSlot(step, { bookingId: job.id, serviceId: job.service_id, serviceCode: job.service_code, villageId: job.village_id, crop: job.crop }, slot))
        .then(() => true, (error: unknown) => {
          if (toAppError(error)) return false;
          throw error;
        });
    }
    // Only the status changes: queued_at stays, so the farmer keeps their place.
    if (!moved) await tx.execute(sql`UPDATE booking SET status = 'queued' WHERE id = ${job.id}`);
    const newStart = moved && item.action === "move" ? item.startsAt : null;
    await save(job.id, job.starts_at, newStart, moved ? "moved" : "queued", moved ? null : item.action === "move" ? "SLOT_TAKEN" : "STAFF_CHOICE");
    if (newStart !== null && Date.parse(newStart) === Date.parse(job.starts_at)) {
      // Same time on another machine. The farmer hears only if another operator is coming.
      if (item.action === "move" && item.operatorId !== job.operator_id) await tellScheduled(tx, job.id);
      continue;
    }
    await queueMessage(tx, {
      farmerId: job.farmer_id,
      template: moved ? "new_time" : "back_in_queue",
      key: `replan:${replanId}:${job.id}`,
      values: (language) => {
        const when = (at: string) => `${dateText(new Date(at), language)}, ${timeText(new Date(at), language)}`;
        return {
          cause: CAUSE[input.event.cause][language],
          service_name: (language === "hi" && job.service_name_hi) || job.service_name,
          old_time: when(job.starts_at),
          ...(newStart ? { new_time: when(newStart) } : {}),
        };
      },
      details: await bookingDetails(tx, job.id),
    });
  }
  const stillAffected = new Set(affected.map((job) => job.id));
  for (const item of input.items.filter((i) => !stillAffected.has(i.bookingId))) await save(item.bookingId, item.oldStartsAt, null, "failed", "CHANGED");
  await audit(tx, actor, "schedule.replanned", "replan", replanId, { event: input.event, items });
  return { id: replanId, items };
}

const savedItems = (db: Db, replanId: number) =>
  rows<ReplanResult["items"][number] & Record<string, unknown>>(
    db,
    sql`SELECT booking_id AS "bookingId", result, reason FROM replan_item WHERE replan_id = ${replanId} ORDER BY id`,
  );

/** The field dried, the machine is repaired or the operator is back: opens the rest of the time again. */
export async function endReplan(tx: Tx, replanId: number, actor: Actor) {
  await lockSchedule(tx);
  const [replan] = await rows<{ over: boolean; machine_block_id: number | null; operator_block_id: number | null; maintenance_event_id: number | null }>(
    tx,
    sql`SELECT ended_at IS NOT NULL OR ends_at <= now() AS over, machine_block_id, operator_block_id, maintenance_event_id
        FROM replan WHERE id = ${replanId} FOR UPDATE`,
  );
  if (!replan) throw new AppError(404, "NOT_FOUND", "That re-plan does not exist.");
  if (replan.over) throw new AppError(409, "ALREADY_ENDED", "This has already ended.");
  await tx.execute(sql`UPDATE replan SET ended_at = greatest(now(), starts_at) WHERE id = ${replanId}`);
  const cut = sql`SET is_cancelled = (starts_at >= now()), ends_at = CASE WHEN starts_at < now() THEN now() ELSE ends_at END`;
  if (replan.machine_block_id) await tx.execute(sql`UPDATE machine_schedule ${cut} WHERE id = ${replan.machine_block_id}`);
  if (replan.operator_block_id) await tx.execute(sql`UPDATE operator_schedule ${cut} WHERE id = ${replan.operator_block_id}`);
  if (replan.maintenance_event_id) {
    const [event] = await rows<{ job_card_id: number | null; machine_id: number }>(
      tx,
      sql`SELECT job_card_id, machine_id FROM maintenance_event WHERE id = ${replan.maintenance_event_id}`,
    );
    if (event && event.job_card_id === null) {
      await tx.execute(sql`UPDATE maintenance_event SET resolved_at = coalesce(resolved_at, now()) WHERE id = ${replan.maintenance_event_id}`);
      await tx.execute(
        sql`UPDATE machine SET status = 'available'
            WHERE id = ${event.machine_id} AND status = 'under_repair'
              AND NOT EXISTS (SELECT 1 FROM maintenance_event WHERE machine_id = ${event.machine_id} AND kind <> 'scheduled_service' AND resolved_at IS NULL)`,
      );
    }
  }
  await audit(tx, actor, "replan.ended", "replan", replanId, {});
}

/** Where a booking's work starts now, to tell a current new time from one that was changed again later. */
const CURRENT = sql`(SELECT min(ms.starts_at + make_interval(mins => ms.travel_minutes::int)) FROM machine_schedule ms WHERE ms.booking_id = b.id AND NOT ms.is_cancelled)`;

/** The latest re-plans with each farmer's answer, so staff know whom to phone. */
export function recentReplans(db: Db) {
  return rows<{
    id: number; cause: "rain" | "breakdown" | "leave"; what: string; startsAt: string; endsAt: string; isOpen: boolean;
    items: { bookingId: number; farmerId: number; farmerName: string; farmerPhone: string; result: "moved" | "queued" | "failed"; reason: ReplanReason | null; newStartsAt: string | null; answer: NewTime["answer"] | null }[];
  }>(
    db,
    sql`SELECT r.id, r.cause, coalesce(m.code, u.full_name, (SELECT string_agg(v.name, ', ' ORDER BY v.name) FROM replan_village rv JOIN village v ON v.id = rv.village_id WHERE rv.replan_id = r.id)) AS what,
               to_json(r.starts_at) #>> '{}' AS "startsAt", to_json(coalesce(r.ended_at, r.ends_at)) #>> '{}' AS "endsAt",
               r.ended_at IS NULL AND r.ends_at > now() AS "isOpen",
               coalesce((SELECT json_agg(json_build_object('bookingId', i.booking_id, 'farmerId', f.id, 'farmerName', f.full_name, 'farmerPhone', f.phone, 'result', i.result,
                                          'newStartsAt', i.new_starts_at, 'answer', i.answer,
                                          'reason', CASE WHEN i.answer = 'waiting' AND ${CURRENT} IS DISTINCT FROM i.new_starts_at THEN 'REPLACED' ELSE i.reason END) ORDER BY i.id)
                         FROM replan_item i JOIN booking b ON b.id = i.booking_id JOIN farmer f ON f.id = b.farmer_id WHERE i.replan_id = r.id), '[]') AS items
        FROM replan r LEFT JOIN machine m ON m.id = r.machine_id LEFT JOIN app_user u ON u.id = r.operator_id
        ORDER BY (r.ended_at IS NULL AND r.ends_at > now()) DESC, r.id DESC LIMIT 20`,
  );
}

/** New times for one farmer's page: only jobs still to come, and only the latest time of each. */
export function newTimesFor(db: Db, farmerId: number) {
  return rows<NewTime & Record<string, unknown>>(
    db,
    sql`SELECT DISTINCT ON (i.booking_id) i.id, rs.name AS "serviceName", rs.name_hi AS "serviceNameHi", fi.label AS field, r.cause,
               to_json(i.old_starts_at) #>> '{}' AS "oldStartsAt", to_json(i.new_starts_at) #>> '{}' AS "newStartsAt", i.answer
        FROM replan_item i JOIN replan r ON r.id = i.replan_id JOIN booking b ON b.id = i.booking_id
        JOIN rental_service rs ON rs.id = b.rental_service_id LEFT JOIN field fi ON fi.id = b.field_id
        WHERE b.farmer_id = ${farmerId} AND i.answer IS NOT NULL
          AND ((b.status = 'scheduled' AND ${CURRENT} = i.new_starts_at) OR (b.status = 'queued' AND i.answer = 'another_time'))
        ORDER BY i.booking_id, i.id DESC`,
  );
}

/** Saves the farmer's answer. Only the first one counts; asking again returns it. */
export async function answerNewTime(tx: Tx, itemId: number, answer: Answer, farmerId: number): Promise<{ answer: Answer }> {
  await lockSchedule(tx);
  const [item] = await rows<{ booking_id: number; answer: NewTime["answer"] | null; is_current: boolean }>(
    tx,
    sql`SELECT i.booking_id, i.answer, coalesce(${CURRENT} = i.new_starts_at, false) AS is_current
        FROM replan_item i JOIN booking b ON b.id = i.booking_id WHERE i.id = ${itemId} AND b.farmer_id = ${farmerId} FOR UPDATE OF i`,
  );
  if (!item || item.answer === null) throw new AppError(404, "NOT_FOUND", "Not found.");
  if (item.answer !== "waiting") return { answer: item.answer };
  if (!item.is_current) throw new AppError(409, "TIME_CHANGED", "This time has changed again. Open the page once more.");
  await lockOpenBooking(tx, item.booking_id);
  await tx.execute(sql`UPDATE replan_item SET answer = ${answer}, answered_at = now() WHERE id = ${itemId}`);
  if (answer === "another_time") {
    await freeSlot(tx, item.booking_id);
    await tx.execute(sql`UPDATE booking SET status = 'queued' WHERE id = ${item.booking_id}`);
  }
  await tx.execute(sql`INSERT INTO audit_log (action, entity, entity_id, details)
    VALUES ('booking.farmer_answered', 'booking', ${item.booking_id}, ${JSON.stringify({ answer, itemId })}::jsonb)`);
  return { answer };
}
