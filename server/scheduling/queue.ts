import "server-only";
import { rows, sql, type Db, type Tx } from "../db";
import { AppError } from "../errors";
import { audit, type Actor } from "./bookings";

/** The fair queue for the office: first asked, first served, for each service. Has names, so never use it on /queue. */
export const listQueue = (db: Db, serviceId?: number) =>
  rows(
    db,
    sql`SELECT q.booking_id AS "bookingId", q.rental_service_id AS "serviceId", rs.name AS "serviceName", rs.name_hi AS "serviceNameHi",
               q.tool_kind AS "toolKind", q.queue_position AS position, q.farmer_id AS "farmerId", f.full_name AS "farmerName",
               f.phone AS "farmerPhone", coalesce(fi.village_id, f.village_id) AS "villageId", v.name AS "villageName", v.name_hi AS "villageNameHi",
               b.crop, b.estimated_quantity AS quantity, rs.billing_unit AS unit,
               -- How long the job takes: hours as booked, or acres by the machine's speed. Steps of half an hour, 12 at most.
               -- Null for take-home tools: least() alone would skip the null and answer 12.
               CASE WHEN NOT rs.is_take_home THEN least(ceil(CASE rs.billing_unit WHEN 'hour' THEN b.estimated_quantity
                               WHEN 'acre' THEN b.estimated_quantity * rs.engine_hours_per_acre END * 2) / 2, 12) END::float8 AS "suggestedHours",
               CASE rs.billing_unit WHEN 'hour' THEN b.estimated_quantity WHEN 'acre' THEN b.estimated_quantity * rs.engine_hours_per_acre END::float8 AS "fullHours",
               q.preferred_date::text AS "preferredDate", to_json(q.queued_at) #>> '{}' AS "queuedAt",
               q.queue_priority AS priority, q.queue_override_reason AS "overrideReason"
        FROM booking_queue q JOIN booking b ON b.id = q.booking_id JOIN rental_service rs ON rs.id = q.rental_service_id
        JOIN farmer f ON f.id = q.farmer_id LEFT JOIN field fi ON fi.id = b.field_id
        JOIN village v ON v.id = coalesce(fi.village_id, f.village_id)
        WHERE ${serviceId ?? null}::int IS NULL OR q.rental_service_id = ${serviceId ?? null}::int
        ORDER BY q.rental_service_id, q.tool_kind, q.queue_position`,
  );

/** Moves a waiting farmer up. It needs a reason, and who did it is kept for everyone to see. */
export async function jumpQueue(tx: Tx, bookingId: number, input: { priority: number; reason: string }, actor: Actor) {
  const [booking] = await rows<{ status: string; queue_priority: number }>(
    tx,
    sql`SELECT status, queue_priority FROM booking WHERE id = ${bookingId} FOR UPDATE`,
  );
  if (!booking) throw new AppError(404, "NOT_FOUND", "That booking does not exist.");
  if (booking.status !== "queued") throw new AppError(409, "NOT_QUEUED", "Only a waiting booking can be moved up.");
  if (input.priority <= booking.queue_priority)
    throw new AppError(409, "ALREADY_MOVED_UP", "This booking is already that high or higher.", { priority: "fieldErrors.priorityHigher" });
  const position = async () =>
    (await rows<{ p: number }>(tx, sql`SELECT queue_position AS p FROM booking_queue WHERE booking_id = ${bookingId}`))[0]!.p;
  const from = await position();
  await tx.execute(sql`UPDATE booking SET queue_priority = ${input.priority}, queue_override_reason = ${input.reason},
    queue_override_by = ${actor.id} WHERE id = ${bookingId}`);
  const to = await position();
  await audit(tx, actor, "booking.moved_up", "booking", bookingId, { ...input, from, to });
  return { from, to };
}

/** Everything on one India day, for the board: machines, operators and their blocks. */
export async function daySchedule(db: Db, day: string) {
  const start = sql`(${day}::date)::timestamp AT TIME ZONE 'Asia/Kolkata'`;
  const end = sql`(${day}::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'`;
  const machines = await rows(
    db,
    sql`SELECT m.id, m.code, mt.code AS type, m.status, sb.hours_left::float8 AS "hoursLeft"
        FROM machine m JOIN machine_type mt ON mt.id = m.machine_type_id LEFT JOIN machine_service_budget sb ON sb.machine_id = m.id
        WHERE m.status <> 'retired' ORDER BY mt.id, m.code`,
  );
  const operators = await rows(
    db,
    sql`SELECT id, full_name AS name, phone FROM app_user WHERE role = 'operator' AND is_active ORDER BY full_name`,
  );
  const job = sql`LEFT JOIN booking b ON b.id = s.booking_id LEFT JOIN rental_service rs ON rs.id = b.rental_service_id
    LEFT JOIN farmer fa ON fa.id = b.farmer_id LEFT JOIN field fi ON fi.id = b.field_id
    LEFT JOIN village v ON v.id = coalesce(fi.village_id, fa.village_id)
    WHERE NOT s.is_cancelled AND s.starts_at < ${end} AND s.ends_at > ${start} ORDER BY s.starts_at`;
  const shared = sql`s.id, s.kind, s.booking_id AS "bookingId", b.status, rs.name AS "serviceName", rs.name_hi AS "serviceNameHi", fa.full_name AS "farmerName",
    v.name AS "villageName", v.name_hi AS "villageNameHi", to_json(s.starts_at) #>> '{}' AS "startsAt", to_json(s.ends_at) #>> '{}' AS "endsAt", s.note`;
  const machineBlocks = await rows(
    db,
    sql`SELECT ${shared}, s.machine_id AS "machineId", s.travel_minutes AS "travelMinutes" FROM machine_schedule s ${job}`,
  );
  const operatorBlocks = await rows(db, sql`SELECT ${shared}, s.operator_id AS "operatorId" FROM operator_schedule s ${job}`);
  return { day, machines, operators, machineBlocks, operatorBlocks };
}
