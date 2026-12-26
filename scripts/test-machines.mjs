// Checks service by engine hours, repairs and spare parts through the real API.
//   npm run test:machines        with the app running on a LOCAL database. It adds rows: run npm run db:reset after it.
import { book, check, code, finish, machine, nextDay, one, operatorCookie, q, send, services, slot, time } from "./test-help.mjs";

const board = async () => (await send("GET", "/api/machines")).data;
const row = async (name) => (await board()).machines.find((m) => m.code === name);
const part = async (no) => (await board()).parts.find((p) => p.partNo === no);
const ago = (hours) => new Date(Date.now() - hours * 3_600_000).toISOString();
const [ch1, tr1, sd5, tr4] = [await machine("CH-01"), await machine("TR-01"), await machine("SD-05"), await machine("TR-04")];
const combine = (day) => book(day, "Rau", { serviceId: services.combine_harvester, ...slot(day, 8, 2, { machineIds: [ch1] }) });

const start = await board();
check("CH-01 is 80 hours overdue, as in the problem statement, and first after the broken ones", start.machines.filter((m) => m.status !== "under_repair")[0].code === "CH-01" && start.machines.find((m) => m.code === "CH-01").hoursLeft === -80);
check("a seed drill has no engine hours", start.machines.find((m) => m.code === "SD-01").interval === null);
const all = [["GET", "/api/machines"], ["POST", `/api/machines/${ch1}/service`], ["POST", `/api/machines/${ch1}/service-plan`], ["DELETE", `/api/machines/${ch1}/service-plan`], ["POST", "/api/parts"], ["POST", "/api/parts/1/buy"], ["POST", "/api/parts/1/count"]];
const refused = await Promise.all(all.flatMap(([m, p]) => [send(m, p, m === "GET" ? undefined : {}, operatorCookie), send(m, p, m === "GET" ? undefined : {}, "")]));
check("operators and visitors are refused", refused.every((r, i) => r.status === (i % 2 ? 401 : 403)), refused.map((r) => r.status));

// ---------- Service ----------
const day = nextDay();
const early = await combine(day);
check("an overdue harvester cannot be booked", early.status === 409, early.data);
const plan = (id, at, hours = 5) => send("POST", `/api/machines/${id}/service-plan`, { startsAt: at, hours });
check("a service cannot be planned in the past", (await plan(ch1, ago(2))).data.error.fields.startsAt);
await plan(ch1, time(day, 8));
await plan(ch1, time(day, 12));
const plans = () => q("SELECT starts_at FROM machine_schedule WHERE machine_id = $1 AND kind = 'service' AND NOT is_cancelled AND starts_at > now()", [ch1]);
check("a new plan replaces the old one", (await plans()).length === 1 && (await row("CH-01")).plan !== null);
const busy = nextDay();
const job = await book(busy, "Rau", slot(busy, 8, 2));
const used = (await one("SELECT machine_id FROM machine_schedule WHERE booking_id = $1 AND NOT is_cancelled ORDER BY machine_id LIMIT 1", [job.data.id])).machine_id;
check("a service cannot take a farmer's slot", code(await plan(used, time(busy, 9), 1)) === "SLOT_NOT_FREE");

const done = (id, more = {}) => send("POST", `/api/machines/${id}/service`, { startsAt: ago(3), hours: 2, meter: 900, labourCost: 1500, ...more });
check("a reading above the meter is refused", (await done(ch1, { meter: 901 })).data.error.fields.meter);
check("a service that is still running is refused", (await done(ch1, { startsAt: ago(1), hours: 5 })).data.error.fields.startsAt);
const filter = await part("CH-OF-01");
check("more parts than in the store are refused, and nothing is saved", code(await done(ch1, { parts: [{ partId: filter.id, quantity: 3 }] })) === "NOT_ENOUGH_PARTS" && (await row("CH-01")).hoursLeft === -80);
const twice = await Promise.all([1, 2].map(() => done(ch1, { parts: [{ partId: filter.id, quantity: 1 }] })));
check("two taps save one service", twice.map((r) => r.status).sort().join() === "200,409" && code(twice.find((r) => r.status === 409)) === "SERVICE_SAVED", twice.map((r) => r.data));
const after = await row("CH-01");
check("the service gives 250 hours again and clears the plan", after.hoursLeft === 250 && after.plan === null && (await plans()).length === 0, after);
check("one filter was used", (await part("CH-OF-01")).onHand === filter.onHand - 1);
check("the harvester can be booked now", (await combine(day)).status === 200);
const cost = await one("SELECT e.labour_cost::float8 labour, sum(-m.quantity * m.unit_cost)::float8 parts FROM maintenance_event e JOIN spare_part_movement m ON m.maintenance_event_id = e.id WHERE e.machine_id = $1 GROUP BY e.id ORDER BY e.id DESC LIMIT 1", [ch1]);
check("labour and parts are kept as the machine's cost", cost.labour === 1500 && cost.parts === 900, cost);

// ---------- Repairs ----------
check("SD-05 is under repair, with the reason", (await board()).machines[0].code === "SD-05" && (await row("SD-05")).problem?.note.length > 0, await row("SD-05"));
const tube = await part("SD-TUBE-01");
const fixed = await send("POST", `/api/machines/${sd5}/repaired`, { note: "New tubes", labourCost: 400, parts: [{ partId: tube.id, quantity: 2 }] });
const left = await one("SELECT (SELECT count(*)::int FROM maintenance_event WHERE machine_id = $1 AND resolved_at IS NULL) open, (SELECT count(*)::int FROM machine_schedule WHERE machine_id = $1 AND kind = 'breakdown' AND NOT is_cancelled AND ends_at > now()) blocks", [sd5]);
check("repaired: back to work, calendar free, parts taken", fixed.status === 200 && (await row("SD-05")).status === "available" && left.open === 0 && left.blocks === 0 && (await part("SD-TUBE-01")).onHand === tube.onHand - 2, [fixed.data, left]);
check("a machine that is not broken cannot be repaired", code(await send("POST", `/api/machines/${sd5}/repaired`)) === "NOT_BROKEN");
await q("UPDATE machine SET status = 'under_repair' WHERE id = $1", [tr4]);
check("the Repaired button without any details still works", (await send("POST", `/api/machines/${tr4}/repaired`)).status === 200 && (await row("TR-04")).status === "available");

// ---------- Parts ----------
const belt = await part("CH-BELT-TD");
check("the snapped belt is not in the store and is on the list to buy", belt.onHand === 0 && belt.low && belt.toBuy === 2, belt);
const key = crypto.randomUUID();
const buy = (id, quantity, unitCost, k = crypto.randomUUID()) => send("POST", `/api/parts/${id}/buy`, { quantity, unitCost, key: k });
await Promise.all([buy(belt.id, 2, 4000, key), buy(belt.id, 2, 4000, key)]);
const stocked = await part("CH-BELT-TD");
check("two taps buy once, and the new price is kept", stocked.onHand === 2 && stocked.unitCost === "4000.00" && !stocked.low, stocked);
await q("UPDATE machine SET status = 'under_repair' WHERE id = ANY($1)", [[tr1, tr4]]);
const both = await Promise.all([tr1, tr4].map((id) => send("POST", `/api/machines/${id}/repaired`, { parts: [{ partId: belt.id, quantity: 2 }] })));
check("two repairs cannot both take the last belts", both.map((r) => r.status).sort().join() === "200,409" && (await part("CH-BELT-TD")).onHand === 0, both.map((r) => r.data));
check("using the last one brings the warning back", (await part("CH-BELT-TD")).low);
await send("POST", `/api/parts/${belt.id}/count`, { onHand: 5 });
await send("POST", `/api/parts/${belt.id}/count`, { onHand: 5 });
check("the count can be corrected", (await part("CH-BELT-TD")).onHand === 5 && (await q("SELECT 1 FROM spare_part_movement WHERE spare_part_id = $1 AND kind = 'adjustment'", [belt.id])).length === 1);
const fresh = { partNo: "sr-belt-9", name: "Reaper belt", machineTypeId: 5, reorderLevel: 2, unitCost: 700 };
const made = await send("POST", "/api/parts", fresh);
const now = await board();
check("a new part starts at 0 and joins the list to buy", made.status === 200 && now.parts.find((p) => p.partNo === "SR-BELT-9").toBuy === 4);
check("the total is the sum of the list", Number(now.buyTotal) === now.parts.reduce((sum, p) => sum + Number(p.cost), 0), now.buyTotal);
check("the same part number is refused", code(await send("POST", "/api/parts", fresh)) === "PART_EXISTS");
await finish();
