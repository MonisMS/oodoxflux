// Checks booking several machines for one farmer in one step, through the real API.
//   npm run test:fleet        with the app running on a LOCAL database.
import { check, code, farmerIn, finish, nextDay, one, q, send, services } from "./test-help.mjs";

const times = (more) => send("GET", `/api/bookings/times?${new URLSearchParams(more)}`);
const ask = async (day, village, count, quantity, serviceId = services.tractor_rotavator) => {
  const who = await farmerIn(village);
  const found = await times({ serviceId, villageId: who.village, crop: "wheat", quantity, machines: count, day, month: day.slice(0, 7) });
  return { who, found: found.data, status: found.status, body: { farmerId: who.farmerId, fieldId: who.fieldId, serviceId, crop: "wheat", preferredDate: day, estimatedQuantity: quantity, machines: count } };
};
const withSlot = (body, found, job) => ({ ...body, slot: { startsAt: job.startsAt, hours: found.hours }, crews: job.crews.map(({ machineIds, operatorId }) => ({ machineIds, ...(operatorId === null ? {} : { operatorId }) })) });
const made = [];
const save = async (body) => {
  const result = await send("POST", "/api/bookings/desk", body);
  if (result.status === 200) made.push(...result.data.ids);
  return result;
};
const count = async (farmerId) => (await one("SELECT count(*)::int AS n FROM booking WHERE farmer_id = $1 AND status IN ('queued','scheduled')", [farmerId])).n;

const day = nextDay();
const three = await ask(day, "Rau", 3, 10);
const single = await times({ serviceId: services.tractor_rotavator, villageId: three.who.village, crop: "wheat", quantity: 10, day, month: day.slice(0, 7) });
check("three machines finish sooner than one", three.found.hours < single.data.hours, [three.found.hours, single.data.hours]);
const job = three.found.slots.find((slot) => slot.job).job;
check("each machine has its own tractor, rotavator and operator", job.crews.length === 3 && new Set(job.crews.flatMap((c) => c.machineIds)).size === 6 && new Set(job.crews.map((c) => c.operatorId)).size === 3, job.crews);
check("a crew is one tractor and one rotavator", job.crews.every((c) => c.machines.some((m) => m.startsWith("TR-")) && c.machines.some((m) => m.startsWith("RV-"))), job.crews);
const incomplete = await save(withSlot(three.body, three.found, { ...job, crews: job.crews.slice(0, 2) }));
check("a missing crew cannot silently change the agreed assignment", incomplete.status === 400 && code(incomplete) === "CHECK_FORM", incomplete.data);
const saved = await save(withSlot(three.body, three.found, job));
check("one step makes three bookings", saved.status === 200 && saved.data.ids.length === 3, saved.data);
const bookings = await q(`SELECT b.id::int, b.estimated_quantity::float8 AS size, b.status, b.booking_request_id AS request, b.queued_at::text AS at, os.operator_id::int AS operator,
  (SELECT array_agg(ms.machine_id ORDER BY ms.machine_id) FROM machine_schedule ms WHERE ms.booking_id = b.id AND NOT ms.is_cancelled) AS machines
  FROM booking b JOIN operator_schedule os ON os.booking_id = b.id AND NOT os.is_cancelled WHERE b.id = ANY($1) ORDER BY b.id`, [saved.data?.ids ?? []]);
check("the machines and operators are the ones staff saw", bookings.length === 3 && bookings.every((b, i) => b.operator === job.crews[i].operatorId && String(b.machines) === String([...job.crews[i].machineIds].sort((a, z) => a - z))), bookings);
check("they share the work, and nothing is lost in rounding", Math.abs(bookings.reduce((sum, b) => sum + b.size, 0) - 10) < 0.001, bookings.map((b) => b.size));
check("they answer one request and keep one place", new Set(bookings.map((b) => b.request)).size === 1 && new Set(bookings.map((b) => b.at)).size === 1, bookings);
const again = await save(withSlot(three.body, three.found, job));
check("saving it twice is refused", again.status === 409 && (await count(three.who.farmerId)) === 3, again.data);

const { most } = await one("SELECT least((SELECT count(*) FROM machine m JOIN machine_type t ON t.id = m.machine_type_id WHERE t.code = 'combine_harvester' AND m.status NOT IN ('retired','under_repair')), (SELECT count(*) FROM app_user WHERE role = 'operator' AND is_active))::int AS most");
const many = await ask(nextDay(), "Betma", most + 1, 6, services.combine_harvester);
check("no time is offered for more harvesters than we have", many.found.slots.every((slot) => !slot.job), many.found.slots[0]);
const refused = await save(many.body);
check("and the waiting list refuses them too", refused.status === 400 && code(refused) === "CHECK_FORM" && (await count(many.who.farmerId)) === 0, refused.data);
const all = await ask(nextDay(), "Betma", most, 6, services.combine_harvester);
const queued = await save(all.body);
check(`all ${most} harvesters can wait in the list`, queued.status === 200 && queued.data.ids.length === most && queued.data.queuePosition > 0, queued.data);

const rush = await ask(nextDay(), "Rau", 2, 4);
const free = rush.found.slots.find((slot) => slot.job).job;
const other = await ask(rush.body.preferredDate, "Rau", 1, 2);
await save({ ...withSlot(other.body, other.found, { ...free, crews: [free.crews[1]] }) });
const late = await save(withSlot(rush.body, rush.found, free));
check("when one of the two is taken meanwhile, neither is booked", late.status === 409 && (await count(rush.who.farmerId)) === 0, late.data);

const alone = await ask(nextDay(), "Rau", 1, 2);
const plain = { ...alone.body };
delete plain.machines;
const usual = await save(plain);
check("a booking without a number is still one booking", usual.status === 200 && usual.data.ids.length === 1, usual.data);

const tiny = await ask(nextDay(), "Rau", 3, 0.02);
check("a quantity too small to divide never offers a slot", tiny.status === 400 && tiny.found.error.fields.quantity === "fieldErrors.splitWork", tiny.found.error);
const beforeTiny = await count(tiny.who.farmerId);
const invalid = await save(tiny.body);
check("a share below one hundredth is refused before any booking", invalid.status === 400 && (await count(tiny.who.farmerId)) === beforeTiny, invalid.data);
const six = await ask(nextDay(), "Rau", 6, 0.09);
const divided = await save(six.body);
const parts = await q("SELECT estimated_quantity::float8 AS qty FROM booking WHERE id = ANY($1)", [divided.data.ids ?? []]);
check("nine hundredths split over six machines stays nine hundredths", parts.length === 6 && parts.filter(p => p.qty === 0.01).length === 3 && parts.filter(p => p.qty === 0.02).length === 3, divided.data);

for (const id of made) await send("POST", `/api/bookings/${id}/cancel`, { reason: "Made by the fleet test" });
check("everything made here is cancelled", (await one("SELECT count(*)::int AS n FROM booking WHERE id = ANY($1) AND status <> 'cancelled'", [made])).n === 0, made);

await finish();
