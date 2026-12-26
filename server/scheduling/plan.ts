import "server-only";
import { rows, sql, withTransaction, type Db, type Tx } from "../db";
import { AppError } from "../errors";
import { rainTotal, SOWING_RAIN_MM } from "../rain";
import { fromIndia, indiaDay } from "@/shared/dates";
import type { QueueRow } from "@/shared/schemas/board";
import type { Nearby, PlanApply, PlanRow, QueuePlan } from "@/shared/schemas/plan";
import { audit, tellScheduled, WORK_DAY, type Actor } from "./bookings";
import { checkSlot, loadServiceNeeds, lockSchedule, villagePlace } from "./calendar";
import { listQueue } from "./queue";
import { bookFirstFree, loadSearch } from "./replan";
import { travelMinutes } from "./travel";

// Plans everyone who is waiting, in queue order: the first who asked picks first. Like a re-plan, the preview really
// books in a transaction and then undoes it, so every rule (rain, wet fields, service hours, leave, drives) has agreed.

const MINUTE = 60_000;
const DAY = 86_400_000;
/** ASSUMPTION: a farmer who asked for a day further away than this is planned closer to it. */
const PLAN_DAYS = 10;
/** A free time is looked for from the day the farmer wants to this many days after it. */
const LATE_DAYS = 5;
/** ASSUMPTION: an operator needs half an hour's notice before setting off. */
const NOTICE = 30 * MINUTE;
/** A preview older than this is made again. */
const PREVIEW_LIFE = 15 * MINUTE;

/** Everyone waiting for a machine, first asked first. */
export const machineJobs = async (tx: Db, serviceId?: number) =>
  ((await listQueue(tx, serviceId)) as unknown as QueueRow[])
    .filter((row) => row.suggestedHours !== null)
    .sort((a, b) => b.priority - a.priority || Date.parse(a.queuedAt) - Date.parse(b.queuedAt) || a.bookingId - b.bookingId);

/** Books what it can for the waiting farmers and says why for the rest. Call it inside a transaction. */
async function planInside(tx: Tx, skip: number[], madeAt: Date): Promise<PlanRow[]> {
  await lockSchedule(tx);
  const waiting = await machineJobs(tx);
  if (waiting.length === 0) return [];
  const codes = new Map((await rows<{ id: number; code: string }>(tx, sql`SELECT id, code FROM rental_service`)).map((service) => [service.id, service.code]));
  const earliest = madeAt.getTime() + NOTICE;
  const lastDay = indiaDay(madeAt.getTime() + PLAN_DAYS * DAY);
  const search = await loadSearch(tx, new Date(earliest), new Date(earliest + (PLAN_DAYS + LATE_DAYS) * DAY));
  const rain = new Map<string, number>();
  const plan: PlanRow[] = [];
  for (const row of waiting) {
    const hours = Math.max(row.suggestedHours!, 0.5);
    const { bookingId, serviceName, serviceNameHi, position, farmerName, farmerPhone, villageName, villageNameHi, preferredDate } = row;
    const add = (rest: Pick<PlanRow, "job" | "why"> & { rainMm?: number }) =>
      plan.push({ bookingId, serviceName, serviceNameHi, position, farmerName, farmerPhone, villageName, villageNameHi, preferredDate, hours, fullHours: row.fullHours! > 12 ? Math.ceil(row.fullHours!) : null, rainMm: null, ...rest });
    if (skip.includes(bookingId)) { add({ job: null, why: "SKIPPED" }); continue; }
    if (preferredDate > lastDay) { add({ job: null, why: "LATER" }); continue; }
    const from = new Date(Math.max(fromIndia(preferredDate, WORK_DAY.start).getTime(), earliest));
    const code = codes.get(row.serviceId)!;
    if (code === "seed_drill" && row.crop === "soybean") {
      // Only rain that has fallen counts, so one answer is right for every day of the plan.
      const key = `${row.villageId}`;
      const mm = rain.get(key) ?? (await rainTotal(tx, row.villageId, indiaDay(madeAt)));
      rain.set(key, mm);
      if (mm < SOWING_RAIN_MM) { add({ job: null, why: "RAIN", rainMm: Math.round(mm) }); continue; }
    }
    const placed = await bookFirstFree(
      tx,
      { ...search, until: new Date(from.getTime() + LATE_DAYS * DAY) },
      { id: bookingId, service_id: row.serviceId, service_code: code, village_id: row.villageId, crop: row.crop, hours, machine_ids: [], operator_id: null },
      from,
      // The drive must also fit in the day: nobody sets off at 4 in the morning.
      (departure) => departure >= earliest && departure >= fromIndia(indiaDay(departure), WORK_DAY.start).getTime(),
    );
    add(placed ? { job: placed, why: null } : { job: null, why: "NO_SLOT" });
  }
  return plan;
}

class Undo extends Error {
  constructor(public rows: PlanRow[]) {
    super("Preview finished");
  }
}

/** Shows what the plan would be. It changes nothing: everything is undone before it returns. */
export async function previewPlan(skip: number[]): Promise<QueuePlan> {
  const madeAt = new Date();
  const plan = await withTransaction<PlanRow[]>(async (tx) => {
    throw new Undo(await planInside(tx, skip, madeAt));
  }).catch((error: unknown) => {
    if (error instanceof Undo) return error.rows;
    throw error;
  });
  return { madeAt: madeAt.toISOString(), rows: plan, rainNeeded: SOWING_RAIN_MM, daysAhead: PLAN_DAYS };
}

/** Saves the plan staff accepted and writes each farmer's message. If the plan would now be different, nothing is saved. */
export async function applyPlan(tx: Tx, input: PlanApply, actor: Actor): Promise<{ booked: number; firstDay: string }> {
  const old = () => new AppError(409, "PREVIEW_OLD", "Bookings have changed since this preview. Preview again.");
  const madeAt = new Date(input.madeAt);
  const age = Date.now() - madeAt.getTime();
  if (age < -MINUTE || age > PREVIEW_LIFE) throw old();
  const booked = (await planInside(tx, input.skip, madeAt)).flatMap((row) => (row.job ? [{ bookingId: row.bookingId, ...row.job }] : []));
  const same = (list: PlanApply["jobs"]) => JSON.stringify(list.map((job) => [job.bookingId, Date.parse(job.startsAt), job.machineIds, job.operatorId]));
  if (same(booked) !== same(input.jobs)) throw old();
  for (const job of booked) {
    await tx.execute(sql`UPDATE booking SET status = 'scheduled' WHERE id = ${job.bookingId}`);
    await audit(tx, actor, "booking.planned", "booking", job.bookingId, { startsAt: job.startsAt, machines: job.machines, operatorId: job.operatorId });
    await tellScheduled(tx, job.bookingId);
  }
  return { booked: booked.length, firstDay: booked.map((job) => indiaDay(new Date(job.startsAt))).sort()[0]! };
}

/** ASSUMPTION: "nearby" is a drive of 30 minutes or less, and worth a hint when it saves at least 15. */
const NEAR = 30;
const WORTH = 15;

/** Times when a machine this farmer needs has just finished close by, in the three days from the day asked for. */
export async function machinesNearby(db: Db, input: { serviceId: number; villageId: number; day: string; hours: number; crop?: string }): Promise<Nearby[]> {
  const from = new Date(Math.max(fromIndia(input.day, 0).getTime(), Date.now()));
  const until = new Date(from.getTime() + 3 * DAY);
  const [svcMeta] = await rows<{ code: string }>(db, sql`SELECT code FROM rental_service WHERE id = ${input.serviceId}`);
  if (svcMeta?.code === "seed_drill" && input.crop === "soybean") {
    const mm = await rainTotal(db, input.villageId, indiaDay(new Date()));
    if (mm < SOWING_RAIN_MM) return [];
  }
  const [search, service, place] = await Promise.all([loadSearch(db, from, until), loadServiceNeeds(db, input.serviceId), villagePlace(db, input.villageId)]);
  const types = sql.join([...service.machines.map((need) => sql`${need.typeId}`), sql`-1`], sql`, `);
  const jobs = await rows<{ machine_ids: number[]; code: string; ends_at: string; operator_id: number | null; name: string; name_hi: string | null; latitude: number; longitude: number }>(
    db,
    sql`SELECT array_agg(m.id ORDER BY m.id) FILTER (WHERE m.machine_type_id IN (${types})) AS machine_ids,
               string_agg(m.code, ' + ' ORDER BY mt.has_engine DESC, m.code) AS code, max(ms.ends_at) AS ends_at,
               (SELECT os.operator_id FROM operator_schedule os WHERE os.booking_id = b.id AND NOT os.is_cancelled LIMIT 1) AS operator_id,
               v.name, v.name_hi, v.latitude::float8 AS latitude, v.longitude::float8 AS longitude
        FROM machine_schedule ms JOIN machine m ON m.id = ms.machine_id JOIN machine_type mt ON mt.id = m.machine_type_id
        JOIN booking b ON b.id = ms.booking_id JOIN farmer f ON f.id = b.farmer_id LEFT JOIN field fi ON fi.id = b.field_id
        JOIN village v ON v.id = coalesce(fi.village_id, f.village_id)
        WHERE ms.kind = 'job' AND NOT ms.is_cancelled AND b.status IN ('scheduled', 'in_progress') AND m.status = 'available' AND m.machine_type_id IN (${types})
          AND ms.ends_at > ${from.toISOString()}::timestamptz AND ms.ends_at < ${until.toISOString()}::timestamptz
        GROUP BY b.id, v.id ORDER BY max(ms.ends_at)`,
  );
  const fromDepot = travelMinutes(search.calendar.depot, place);
  const found: Nearby[] = [];
  for (const job of jobs) {
    const drive = travelMinutes(job, place);
    if (drive > NEAR || fromDepot - drive < WORTH) continue;
    // The next half hour after the work there and the drive here.
    const start = new Date(Math.ceil((Date.parse(job.ends_at) + drive * MINUTE) / (30 * MINUTE)) * 30 * MINUTE);
    const end = start.getTime() + input.hours * 60 * MINUTE;
    if (end > fromIndia(indiaDay(start), WORK_DAY.end).getTime()) continue;
    if (search.wet.some((wet) => wet.village_id === input.villageId && start.getTime() < Date.parse(wet.ends_at) && end > Date.parse(wet.starts_at))) continue;
    const { pick } = checkSlot(search.calendar, service, place, start, input.hours, { machineIds: job.machine_ids }, { machineIds: [], operatorId: job.operator_id });
    if (!pick || pick.machines.some((machine) => machine.travelMinutes > drive && job.machine_ids.includes(machine.machineId))) continue;
    found.push({
      startsAt: start.toISOString(), code: job.code, machineIds: pick.machines.map((machine) => machine.machineId), operatorId: pick.operatorId,
      villageName: job.name, villageNameHi: job.name_hi, travelMinutes: drive, fromDepotMinutes: fromDepot,
    });
  }
  return found.sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 2);
}
