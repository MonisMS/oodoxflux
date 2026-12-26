import "server-only";
import { rows, sql, type Db } from "../db";
import { fromIndia, indiaDay } from "@/shared/dates";
import type { SowingVillage, WhatIfChoice, WhatIfInput, WhatIfResult } from "@/shared/schemas/rain";
import { WORK_DAY } from "./bookings";
import { addToCalendar, checkSlot, loadServiceNeeds, type Calendar } from "./calendar";
import { machineJobs } from "./plan";
import { freeTimes, loadSearch, startingTimes } from "./replan";
import type { Place } from "./travel";

// "What if it rains tomorrow?" plans everyone who waits to sow soybean as if their village had its 100 mm. It uses the
// planner's own search on a copy of the calendar in memory: it only reads, so there is no lock and nothing to undo.

const DAY = 86_400_000;
/** Farmers want the drill within this many days. The rain day itself is too wet, so the days start after it. */
const SOWING_DAYS = 5;
/** ASSUMPTION: two more hours a day are one earlier and one later. */
const LONG_DAY = { start: WORK_DAY.start - 1, end: WORK_DAY.end + 1 };

async function sowingJobs(db: Db) {
  const [service] = await rows<{ id: number }>(db, sql`SELECT id FROM rental_service WHERE code = 'seed_drill'`);
  return { serviceId: service!.id, jobs: (await machineJobs(db, service!.id)).filter((job) => job.crop === "soybean") };
}

export async function sowingVillages(db: Db): Promise<SowingVillage[]> {
  const villages = new Map<number, SowingVillage>();
  for (const { villageId, villageName, villageNameHi } of (await sowingJobs(db)).jobs)
    villages.set(villageId, { villageId, villageName, villageNameHi, waiting: (villages.get(villageId)?.waiting ?? 0) + 1 });
  return [...villages.values()].sort((a, b) => a.villageName.localeCompare(b.villageName));
}

export async function rainWhatIf(db: Db, { villageIds, rainDay }: WhatIfInput): Promise<WhatIfResult> {
  const firstDay = indiaDay(fromIndia(rainDay, 24));
  const dayStart = fromIndia(firstDay, 0);
  const until = new Date(dayStart.getTime() + SOWING_DAYS * DAY);
  const { serviceId, jobs: waiting } = await sowingJobs(db);
  const [service, search, places, types] = await Promise.all([
    loadServiceNeeds(db, serviceId),
    loadSearch(db, dayStart, until),
    rows<Place & { id: number } & Record<string, unknown>>(db, sql`SELECT id, latitude::float8 AS latitude, longitude::float8 AS longitude FROM village`),
    rows<{ id: number; code: string }>(db, sql`SELECT id, code FROM machine_type WHERE code IN ('seed_drill', 'tractor')`),
  ]);
  const typeId = (code: string) => types.find((type) => type.code === code)!.id;
  const drill = typeId("seed_drill");
  // The day each farmer asked for does not matter here: once it rains, everyone wants to sow.
  const jobs = waiting
    .filter((job) => villageIds.includes(job.villageId))
    .map((row) => ({ row, place: places.find((place) => place.id === row.villageId)!, village_id: row.villageId, hours: Math.max(row.suggestedHours!, 0.5), machine_ids: [], operator_id: null }));

  function run(calendar: Calendar, workDay = WORK_DAY) {
    const from = fromIndia(firstDay, workDay.start);
    return jobs.map((job) => {
      const mayLeave = (departure: number) => departure >= from.getTime() && departure >= fromIndia(indiaDay(departure), workDay.start).getTime();
      const [found] = freeTimes({ ...search, calendar }, service, job.place, job, from, mayLeave, workDay);
      if (!found) return null;
      addToCalendar(calendar, job.place, found.start, job.hours, found.pick);
      return {
        startsAt: found.start.toISOString(), machines: found.pick.machines.map((machine) => machine.code),
        operator: calendar.operators.find((operator) => operator.id === found.pick.operatorId)?.name ?? null,
      };
    });
  }
  // An operator's block without a place is leave.
  const away = (block: Calendar["operators"][number]["blocks"][number]) => block.place === null && block.start < until.getTime() && block.end > dayStart.getTime();
  const changed = ({ leave = false, rent = false }) => {
    const calendar = structuredClone(search.calendar);
    if (leave) for (const operator of calendar.operators) operator.blocks = operator.blocks.filter((block) => !away(block));
    // Only the drill is rented. One of our own tractors must be free to pull it, and an operator to drive.
    if (rent) calendar.machines.push({ id: -1, code: "SD-RENT", typeId: drill, hoursLeft: null, hoursToService: null, underRepair: false, blocks: [] });
    return calendar;
  };

  const today = changed({});
  const plan = run(today);
  const served = (list: typeof plan) => list.filter((job) => job !== null).length;
  const missed = jobs.filter((_, i) => plan[i] === null);

  // What was missing at each time the farmers who miss out could have had.
  const missing = { drill: 0, tractor: 0, operator: 0 };
  for (const job of missed)
    for (const start of startingTimes(fromIndia(firstDay, WORK_DAY.start), job.hours, until.getTime())) {
      const { needs, operators } = checkSlot(today, service, job.place, start, job.hours);
      service.machines.forEach((need, i) => {
        if (needs[i]!.options.length < need.quantity) missing[need.typeId === drill ? "drill" : "tractor"] += 1;
      });
      if (operators.length === 0) missing.operator += 1;
    }
  const [most] = (["drill", "tractor", "operator"] as const).toSorted((a, b) => missing[b] - missing[a]);

  // The easiest to arrange first, so the best is the smallest step when two serve the same number.
  const choices: WhatIfResult["choices"] =
    missed.length === 0
      ? []
      : [
          { choice: "hours", served: served(run(changed({}), LONG_DAY)) },
          { choice: "leave", served: served(run(changed({ leave: true }))) },
          { choice: "drill", served: served(run(changed({ rent: true }))) },
          { choice: "all", served: served(run(changed({ leave: true, rent: true }), LONG_DAY)) },
        ];
  let best: WhatIfChoice | null = null;
  let mostServed = served(plan);
  for (const each of choices)
    if (each.choice !== "all" && each.served > mostServed) [best, mostServed] = [each.choice, each.served];

  const { operators } = search.calendar;
  const machines = search.calendar.machines.filter((machine) => !machine.underRepair);
  return {
    firstDay,
    lastDay: indiaDay(until.getTime() - 1),
    rows: jobs.map(({ row, hours }, i) => ({
      bookingId: row.bookingId, position: row.position, farmerName: row.farmerName, farmerPhone: row.farmerPhone,
      villageName: row.villageName, villageNameHi: row.villageNameHi, hours, job: plan[i]!,
    })),
    choices,
    best,
    short: most && missing[most] > 0 ? most : null,
    have: {
      drills: machines.filter((machine) => machine.typeId === drill).length,
      tractors: machines.filter((machine) => machine.typeId === typeId("tractor")).length,
      operators: operators.length,
      onLeave: operators.filter((operator) => operator.blocks.some(away)).map((operator) => operator.name),
    },
  };
}
