import "server-only";
import { rows, sql, type Db, type Tx } from "../db";
import { AppError } from "../errors";
import { audit, type Actor } from "../scheduling/bookings";
import { lockSchedule } from "../scheduling/calendar";
import type { BuyPart, MachineBoard, MachineRow, PartInput, PartRow, PlanService, ServiceDone } from "@/shared/schemas/machines";

// The database resets the service hours itself, and only when the service is on the machine's calendar.
// Stock is never stored: it is what was bought, less what was used, plus corrections.

const notFound = () => new AppError(404, "NOT_FOUND", "Not found.");
const badForm = (field: string, key: string) => new AppError(400, "CHECK_FORM", "Check the form and try again.", { [field]: key });
/** ASSUMPTION: a part that is low is bought back up to twice its warning level, and at least one. */
const toBuy = sql`CASE WHEN s.needs_reorder THEN greatest(sp.reorder_level * 2 - s.on_hand, 1) ELSE 0 END`;

export async function machineBoard(db: Db): Promise<MachineBoard> {
  const machines = await rows<MachineRow>(
    db,
    sql`SELECT m.id, m.code, mt.name AS type, mt.id AS "typeId", m.status,
               CASE WHEN mt.has_engine THEN m.engine_hours END::float8 AS meter, CASE WHEN mt.has_engine THEN m.last_service_engine_hours END::float8 AS "lastService",
               due.service_interval_hours AS interval, (-due.hours_overdue)::float8 AS "hoursLeft", budget.planned_hours::float8 AS "hoursBooked",
               (SELECT json_build_object('startsAt', ms.starts_at, 'endsAt', ms.ends_at, 'canCancel', ms.starts_at > now()) FROM machine_schedule ms
                WHERE ms.machine_id = m.id AND ms.kind = 'service' AND NOT ms.is_cancelled AND ms.ends_at > now() ORDER BY ms.starts_at LIMIT 1) AS plan,
               (SELECT json_build_object('note', e.description, 'reportedAt', e.reported_at) FROM maintenance_event e
                WHERE e.machine_id = m.id AND e.kind <> 'scheduled_service' AND e.resolved_at IS NULL AND m.status = 'under_repair' ORDER BY e.id DESC LIMIT 1) AS problem,
               CASE WHEN m.status = 'under_repair' THEN (
                 SELECT count(*)::int FROM machine_schedule ms JOIN booking later ON later.id = ms.booking_id
                 WHERE ms.machine_id = m.id AND NOT ms.is_cancelled AND later.status = 'scheduled' AND ms.ends_at > now()
               ) ELSE 0 END AS "laterJobs"
        FROM machine m JOIN machine_type mt ON mt.id = m.machine_type_id
        LEFT JOIN machine_service_due due ON due.machine_id = m.id LEFT JOIN machine_service_budget budget ON budget.machine_id = m.id
        WHERE m.status <> 'retired' ORDER BY m.status <> 'under_repair', due.hours_overdue DESC NULLS LAST, m.code`,
  );
  const parts = await rows<PartRow>(
    db,
    sql`SELECT sp.id, sp.part_no AS "partNo", sp.name, mt.name AS type, mt.id AS "typeId", s.on_hand::int AS "onHand", sp.reorder_level AS "reorderLevel",
               sp.unit_cost::text AS "unitCost", s.needs_reorder AS low, (${toBuy})::int AS "toBuy", ((${toBuy}) * sp.unit_cost)::text AS cost
        FROM spare_part sp JOIN spare_part_stock s ON s.spare_part_id = sp.id JOIN machine_type mt ON mt.id = sp.machine_type_id
        ORDER BY s.needs_reorder DESC, mt.id, sp.name`,
  );
  const [sum] = await rows<{ total: string }>(
    db,
    sql`SELECT coalesce(sum((${toBuy}) * sp.unit_cost), 0)::text AS total FROM spare_part sp JOIN spare_part_stock s ON s.spare_part_id = sp.id`,
  );
  return { machines, parts, buyTotal: sum!.total, types: await rows(db, sql`SELECT id, name FROM machine_type ORDER BY id`) };
}

async function lockMachine(tx: Tx, id: number) {
  await lockSchedule(tx);
  const [machine] = await rows<{ code: string; status: string; meter: number; last: number; has_engine: boolean }>(
    tx,
    sql`SELECT m.code, m.status, m.engine_hours::float8 AS meter, m.last_service_engine_hours::float8 AS last, mt.has_engine
        FROM machine m JOIN machine_type mt ON mt.id = m.machine_type_id WHERE m.id = ${id} AND m.status <> 'retired' FOR UPDATE OF m`,
  );
  if (!machine) throw notFound();
  if (!machine.has_engine) throw new AppError(409, "NO_ENGINE", "This machine has no engine, so it is not serviced by hours.");
  return machine;
}

/** Frees a machine from planned services that have not started. */
const dropPlans = (tx: Tx, id: number) =>
  tx.execute(sql`UPDATE machine_schedule SET is_cancelled = true WHERE machine_id = ${id} AND kind = 'service' AND NOT is_cancelled AND starts_at > now()`);

/** Keeps the machine free for its service. A new plan replaces the old one. A clash with a job is refused by the database. */
export async function planService(tx: Tx, id: number, input: PlanService, actor: Actor): Promise<void> {
  await lockMachine(tx, id);
  const start = new Date(input.startsAt);
  if (start.getTime() < Date.now()) throw badForm("startsAt", "machines.errors.future");
  const end = new Date(start.getTime() + input.hours * 3_600_000);
  await dropPlans(tx, id);
  await tx.execute(sql`INSERT INTO machine_schedule (machine_id, kind, starts_at, ends_at, note)
    VALUES (${id}, 'service', ${start.toISOString()}, ${end.toISOString()}, 'Planned service')`);
  await audit(tx, actor, "machine.service_planned", "machine", id, input);
}

export async function cancelServicePlan(tx: Tx, id: number, actor: Actor): Promise<void> {
  await lockMachine(tx, id);
  await dropPlans(tx, id);
  await audit(tx, actor, "machine.service_plan_cancelled", "machine", id, {});
}

/** Takes parts out of the store for one repair or service. Refuses more than there are. */
export async function takeParts(tx: Tx, eventId: number, parts: ServiceDone["parts"], actor: Actor): Promise<void> {
  if (parts.length === 0) return;
  const ids = sql.join(parts.map((part) => sql`${part.partId}`), sql`, `);
  // Locked in one order, so two repairs using the last belt run one after the other.
  const known = await rows<{ id: number }>(tx, sql`SELECT id FROM spare_part WHERE id IN (${ids}) ORDER BY id FOR UPDATE`);
  if (known.length !== parts.length) throw notFound();
  const stock = new Map((await rows<{ id: number; n: number }>(tx, sql`SELECT spare_part_id AS id, on_hand::int AS n FROM spare_part_stock WHERE spare_part_id IN (${ids})`)).map((row) => [row.id, row.n]));
  if (parts.some((part) => (stock.get(part.partId) ?? 0) < part.quantity))
    throw new AppError(409, "NOT_ENOUGH_PARTS", "There are not that many of this part in the store.", { parts: "machines.errors.stock" });
  for (const part of parts)
    await tx.execute(sql`INSERT INTO spare_part_movement (spare_part_id, kind, quantity, unit_cost, maintenance_event_id, moved_by)
      SELECT id, 'used', ${-part.quantity}, unit_cost, ${eventId}, ${actor.id} FROM spare_part WHERE id = ${part.partId}`);
}

/** The service is done: its hours start again from the reading at the service. */
export async function serviceDone(tx: Tx, id: number, input: ServiceDone, actor: Actor): Promise<void> {
  const machine = await lockMachine(tx, id);
  const start = new Date(input.startsAt);
  const end = new Date(start.getTime() + input.hours * 3_600_000);
  if (end.getTime() > Date.now() + 60_000) throw badForm("startsAt", "machines.errors.notYet");
  if (input.meter > machine.meter || input.meter < machine.last) throw badForm("meter", "machines.errors.meterRange");
  if (input.meter === machine.last) throw new AppError(409, "SERVICE_SAVED", "A service at this reading is already saved.");
  const ends = new Date(Math.min(end.getTime(), Date.now())).toISOString();
  const [block] = await rows<{ id: number }>(
    tx,
    sql`SELECT id FROM machine_schedule WHERE machine_id = ${id} AND kind = 'service' AND NOT is_cancelled
          AND starts_at < ${ends}::timestamptz AND ends_at > ${start.toISOString()}::timestamptz LIMIT 1`,
  );
  // A service nobody planned is put on the calendar now. If a job is there, one of the two times is wrong.
  if (!block)
    await tx.execute(sql`INSERT INTO machine_schedule (machine_id, kind, starts_at, ends_at, note) VALUES (${id}, 'service', ${start.toISOString()}, ${ends}, 'Service done')`);
  const [event] = await rows<{ id: number }>(
    tx,
    sql`INSERT INTO maintenance_event (machine_id, kind, reported_at, reported_by, engine_hours, description, resolved_at, labour_cost)
        VALUES (${id}, 'scheduled_service', ${start.toISOString()}, ${actor.id}, ${input.meter}, ${input.note || "Service by engine hours"}, ${ends}, ${input.labourCost}) RETURNING id`,
  );
  await takeParts(tx, event!.id, input.parts, actor);
  // The machine can work again as soon as it is done, and an older plan is not needed.
  await tx.execute(sql`UPDATE machine_schedule SET ends_at = now() WHERE machine_id = ${id} AND kind = 'service' AND NOT is_cancelled AND starts_at < now() AND ends_at > now()`);
  await dropPlans(tx, id);
  await audit(tx, actor, "machine.serviced", "machine", id, input);
}

export async function addPart(tx: Tx, input: PartInput, actor: Actor): Promise<{ id: number }> {
  const [same] = await rows(tx, sql`SELECT 1 FROM spare_part WHERE part_no = ${input.partNo}`);
  if (same) throw new AppError(409, "PART_EXISTS", "A part with this number is already saved.", { partNo: "machines.errors.partTaken" });
  const [part] = await rows<{ id: number }>(
    tx,
    sql`INSERT INTO spare_part (part_no, name, machine_type_id, reorder_level, unit_cost)
        VALUES (${input.partNo}, ${input.name}, ${input.machineTypeId}, ${input.reorderLevel}, ${input.unitCost}) RETURNING id`,
  );
  await audit(tx, actor, "part.added", "spare_part", part!.id, input);
  return part!;
}

async function lockPart(tx: Tx, id: number) {
  const [part] = await rows(tx, sql`SELECT id FROM spare_part WHERE id = ${id} FOR UPDATE`);
  if (!part) throw notFound();
}

/** Parts bought. The newest price is used for the next list. The same `key` is saved only once. */
export async function buyPart(tx: Tx, id: number, input: BuyPart, actor: Actor): Promise<void> {
  await lockPart(tx, id);
  const [before] = await rows<{ quantity: number; unitCost: number }>(
    tx,
    sql`SELECT (details->>'quantity')::int AS quantity, (details->>'unitCost')::float8 AS "unitCost"
        FROM audit_log WHERE action = 'part.bought' AND entity = 'spare_part' AND entity_id = ${id} AND details->>'key' = ${input.key}`,
  );
  if (before) {
    if (before.quantity !== input.quantity || Number(before.unitCost) !== Number(input.unitCost)) {
      throw new AppError(409, "IDEMPOTENCY_KEY_REUSED", "That purchase key was already used for a different order.");
    }
    return;
  }
  await tx.execute(sql`INSERT INTO spare_part_movement (spare_part_id, kind, quantity, unit_cost, moved_by) VALUES (${id}, 'purchase', ${input.quantity}, ${input.unitCost}, ${actor.id})`);
  await tx.execute(sql`UPDATE spare_part SET unit_cost = ${input.unitCost} WHERE id = ${id}`);
  await audit(tx, actor, "part.bought", "spare_part", id, input);
}

/** Someone counted the shelf. The difference is saved, so the history stays true. */
export async function countPart(tx: Tx, id: number, onHand: number, actor: Actor): Promise<void> {
  await lockPart(tx, id);
  const [{ n }] = (await rows<{ n: number }>(tx, sql`SELECT on_hand::int AS n FROM spare_part_stock WHERE spare_part_id = ${id}`)) as [{ n: number }];
  if (n === onHand) return;
  await tx.execute(sql`INSERT INTO spare_part_movement (spare_part_id, kind, quantity, unit_cost, moved_by) SELECT id, 'adjustment', ${onHand - n}, unit_cost, ${actor.id} FROM spare_part WHERE id = ${id}`);
  await audit(tx, actor, "part.counted", "spare_part", id, { before: n, onHand });
}
