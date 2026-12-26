import "server-only";
import { rows, sql, type Db } from "../db";
import { AppError } from "../errors";
import { rainTotal, SOWING_RAIN_MM } from "../rain";
import { fromIndia, indiaDay } from "@/shared/dates";
import type { Suggest, Suggestion, Times, TimesQuery } from "@/shared/schemas/desk";
import { WORK_DAY } from "./bookings";
import { checkSlot, loadServiceNeeds, villagePlace, type ServiceNeeds } from "./calendar";
import { loadSearch, startingTimes } from "./replan";
import type { Place } from "./travel";

const HALF_HOUR = 30 * 60_000;
const DAY = 86_400_000;
/** ASSUMPTION: like the plan for the waiting list, a time is looked for up to 5 days after the day asked for. */
const LATE_DAYS = 5;

/** How many hours the job takes, and the rain so far when the seed must wait for it. */
async function sizeOf(db: Db, input: Pick<Suggest, "serviceId" | "villageId" | "crop" | "quantity">) {
  const [service] = await rows<{ code: string; unit: string; speed: number | null; home: boolean }>(
    db,
    sql`SELECT code, billing_unit AS unit, engine_hours_per_acre::float8 AS speed, is_take_home AS home FROM rental_service WHERE id = ${input.serviceId}`,
  );
  if (!service) throw new AppError(404, "NOT_FOUND", "That service does not exist.", { serviceId: "Choose a service" });
  if (service.home) throw new AppError(400, "TOOLS_ARE_LENT", "Tools are handed out from the Tools screen, not scheduled.");
  // The same hours as the waiting list shows: steps of half an hour, 12 at most.
  const needed = service.unit === "acre" ? input.quantity * (service.speed ?? 1) : input.quantity;
  const hours = Math.min(Math.max(Math.ceil(needed * 2) / 2, 0.5), 12);
  const mm = service.code === "seed_drill" && input.crop === "soybean" ? await rainTotal(db, input.villageId, indiaDay(new Date())) : null;
  return { hours, dryMm: mm !== null && mm < SOWING_RAIN_MM ? Math.round(mm) : null };
}

type Search = Awaited<ReturnType<typeof loadSearch>>;
/** The machines and operator for one start, or null when it is taken, too wet or too early to set off. */
function jobAt(search: Search, needs: ServiceNeeds, place: Place, villageId: number | undefined, start: Date, hours: number, earliest: number): Suggestion["job"] {
  const end = start.getTime() + hours * 3_600_000;
  if (search.wet.some((wet) => wet.village_id === villageId && start.getTime() < Date.parse(wet.ends_at) && end > Date.parse(wet.starts_at))) return null;
  const { pick } = checkSlot(search.calendar, needs, place, start, hours);
  // The drive must also fit in the day: nobody sets off at 4 in the morning.
  if (!pick || pick.departure < earliest || pick.departure < fromIndia(indiaDay(pick.departure), WORK_DAY.start).getTime()) return null;
  return {
    startsAt: start.toISOString(),
    machineIds: pick.machines.map((machine) => machine.machineId),
    machines: pick.machines.map((machine) => machine.code),
    operatorId: pick.operatorId,
    operator: search.calendar.operators.find((operator) => operator.id === pick.operatorId)?.name ?? null,
    travelMinutes: Math.max(0, ...pick.machines.map((machine) => machine.travelMinutes)),
  };
}

/** The first time that a machine and an operator are both free. It only reads: approving checks everything again. */
export async function suggestTime(db: Db, input: Suggest): Promise<Suggestion> {
  const { hours, dryMm } = await sizeOf(db, input);
  const none = (why: "RAIN" | "NO_SLOT", rainMm: number | null = null): Suggestion => ({ hours, job: null, why, rainMm, rainNeeded: SOWING_RAIN_MM });
  if (dryMm !== null) return none("RAIN", dryMm);
  const earliest = Date.now() + HALF_HOUR;
  const wanted = Math.max(fromIndia(input.preferredDate, WORK_DAY.start).getTime(), earliest, input.after ? Date.parse(input.after) : 0);
  const from = new Date(Math.ceil(wanted / HALF_HOUR) * HALF_HOUR);
  const until = new Date(from.getTime() + LATE_DAYS * DAY);
  const [search, needs, place] = await Promise.all([loadSearch(db, from, until), loadServiceNeeds(db, input.serviceId), villagePlace(db, input.villageId)]);
  for (const start of startingTimes(from, hours, until.getTime())) {
    const job = jobAt(search, needs, place, input.villageId, start, hours, earliest);
    if (job) return { hours, why: null, rainMm: null, rainNeeded: SOWING_RAIN_MM, job };
  }
  return none("NO_SLOT");
}

const addDays = (day: string, count: number) => new Date(Date.parse(day) + count * DAY).toISOString().slice(0, 10);
/** ASSUMPTION: the next free time is looked for up to two weeks after the day asked for. */
const NEXT_DAYS = 14;

/** ASSUMPTION: while the form does not say how long the job is, a time counts as free when one hour fits. */
const ROUGH_HOURS = 1;

/** Free and taken times for the calendar on the booking form. Like suggestTime it only reads. */
export async function listTimes(db: Db, input: TimesQuery): Promise<Times> {
  const { serviceId, villageId, crop, quantity } = input;
  const rough = serviceId === undefined || villageId === undefined || quantity === undefined;
  const { hours, dryMm } = rough ? { hours: ROUGH_HOURS, dryMm: null } : await sizeOf(db, { serviceId, villageId, crop, quantity });
  const result: Times = { hours, rough, why: dryMm === null ? null : "RAIN", rainMm: dryMm, rainNeeded: SOWING_RAIN_MM, days: {}, slots: [], next: null };
  if (dryMm !== null) return result;
  const today = indiaDay(new Date());
  // Six weeks: the calendar also shows the first days of the next month.
  const month = Array.from({ length: 42 }, (_, i) => addDays(`${input.month}-01`, i));
  const after = Array.from({ length: NEXT_DAYS + 1 }, (_, i) => addDays(input.day, i));
  const days = [...new Set([...month, ...after])].filter((day) => day >= today).sort();
  if (days.length === 0) return result;
  const earliest = Date.now() + HALF_HOUR;
  const [search, needs, village] = await Promise.all([
    loadSearch(db, fromIndia(days[0]!, 0), fromIndia(days.at(-1)!, 24)),
    // Any work may come, so until it is chosen a time is free when one kind of work can be done.
    serviceId === undefined
      ? rows<{ id: number }>(db, sql`SELECT id FROM rental_service WHERE NOT is_take_home ORDER BY id`).then((all) => Promise.all(all.map(({ id }) => loadServiceNeeds(db, id))))
      : loadServiceNeeds(db, serviceId).then((one) => [one]),
    villageId === undefined ? null : villagePlace(db, villageId),
  ]);
  const place = village ?? search.calendar.depot;
  const free = (start: Date) => {
    for (const each of needs) {
      const job = jobAt(search, each, place, villageId, start, hours, earliest);
      if (job) return job;
    }
    return null;
  };
  for (const day of days) {
    result.days[day] = 0;
    for (let hour = WORK_DAY.start; hour + hours <= WORK_DAY.end; hour += 0.5) {
      const start = fromIndia(day, hour);
      if (start.getTime() < earliest) continue;
      const job = free(start);
      if (day === input.day) result.slots.push({ startsAt: start.toISOString(), job });
      if (!job) continue;
      result.days[day] += 1;
      if (day > input.day) result.next ??= job.startsAt;
    }
  }
  return result;
}
