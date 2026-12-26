import "server-only";
import { rows, sql, type Db } from "../db";
import { AppError } from "../errors";
import { rainTotal, SOWING_RAIN_MM } from "../rain";
import { fromIndia, indiaDay } from "@/shared/dates";
import type { Suggest, Suggestion } from "@/shared/schemas/desk";
import { WORK_DAY } from "./bookings";
import { checkSlot, loadServiceNeeds, villagePlace } from "./calendar";
import { loadSearch, startingTimes } from "./replan";

const HALF_HOUR = 30 * 60_000;
const DAY = 86_400_000;
/** ASSUMPTION: like the plan for the waiting list, a time is looked for up to 5 days after the day asked for. */
const LATE_DAYS = 5;

/** The first time that a machine and an operator are both free. It only reads: approving checks everything again. */
export async function suggestTime(db: Db, input: Suggest): Promise<Suggestion> {
  const [service] = await rows<{ code: string; unit: string; speed: number | null; home: boolean }>(
    db,
    sql`SELECT code, billing_unit AS unit, engine_hours_per_acre::float8 AS speed, is_take_home AS home FROM rental_service WHERE id = ${input.serviceId}`,
  );
  if (!service) throw new AppError(404, "NOT_FOUND", "That service does not exist.", { serviceId: "Choose a service" });
  if (service.home) throw new AppError(400, "TOOLS_ARE_LENT", "Tools are handed out from the Tools screen, not scheduled.");
  // The same hours as the waiting list shows: steps of half an hour, 12 at most.
  const needed = service.unit === "acre" ? input.quantity * (service.speed ?? 1) : input.quantity;
  const hours = Math.min(Math.max(Math.ceil(needed * 2) / 2, 0.5), 12);
  const none = (why: "RAIN" | "NO_SLOT", rainMm: number | null = null): Suggestion => ({ hours, job: null, why, rainMm, rainNeeded: SOWING_RAIN_MM });

  if (service.code === "seed_drill" && input.crop === "soybean") {
    const mm = await rainTotal(db, input.villageId, indiaDay(new Date()));
    if (mm < SOWING_RAIN_MM) return none("RAIN", Math.round(mm));
  }
  const earliest = Date.now() + HALF_HOUR;
  const wanted = Math.max(fromIndia(input.preferredDate, WORK_DAY.start).getTime(), earliest, input.after ? Date.parse(input.after) : 0);
  const from = new Date(Math.ceil(wanted / HALF_HOUR) * HALF_HOUR);
  const until = new Date(from.getTime() + LATE_DAYS * DAY);
  const [search, needs, place] = await Promise.all([loadSearch(db, from, until), loadServiceNeeds(db, input.serviceId), villagePlace(db, input.villageId)]);
  const closed = search.wet.filter((wet) => wet.village_id === input.villageId).map((wet) => [Date.parse(wet.starts_at), Date.parse(wet.ends_at)] as const);
  for (const start of startingTimes(from, hours, until.getTime())) {
    const end = start.getTime() + hours * 3_600_000;
    if (closed.some(([wetFrom, wetTo]) => start.getTime() < wetTo && end > wetFrom)) continue;
    const { pick } = checkSlot(search.calendar, needs, place, start, hours);
    // The drive must also fit in the day: nobody sets off at 4 in the morning.
    if (!pick || pick.departure < earliest || pick.departure < fromIndia(indiaDay(pick.departure), WORK_DAY.start).getTime()) continue;
    return {
      hours, why: null, rainMm: null, rainNeeded: SOWING_RAIN_MM,
      job: {
        startsAt: start.toISOString(),
        machineIds: pick.machines.map((machine) => machine.machineId),
        machines: pick.machines.map((machine) => machine.code),
        operatorId: pick.operatorId,
        operator: search.calendar.operators.find((operator) => operator.id === pick.operatorId)?.name ?? null,
        travelMinutes: Math.max(0, ...pick.machines.map((machine) => machine.travelMinutes)),
      },
    };
  }
  return none("NO_SLOT");
}
