import "server-only";
import { rows, sql, type Db, type Tx } from "../db";
import { AppError } from "../errors";
import { bookingDetails } from "../messages/details";
import { queueMessage } from "../messages";
import { rainTotal, SOWING_RAIN_MM } from "../rain";
import { dateText, indiaDay, indiaHour, timeText } from "@/shared/dates";
import type { BookingCreate, BookingUpdate, Slot } from "@/shared/schemas/bookings";
import { createStrawReaperRequest } from "../requests/straw-reaper";
import { checkSlot, loadCalendar, loadServiceNeeds, lockSchedule, recomputeNextTravel, shrinkOverlappingBuffers, villagePlace, type SlotCheck } from "./calendar";

// Every function here takes `tx`: call it inside withTransaction, so a half-saved booking can never exist.

export interface Actor {
  id: number;
}
export const WORK_DAY = { start: 6, end: 20 }; // ASSUMPTION: 6 am to 8 pm

/** `actor.id` is null when a farmer did it from their own link. */
export async function audit(tx: Tx, actor: { id: number | null }, action: string, entity: string, id: number | null, details: object) {
  await tx.execute(sql`INSERT INTO audit_log (actor_id, action, entity, entity_id, details)
    VALUES (${actor.id}, ${action}, ${entity}, ${id}, ${JSON.stringify(details)}::jsonb)`);
}

export interface Placed {
  machines: { machineId: number; code: string; travelMinutes: number }[];
  operatorId: number | null;
  startsAt: string;
  endsAt: string;
}

/**
 * Books every machine the job needs, and an operator, or refuses. Call lockSchedule(tx) before this. The job's old
 * slot must already be freed. It does not change the booking's status or tell the farmer.
 */
export async function placeInSlot(
  tx: Tx,
  job: { bookingId: number; serviceId: number; serviceCode: string; villageId: number; crop: string | null },
  slot: Slot,
  /** What a search under the same lock already found free, so the calendar is not read again for every job. */
  found?: SlotCheck["pick"],
): Promise<Placed> {
  const start = new Date(slot.startsAt);
  const end = new Date(start.getTime() + slot.hours * 3_600_000);
  if (start.getTime() < Date.now()) throw new AppError(400, "PAST_TIME", "Choose a time that has not passed.", { startsAt: "fieldErrors.laterTime" });
  if (indiaHour(start) < WORK_DAY.start || indiaHour(start) + slot.hours > WORK_DAY.end)
    throw new AppError(400, "OUTSIDE_WORK_DAY", "Work must start after 6 am and finish by 8 pm.", { startsAt: "fieldErrors.workHours" });
  const [wet] = await rows(
    tx,
    sql`SELECT 1 FROM replan r JOIN replan_village rv ON rv.replan_id = r.id
        WHERE r.cause = 'rain' AND rv.village_id = ${job.villageId} AND coalesce(r.ended_at, r.ends_at) > r.starts_at
          AND r.starts_at < ${end.toISOString()}::timestamptz AND coalesce(r.ended_at, r.ends_at) > ${start.toISOString()}::timestamptz`,
  );
  if (wet) throw new AppError(409, "TOO_WET", "The soil in this village is marked wet at that time. Choose a later time, or open it again on the Re-plan screen.");
  if (job.serviceCode === "seed_drill" && job.crop === "soybean") {
    const mm = await rainTotal(tx, job.villageId, indiaDay(start));
    if (mm < SOWING_RAIN_MM)
      throw new AppError(409, "WAITING_FOR_RAIN", `Soybean waits for ${SOWING_RAIN_MM} mm of rain. This village has ${mm} mm so far. Keep the booking in the queue.`);
  }
  const { pick, problems, reasons } = found
    ? { pick: found, problems: [], reasons: [] }
    : checkSlot(
        await loadCalendar(tx, start, end),
        await loadServiceNeeds(tx, job.serviceId),
        await villagePlace(tx, job.villageId),
        start,
        slot.hours,
        slot,
      );
  if (!pick) throw new AppError(409, "SLOT_NOT_FREE", `${problems.join(". ")}.`, { startsAt: problems.join(". ") }, reasons);
  await shrinkOverlappingBuffers(tx, { machineIds: pick.machines.map((m) => m.machineId), operatorId: pick.operatorId, endIso: end.toISOString() });
  for (const machine of pick.machines) {
    await tx.execute(sql`INSERT INTO machine_schedule (machine_id, kind, booking_id, starts_at, ends_at, travel_minutes)
      VALUES (${machine.machineId}, 'job', ${job.bookingId}, ${new Date(start.getTime() - machine.travelMinutes * 60_000).toISOString()},
              ${end.toISOString()}, ${machine.travelMinutes})`);
  }
  if (pick.operatorId !== null) {
    await tx.execute(sql`INSERT INTO operator_schedule (operator_id, kind, booking_id, starts_at, ends_at)
      VALUES (${pick.operatorId}, 'job', ${job.bookingId}, ${new Date(pick.departure).toISOString()}, ${end.toISOString()})`);
  }
  await recomputeNextTravel(tx, {
    machineIds: pick.machines.map((m) => m.machineId),
    operatorId: pick.operatorId,
    day: indiaDay(start),
    afterMs: end.getTime(),
  });
  return { machines: pick.machines, operatorId: pick.operatorId, startsAt: start.toISOString(), endsAt: end.toISOString() };
}

/** Tells the farmer the booking is saved and their place in the queue. */
async function tellQueued(tx: Tx, bookingId: number) {
  const [row] = await rows<{ farmer_id: number; name: string; name_hi: string | null; day: string; queue_position: number }>(
    tx,
    sql`SELECT q.farmer_id, rs.name, rs.name_hi, q.preferred_date::text AS day, q.queue_position
        FROM booking_queue q JOIN rental_service rs ON rs.id = q.rental_service_id WHERE q.booking_id = ${bookingId}`,
  );
  if (!row) return null;
  await queueMessage(tx, {
    farmerId: row.farmer_id,
    template: "booking_queued",
    key: `booking_queued:${bookingId}`,
    values: (language) => ({
      service_name: (language === "hi" && row.name_hi) || row.name,
      date: dateText(new Date(`${row.day}T12:00:00+05:30`), language),
      queue_position: String(row.queue_position),
    }),
    details: await bookingDetails(tx, bookingId),
  });
  return row.queue_position;
}

/** Tells the farmer when, where and who is coming. A new time or a new operator sends a new message. */
export async function tellScheduled(tx: Tx, bookingId: number) {
  const [row] = await rows<{
    farmer_id: number; name: string; name_hi: string | null; field: string | null; acres: string | null;
    starts_at: string; slot_id: number; operator_name: string | null; operator_phone: string | null;
  }>(
    tx,
    sql`SELECT b.farmer_id, rs.name, rs.name_hi, fi.label AS field, trim_scale(fi.area_acres)::text AS acres,
               (SELECT min(ms.starts_at + make_interval(mins => ms.travel_minutes::int)) FROM machine_schedule ms
                WHERE ms.booking_id = b.id AND NOT ms.is_cancelled) AS starts_at,
               os.id AS slot_id, u.full_name AS operator_name, u.phone AS operator_phone
        FROM booking b JOIN rental_service rs ON rs.id = b.rental_service_id
        LEFT JOIN field fi ON fi.id = b.field_id
        LEFT JOIN operator_schedule os ON os.booking_id = b.id AND NOT os.is_cancelled
        LEFT JOIN app_user u ON u.id = os.operator_id
        WHERE b.id = ${bookingId}`,
  );
  const start = new Date(row!.starts_at);
  await queueMessage(tx, {
    farmerId: row!.farmer_id,
    template: "booking_confirmed",
    // Moving back to the same time and operator still creates a new assignment.
    key: `booking_confirmed:${bookingId}:slot:${row!.slot_id}`,
    values: (language) => ({
      service_name: (language === "hi" && row!.name_hi) || row!.name,
      date: dateText(start, language),
      time: timeText(start, language),
      field_label: row!.field ?? "",
      acres: row!.acres ?? "",
      operator_name: row!.operator_name ?? "",
      operator_phone: row!.operator_phone ?? "",
    }),
    details: await bookingDetails(tx, bookingId, ["field", "operator"]),
  });
}

/** The price for this farmer on this day. A farmer group's agreed rate wins over the normal one. */
async function rateFor(tx: Db, serviceId: number, groupId: number | null, day: string): Promise<string> {
  const [rate] = await rows<{ rate: string }>(
    tx,
    sql`SELECT rate FROM rate_card WHERE rental_service_id = ${serviceId}
          AND (farmer_group_id IS NULL OR farmer_group_id = ${groupId})
          AND valid_from <= ${day}::date AND (valid_to IS NULL OR valid_to >= ${day}::date)
        ORDER BY farmer_group_id NULLS LAST LIMIT 1`,
  );
  if (!rate) throw new AppError(400, "NO_RATE", "No price is set for that service on that date.", { preferredDate: "fieldErrors.noPrice" });
  return rate.rate;
}

/** What a booking would cost per acre, hour or day, to tell the farmer before it is made. Null when no price is set. */
export async function priceFor(db: Db, input: { serviceId: number; farmerId?: number | undefined; day: string }): Promise<{ rate: string | null; minimum: string }> {
  const [farmer] = input.farmerId === undefined ? [] : await rows<{ group: number | null }>(db, sql`SELECT farmer_group_id AS "group" FROM farmer WHERE id = ${input.farmerId}`);
  // A small job is billed at least this much, so staff must say the same price as the bill.
  const [service] = await rows<{ minimum: string }>(db, sql`SELECT coalesce(minimum_charge, 0)::text AS minimum FROM rental_service WHERE id = ${input.serviceId}`);
  const minimum = service?.minimum ?? "0";
  try {
    return { rate: await rateFor(db, input.serviceId, farmer?.group ?? null, input.day), minimum };
  } catch (error) {
    if (error instanceof AppError && error.code === "NO_RATE") return { rate: null, minimum };
    throw error;
  }
}

/** ASSUMPTION: Kharif is June to October, Rabi November to April, and May is Zaid, the short summer season. */
function usualSeason(day: string) {
  const [year, month] = day.split("-").map(Number) as [number, number];
  if (month === 5) return { name: `Zaid ${year}`, from: `${year}-05-01`, to: `${year}-05-31` };
  if (month >= 6 && month <= 10) return { name: `Kharif ${year}`, from: `${year}-06-01`, to: `${year}-10-31` };
  const first = month >= 11 ? year : year - 1;
  return { name: `Rabi ${first}-${String(first + 1).slice(2)}`, from: `${first}-11-01`, to: `${first + 1}-04-30` };
}

async function seasonFor(tx: Tx, day: string): Promise<number> {
  const find = () => rows<{ id: number }>(tx, sql`SELECT id FROM season WHERE ${day}::date BETWEEN starts_on AND ends_on`);
  let [season] = await find();
  // The next seasons make themselves, so bookings do not stop when the last one ends. Two years ahead is a typing slip.
  if (!season && Date.parse(day) < Date.now() + 2 * 366 * 86_400_000) {
    const { name, from, to } = usualSeason(day);
    await tx.execute(sql`INSERT INTO season (name, starts_on, ends_on) VALUES (${name}, ${from}, ${to}) ON CONFLICT DO NOTHING`);
    [season] = await find();
  }
  if (!season) throw new AppError(400, "NO_SEASON", "That date is outside every season.", { preferredDate: "fieldErrors.season" });
  return season.id;
}

/** Marks the call or message as booked and returns when the farmer first asked, so waiting for a call back costs no place. */
async function takeRequest(tx: Tx, requestId: number, farmerId: number, actor: Actor): Promise<string> {
  const [request] = await rows<{ status: string; farmer_id: number | null; received_at: string }>(
    tx,
    sql`SELECT status, farmer_id, received_at FROM booking_request WHERE id = ${requestId} FOR UPDATE`,
  );
  if (!request) throw new AppError(404, "NOT_FOUND", "That request does not exist.");
  if (request.status === "booked" || request.status === "declined")
    throw new AppError(409, "REQUEST_HANDLED", "That request has already been handled.");
  if (request.farmer_id !== null && request.farmer_id !== farmerId)
    throw new AppError(409, "REQUEST_OF_OTHER_FARMER", "That request came from another farmer.");
  await tx.execute(sql`UPDATE booking_request
    SET status = 'booked', farmer_id = ${farmerId}, handled_by = ${actor.id}, handled_at = now() WHERE id = ${requestId}`);
  return request.received_at;
}

export interface BookingResult {
  id: number;
  status: "queued" | "scheduled";
  rate: string;
  queuePosition: number | null;
  placed: Placed | null;
}

/**
 * Adds a booking to the queue or, when a slot is given, books it. The farmer's message is saved with it.
 * `group` is the request a whole group shares: already taken, and every family keeps its time.
 * With `nth` it is the second, third... machine for one farmer, so the same booking may be there already.
 */
export async function createBooking(tx: Tx, input: BookingCreate, actor: Actor, group?: { requestId: number | null; receivedAt: string; nth?: number }): Promise<BookingResult> {
  await lockSchedule(tx);
  const [farmer] = await rows<{ village_id: number; farmer_group_id: number | null }>(
    tx,
    sql`SELECT village_id, farmer_group_id FROM farmer WHERE id = ${input.farmerId}`,
  );
  if (!farmer) throw new AppError(404, "NOT_FOUND", "That farmer does not exist.", { farmerId: "fieldErrors.choose" });
  const [service] = await rows<{ code: string; billing_unit: string; is_take_home: boolean }>(
    tx,
    sql`SELECT code, billing_unit, is_take_home FROM rental_service WHERE id = ${input.serviceId}`,
  );
  if (!service) throw new AppError(404, "NOT_FOUND", "That service does not exist.", { serviceId: "fieldErrors.choose" });
  if (input.preferredDate < indiaDay(new Date()))
    throw new AppError(400, "PAST_DATE", "Choose today or a later day.", { preferredDate: "fieldErrors.today" });

  let villageId = farmer.village_id;
  let quantity = input.estimatedQuantity;
  const missing: Record<string, string> = {};
  if (service.is_take_home) {
    if (!input.toolKind) missing.toolKind = "fieldErrors.tool";
    if (input.slot) throw new AppError(400, "TOOLS_ARE_LENT", "Tools are handed out from the Tools screen, not scheduled.");
    if (quantity !== undefined && (!Number.isInteger(quantity) || quantity < 1 || quantity > 30))
      missing.estimatedQuantity = "fieldErrors.days30";
  } else {
    if (!input.fieldId) missing.fieldId = "fieldErrors.field";
    if (!input.crop) missing.crop = "fieldErrors.crop";
    if (input.fieldId) {
      const [field] = await rows<{ village_id: number; acres: number }>(
        tx,
        sql`SELECT village_id, area_acres::float8 AS acres FROM field WHERE id = ${input.fieldId} AND farmer_id = ${input.farmerId}`,
      );
      if (!field) throw new AppError(400, "WRONG_FIELD", "That field does not belong to this farmer.", { fieldId: "fieldErrors.field" });
      // The drive is to the field, which can be in another village than the farmer's home.
      villageId = field.village_id;
      if (service.billing_unit === "acre") quantity ??= field.acres;
    }
  }
  if (quantity === undefined) missing.estimatedQuantity = "fieldErrors.quantity";
  if (Object.keys(missing).length > 0) throw new AppError(400, "CHECK_FORM", "Check the form and try again.", missing);

  // A second tap on the button, or two staff answering the same farmer. A farmer who asked for two machines gets two.
  const fieldId = service.is_take_home ? null : input.fieldId!;
  const toolKind = service.is_take_home ? input.toolKind! : null;
  const [wanted] = await rows<{ machines: number | null }>(
    tx,
    sql`SELECT (details ->> 'machines')::int AS machines FROM audit_log
        WHERE entity = 'booking_request' AND entity_id = ${input.requestId ?? null}::bigint AND action = 'request.from_link' LIMIT 1`,
  );
  const same = await rows<{ id: number }>(
    tx,
    sql`SELECT id FROM booking WHERE farmer_id = ${input.farmerId} AND rental_service_id = ${input.serviceId}
          AND preferred_date = ${input.preferredDate}::date AND status IN ('queued', 'scheduled')
          AND field_id IS NOT DISTINCT FROM ${fieldId}::bigint AND tool_kind IS NOT DISTINCT FROM ${toolKind}::tool_kind`,
  );
  if (same.length >= Math.max(wanted?.machines ?? 1, group?.nth ?? 1)) throw new AppError(409, "SAME_BOOKING", `This is already saved as booking #${same[0]!.id}.`);

  const rate = await rateFor(tx, input.serviceId, farmer.farmer_group_id, input.preferredDate);
  const seasonId = await seasonFor(tx, input.preferredDate);
  const askedAt = input.requestId ? await takeRequest(tx, input.requestId, input.farmerId, actor) : (group?.receivedAt ?? null);
  const [created] = await rows<{ id: number }>(
    tx,
    sql`INSERT INTO booking (booking_request_id, farmer_id, field_id, rental_service_id, season_id, crop, tool_kind,
                             preferred_date, queued_at, quoted_rate, estimated_quantity, created_by, booked_by_name, booked_by_phone)
        VALUES (${input.requestId ?? group?.requestId ?? null}, ${input.farmerId}, ${fieldId}, ${input.serviceId}, ${seasonId},
                ${service.is_take_home ? null : input.crop!}::crop, ${toolKind}::tool_kind, ${input.preferredDate}::date,
                coalesce(${askedAt}::timestamptz, now()), ${rate}, ${quantity}, ${actor.id},
                ${input.bookedByName || null}, ${(input.bookedByName && input.bookedByPhone) || null})
        RETURNING id`,
  );
  const id = created!.id;
  if (!input.slot) return { id, status: "queued", rate, queuePosition: await tellQueued(tx, id), placed: null };

  const job = { bookingId: id, serviceId: input.serviceId, serviceCode: service.code, villageId, crop: input.crop ?? null };
  const placed = await placeInSlot(tx, job, input.slot);
  await tx.execute(sql`UPDATE booking SET status = 'scheduled' WHERE id = ${id}`);
  await tellScheduled(tx, id);
  return { id, status: "scheduled", rate, queuePosition: null, placed };
}

/** Locks a booking that has not started. Refuses a finished, started or cancelled one. */
export async function lockOpenBooking(tx: Tx, bookingId: number) {
  const [b] = await rows<{
    id: number; status: string; service_id: number; service_code: string; village_id: number; crop: string | null; take_home: boolean; started: boolean;
  }>(
    tx,
    sql`SELECT b.id, b.status, b.rental_service_id AS service_id, rs.code AS service_code, rs.is_take_home AS take_home, b.crop,
               coalesce(fi.village_id, fa.village_id) AS village_id,
               EXISTS (SELECT 1 FROM job_card jc WHERE jc.booking_id = b.id) AS started
        FROM booking b JOIN farmer fa ON fa.id = b.farmer_id JOIN rental_service rs ON rs.id = b.rental_service_id
        LEFT JOIN field fi ON fi.id = b.field_id WHERE b.id = ${bookingId} FOR UPDATE OF b`,
  );
  if (!b) throw new AppError(404, "NOT_FOUND", "That booking does not exist.");
  if (b.status === "cancelled") throw new AppError(409, "ALREADY_CANCELLED", "That booking is cancelled.");
  if (b.started || (b.status !== "queued" && b.status !== "scheduled"))
    throw new AppError(409, "JOB_STARTED", "The job has started, so it can no longer be changed.");
  return b;
}

/** Frees the machines and operator of a booking. The old rows stay as history. */
export async function freeSlot(tx: Tx, bookingId: number) {
  const prevMachines = await rows<{ machine_id: number; starts_at: string }>(
    tx,
    sql`SELECT machine_id, to_json(starts_at) #>> '{}' AS starts_at FROM machine_schedule WHERE booking_id = ${bookingId} AND NOT is_cancelled`,
  );
  const [prevOperator] = await rows<{ operator_id: number }>(
    tx,
    sql`SELECT operator_id FROM operator_schedule WHERE booking_id = ${bookingId} AND NOT is_cancelled LIMIT 1`,
  );
  await tx.execute(sql`UPDATE machine_schedule SET is_cancelled = true WHERE booking_id = ${bookingId} AND NOT is_cancelled`);
  await tx.execute(sql`UPDATE operator_schedule SET is_cancelled = true WHERE booking_id = ${bookingId} AND NOT is_cancelled`);
  if (prevMachines.length > 0) {
    const day = indiaDay(new Date(prevMachines[0]!.starts_at));
    await recomputeNextTravel(tx, {
      machineIds: prevMachines.map((m) => m.machine_id),
      operatorId: prevOperator?.operator_id ?? null,
      day,
    });
  }
}

/** Gives a waiting booking a slot, or moves a booked one. If the new slot is refused, the old one stays. */
export async function rescheduleBooking(tx: Tx, bookingId: number, slot: Slot, actor: Actor, reason?: string): Promise<Placed> {
  await lockSchedule(tx);
  const booking = await lockOpenBooking(tx, bookingId);
  if (booking.take_home) throw new AppError(400, "TOOLS_ARE_LENT", "Tools are handed out from the Tools screen, not scheduled.");
  await freeSlot(tx, bookingId);
  const placed = await placeInSlot(
    tx,
    { bookingId, serviceId: booking.service_id, serviceCode: booking.service_code, villageId: booking.village_id, crop: booking.crop },
    slot,
  );
  await tx.execute(sql`UPDATE booking SET status = 'scheduled' WHERE id = ${bookingId}`);
  await audit(tx, actor, "booking.moved", "booking", bookingId, { reason: reason ?? null, from: booking.status, slot });
  await tellScheduled(tx, bookingId);
  return placed;
}

/** Cancels with a reason. The database frees its slot. Staff phone the farmer, so no message is sent. */
export async function cancelBooking(tx: Tx, bookingId: number, reason: string, actor: Actor) {
  await lockSchedule(tx);
  const booking = await lockOpenBooking(tx, bookingId);
  // The next job of that day may have a longer drive now.
  await freeSlot(tx, bookingId);
  await tx.execute(sql`UPDATE booking SET status = 'cancelled', cancel_reason = ${reason} WHERE id = ${bookingId}`);
  await audit(tx, actor, "booking.cancelled", "booking", bookingId, { reason, from: booking.status });
  // The rest of a harvest that a breakdown split: the part already done still gets its straw reaper.
  await createStrawReaperRequest(tx, bookingId, actor);
}

/** Corrects the day, crop or size before the job starts. The agreed price and the queue place stay. */
export async function updateBooking(tx: Tx, bookingId: number, input: BookingUpdate, actor: { id: number | null }) {
  await lockSchedule(tx);
  const booking = await lockOpenBooking(tx, bookingId);
  if (booking.status === "scheduled" && (input.preferredDate !== undefined || input.crop !== undefined))
    throw new AppError(409, "USE_RESCHEDULE", "This booking has a time. Move the job instead.");
  if (input.preferredDate && input.preferredDate < indiaDay(new Date()))
    throw new AppError(400, "PAST_DATE", "Choose today or a later day.", { preferredDate: "fieldErrors.today" });
  const seasonId = input.preferredDate ? await seasonFor(tx, input.preferredDate) : null;
  await tx.execute(sql`UPDATE booking SET
      season_id = coalesce(${seasonId}::int, season_id),
      preferred_date = coalesce(${input.preferredDate ?? null}::date, preferred_date),
      crop = coalesce(${booking.take_home ? null : (input.crop ?? null)}::crop, crop),
      estimated_quantity = coalesce(${input.estimatedQuantity ?? null}::numeric, estimated_quantity)
    WHERE id = ${bookingId}`);
  await audit(tx, actor, "booking.edited", "booking", bookingId, input);
}
