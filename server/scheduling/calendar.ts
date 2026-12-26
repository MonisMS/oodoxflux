import "server-only";
import { rows, sql, type Db, type Tx } from "../db";
import { AppError } from "../errors";
import { indiaDayNumber } from "@/shared/dates";
import type { MachineReason } from "@/shared/schemas/board";
import { travelMinutes, type Place } from "./travel";

// Who and what is free. The calendar is read once and checked in memory, so searching many slots stays fast.
// The database's no-overlap rules still have the last word when a job is saved.

const MINUTE = 60_000;
const DAY = 86_400_000;

interface Block {
  /** Departure: the drive is inside the block. */
  start: number;
  workStart: number;
  end: number;
  /** Null when the machine is in the workshop or the operator is on leave. */
  place: Place | null;
}
interface Machine {
  id: number;
  code: string;
  typeId: number;
  /** Engine hours left before its service, after everything already booked. Null without an engine. */
  hoursLeft: number | null;
  /** The same without the booked jobs: below zero, the service is overdue. */
  hoursToService: number | null;
  underRepair: boolean;
  blocks: Block[];
}
interface Operator {
  id: number;
  name: string;
  /** Hours booked in the week around the slot, so work is shared out. */
  load: number;
  blocks: Block[];
}
export interface Calendar {
  depot: Place;
  machines: Machine[];
  operators: Operator[];
}

/**
 * Take this first in every transaction that books, moves or frees a slot. One at a time, so two people booking
 * neighbouring jobs at the same second cannot both forget the drive between them.
 */
export const lockSchedule = (tx: Tx) => tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('dharti.schedule'))`);

const at = (value: string) => new Date(value).getTime();

/** Reads machines, operators and their blocks from the day before `from` to the day after `to`. */
export async function loadCalendar(db: Db, from: Date, to: Date): Promise<Calendar> {
  const first = new Date(from.getTime() - DAY).toISOString();
  const last = new Date(to.getTime() + DAY).toISOString();
  const [depot] = await rows<{ latitude: number; longitude: number }>(
    db,
    sql`SELECT depot_latitude::float8 AS latitude, depot_longitude::float8 AS longitude FROM app_settings`,
  );
  if (!depot) throw new Error("app_settings is empty: run npm run db:seed");
  const machines = await rows<{ id: number; code: string; type_id: number; under_repair: boolean; hours_left: number | null; hours_to_service: number | null }>(
    db,
    sql`SELECT m.id, m.code, m.machine_type_id AS type_id, m.status = 'under_repair' AS under_repair, sb.hours_left::float8 AS hours_left,
               (sb.service_interval_hours - sb.hours_since_service)::float8 AS hours_to_service
        FROM machine m LEFT JOIN machine_service_budget sb ON sb.machine_id = m.id
        WHERE m.status <> 'retired' ORDER BY m.code`,
  );
  const operators = await rows<{ id: number; full_name: string; load: number }>(
    db,
    sql`SELECT u.id, u.full_name, (
          SELECT coalesce(sum(extract(epoch FROM os.ends_at - os.starts_at)) / 3600, 0)::float8 FROM operator_schedule os
          WHERE os.operator_id = u.id AND os.kind = 'job' AND NOT os.is_cancelled
            AND os.starts_at BETWEEN ${from.toISOString()}::timestamptz - interval '3 days' AND ${to.toISOString()}::timestamptz + interval '3 days'
        ) AS load
        FROM app_user u WHERE u.role = 'operator' AND u.is_active ORDER BY u.id`,
  );
  type Row = { owner: number; starts_at: string; work_starts_at: string; ends_at: string; latitude: number | null; longitude: number | null };
  const place = sql`LEFT JOIN booking b ON b.id = s.booking_id
    LEFT JOIN farmer fa ON fa.id = b.farmer_id LEFT JOIN field fi ON fi.id = b.field_id
    LEFT JOIN village v ON v.id = coalesce(fi.village_id, fa.village_id)`;
  // A job that runs over its time keeps its machine and operator busy until the operator finishes it.
  const end = sql`CASE WHEN b.status = 'in_progress' THEN greatest(s.ends_at, now() + interval '30 minutes') ELSE s.ends_at END`;
  const within = sql`NOT s.is_cancelled AND s.starts_at < ${last}::timestamptz AND ${end} > ${first}::timestamptz`;
  const machineBlocks = await rows<Row>(
    db,
    sql`SELECT s.machine_id AS owner, s.starts_at, s.starts_at + make_interval(mins => s.travel_minutes::int) AS work_starts_at,
               ${end} AS ends_at, v.latitude::float8 AS latitude, v.longitude::float8 AS longitude
        FROM machine_schedule s ${place} WHERE ${within} ORDER BY s.starts_at`,
  );
  const operatorBlocks = await rows<Row>(
    db,
    sql`SELECT s.operator_id AS owner, s.starts_at, coalesce((
                 SELECT min(ms.starts_at + make_interval(mins => ms.travel_minutes::int)) FROM machine_schedule ms
                 WHERE ms.booking_id = s.booking_id AND NOT ms.is_cancelled), s.starts_at) AS work_starts_at,
               ${end} AS ends_at, v.latitude::float8 AS latitude, v.longitude::float8 AS longitude
        FROM operator_schedule s ${place} WHERE ${within} ORDER BY s.starts_at`,
  );
  const blocksOf = (list: Row[], owner: number): Block[] =>
    list
      .filter((row) => row.owner === owner)
      .map((row) => ({
        start: at(row.starts_at),
        workStart: at(row.work_starts_at),
        end: at(row.ends_at),
        place: row.latitude === null || row.longitude === null ? null : { latitude: row.latitude, longitude: row.longitude },
      }));
  return {
    depot,
    machines: machines.map((m) => ({ id: m.id, code: m.code, typeId: m.type_id, hoursLeft: m.hours_left, hoursToService: m.hours_to_service, underRepair: m.under_repair, blocks: blocksOf(machineBlocks, m.id) })),
    operators: operators.map((o) => ({ id: o.id, name: o.full_name, load: o.load, blocks: blocksOf(operatorBlocks, o.id) })),
  };
}

/**
 * Minutes of driving to be at `place` by `start`, or why it does not fit. Looks both ways: from where the day's
 * last job was (or the depot), and on to the next job already promised that day.
 */
function driveTo(blocks: Block[], depot: Place, place: Place, start: number, end: number): number | "booked" | "workshop" | "drive" {
  const today = indiaDayNumber(start);
  const before = blocks.filter((b) => b.end <= start && indiaDayNumber(b.end) === today).at(-1);
  const travel = travelMinutes(before?.place ?? depot, place);
  const departure = start - travel * MINUTE;
  // Too late to set off in time.
  if (departure < Date.now()) return "drive";
  if (blocks.some((b) => b.start < end && b.end > departure)) {
    const during = blocks.find((b) => b.workStart < end && b.end > start);
    return !during ? "drive" : during.place ? "booked" : "workshop";
  }
  const next = blocks.find((b) => b.start >= end && b.place !== null && indiaDayNumber(b.workStart) === today);
  if (next && end + travelMinutes(place, next.place!) * MINUTE > next.workStart) return "drive";
  return travel;
}

/** Minutes of driving for this machine, or why it cannot do the job. */
function machineFor(m: Machine, depot: Place, place: Place, start: number, end: number, hours: number): number | MachineReason {
  if (m.underRepair) return { code: m.code, why: "repair" };
  if (m.hoursToService !== null && m.hoursToService < 0) return { code: m.code, why: "overdue", hours: round(-m.hoursToService) };
  if (m.hoursLeft !== null && m.hoursLeft < hours) return { code: m.code, why: "hours", hours: round(Math.max(m.hoursLeft, 0)), needs: hours };
  const travel = driveTo(m.blocks, depot, place, start, end);
  return typeof travel === "number" ? travel : { code: m.code, why: travel };
}
const round = (hours: number) => Math.round(hours * 10) / 10;

export interface ServiceNeeds {
  id: number;
  needsOperator: boolean;
  machines: { typeId: number; name: string; quantity: number }[];
}

export async function loadServiceNeeds(db: Db, serviceId: number): Promise<ServiceNeeds> {
  const found = await rows<{ needs_operator: boolean; type_id: number | null; name: string; quantity: number }>(
    db,
    sql`SELECT rs.needs_operator, mt.id AS type_id, mt.name, sr.quantity
        FROM rental_service rs
        LEFT JOIN service_requirement sr ON sr.rental_service_id = rs.id
        LEFT JOIN machine_type mt ON mt.id = sr.machine_type_id
        WHERE rs.id = ${serviceId} ORDER BY mt.id`,
  );
  if (found.length === 0) throw new AppError(404, "NOT_FOUND", "That service does not exist.");
  return {
    id: serviceId,
    needsOperator: found[0]!.needs_operator,
    machines: found.filter((r) => r.type_id !== null).map((r) => ({ typeId: r.type_id!, name: r.name, quantity: r.quantity })),
  };
}

export interface SlotCheck {
  /** Every free machine for each need, nearest first. */
  needs: { name: string; quantity: number; options: { machineId: number; code: string; travelMinutes: number; hoursLeft: number | null }[]; busy: MachineReason[] }[];
  /** Every free operator, the least busy first. */
  operators: { operatorId: number; name: string }[];
  /** What would be booked, or null when the slot does not work. */
  pick: { machines: { machineId: number; code: string; travelMinutes: number }[]; operatorId: number | null; departure: number } | null;
  problems: string[];
  /** Why each machine asked for, or each one of a kind that ran out, cannot go. */
  reasons: MachineReason[];
}

/** Checks one slot. `want` asks for certain machines or a certain operator; anything not named is chosen. */
export function checkSlot(
  calendar: Calendar,
  service: ServiceNeeds,
  place: Place,
  start: Date,
  hours: number,
  want: { machineIds?: number[] | undefined; operatorId?: number | undefined } = {},
  /** Taken first when free, so a moved job keeps its machine and operator if it can. */
  prefer: { machineIds: number[]; operatorId: number | null } = { machineIds: [], operatorId: null },
): SlotCheck {
  const from = start.getTime();
  const end = from + hours * 60 * MINUTE;
  const problems: string[] = [];
  const reasons: MachineReason[] = [];
  const wanted = new Set(want.machineIds);
  const machines: { machineId: number; code: string; travelMinutes: number }[] = [];

  const needs = service.machines.map((need) => {
    const busy: MachineReason[] = [];
    const options = calendar.machines
      .filter((m) => m.typeId === need.typeId)
      .flatMap((m) => {
        const travel = machineFor(m, calendar.depot, place, from, end, hours);
        if (typeof travel === "number") return [{ machineId: m.id, code: m.code, travelMinutes: travel, hoursLeft: m.hoursLeft }];
        busy.push(travel);
        if (wanted.has(m.id)) reasons.push(travel);
        return [];
      })
      .sort(
        (a, b) =>
          Number(prefer.machineIds.includes(b.machineId)) - Number(prefer.machineIds.includes(a.machineId)) ||
          a.travelMinutes - b.travelMinutes ||
          a.code.localeCompare(b.code),
      );
    const asked = options.filter((o) => wanted.has(o.machineId));
    const chosen = [...asked, ...options.filter((o) => !wanted.has(o.machineId))].slice(0, need.quantity);
    chosen.forEach((o) => wanted.delete(o.machineId));
    if (chosen.length < need.quantity) {
      problems.push(`No free ${need.name.toLowerCase()} at that time`);
      reasons.push(...busy.filter((reason) => !reasons.includes(reason)));
    }
    machines.push(...chosen.map(({ machineId, code, travelMinutes: travel }) => ({ machineId, code, travelMinutes: travel })));
    return { name: need.name, quantity: need.quantity, options, busy };
  });
  for (const m of calendar.machines)
    if (wanted.has(m.id) && !service.machines.some((need) => need.typeId === m.typeId)) reasons.push({ code: m.code, why: "kind" });
  if (wanted.size > 0) problems.push("A machine you chose is not free or does not fit this work");

  // The operator drives the machine, so they are needed from the earliest departure.
  const machineDeparture = Math.min(from, ...machines.map((m) => from - m.travelMinutes * MINUTE));
  const operators: { operatorId: number; name: string; departure: number }[] = [];
  if (service.needsOperator) {
    for (const o of [...calendar.operators].sort((a, b) => Number(b.id === prefer.operatorId) - Number(a.id === prefer.operatorId) || a.load - b.load || a.id - b.id)) {
      const travel = driveTo(o.blocks, calendar.depot, place, from, end);
      if (typeof travel === "string") continue;
      const departure = Math.min(machineDeparture, from - travel * MINUTE);
      if (o.blocks.some((b) => b.start < end && b.end > departure)) continue;
      operators.push({ operatorId: o.id, name: o.name, departure });
    }
  }
  const operator = want.operatorId === undefined ? operators[0] : operators.find((o) => o.operatorId === want.operatorId);
  if (service.needsOperator && !operator)
    problems.push(want.operatorId === undefined ? "No operator is free at that time" : "That operator is not free at that time");

  return {
    needs,
    operators: operators.map(({ operatorId, name }) => ({ operatorId, name })),
    pick: problems.length > 0 ? null : { machines, operatorId: operator?.operatorId ?? null, departure: operator?.departure ?? machineDeparture },
    problems,
    reasons,
  };
}

/** Marks a job in a loaded calendar, so the next search sees it without reading the database again. */
export function addToCalendar(calendar: Calendar, place: Place, start: Date, hours: number, pick: NonNullable<SlotCheck["pick"]>) {
  const workStart = start.getTime();
  const end = workStart + hours * 60 * MINUTE;
  const add = (blocks: Block[], departure: number) => {
    blocks.push({ start: departure, workStart, end, place });
    blocks.sort((a, b) => a.start - b.start);
  };
  for (const chosen of pick.machines) {
    const machine = calendar.machines.find((m) => m.id === chosen.machineId)!;
    add(machine.blocks, workStart - chosen.travelMinutes * MINUTE);
    if (machine.hoursLeft !== null) machine.hoursLeft -= hours;
  }
  const operator = calendar.operators.find((o) => o.id === pick.operatorId);
  if (operator) {
    add(operator.blocks, pick.departure);
    operator.load += hours;
  }
}

export async function villagePlace(db: Db, villageId: number): Promise<Place> {
  const [village] = await rows<{ latitude: number; longitude: number }>(
    db,
    sql`SELECT latitude::float8 AS latitude, longitude::float8 AS longitude FROM village WHERE id = ${villageId}`,
  );
  if (!village) throw new AppError(404, "NOT_FOUND", "That village does not exist.");
  return village;
}

/** Free machines and operators for one slot, with travel time. */
export async function findAvailability(
  db: Db,
  input: { serviceId: number; villageId: number; startsAt: Date; hours: number },
): Promise<SlotCheck> {
  const end = new Date(input.startsAt.getTime() + input.hours * 60 * MINUTE);
  return checkSlot(
    await loadCalendar(db, input.startsAt, end),
    await loadServiceNeeds(db, input.serviceId),
    await villagePlace(db, input.villageId),
    input.startsAt,
    input.hours,
  );
}
