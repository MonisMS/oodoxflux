// Checks bugs that were found by reading the code, through the real API.
//   npm run test:fixes        with the app running on a LOCAL database. It adds rows: run npm run db:reset after it.
import { book, check, code, farmerIn, finish, nextDay, one, operatorCookie, q, send, services, time } from "./test-help.mjs";

const owner = (await send("POST", "/api/auth/login", { phone: "9000000020", pin: process.env.DEMO_PIN || "1234" }, "")).headers.getSetCookie()[0].split(";")[0];
const day = (n) => new Date(Date.now() + 5.5 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);
const setPrice = (more) => send("POST", "/api/rates", { groupId: "", ...more }, owner);

// 1. A UPI payment typed for the wrong amount
const { farmerId } = await farmerIn("Rau");
const pay = (amount, reference) => send("POST", "/api/payments", { farmerId, amount, method: "upi", reference, key: crypto.randomUUID() });
const number = `TEST${Date.now()}`;
const wrong = await pay("50000", number);
check("the same UPI number cannot be saved twice", code(await pay("50000", number)) === "UPI_ALREADY_SAVED");
await send("POST", `/api/payments/${wrong.data.id}/cancel`, { reason: "typed 50000 for 5000" });
const right = await pay("5000", number);
check("after cancelling a wrong payment, the right one is saved with its real number", right.status === 200, right.data);
check("and that number is used up again", code(await pay("5000", number)) === "UPI_ALREADY_SAVED");
await q("INSERT INTO payment (farmer_id, amount, method, reference, received_by) SELECT $1, 10, 'upi', $2, id FROM app_user WHERE phone = '9000000020'", [farmerId, `pay_${number}`]);
const online = await one("SELECT id FROM payment WHERE reference = $1", [`pay_${number}`]);
await send("POST", `/api/payments/${online.id}/cancel`, { reason: "refunded to them" });
check("an online payment keeps its number, so it is never saved twice", (await one("SELECT reference FROM payment WHERE id = $1", [online.id])).reference === `pay_${number}`);

// 2. A price typed wrong today
const serviceId = services.combine_harvester;
await q("DELETE FROM rate_card WHERE rental_service_id = $1 AND farmer_group_id IS NULL AND valid_from > current_date", [serviceId]);
const typo = await setPrice({ serviceId, rate: 12000, from: day(0) });
const fixed = await setPrice({ serviceId, rate: 1200, from: day(0) });
check("a price typed wrong today is corrected today", typo.status === 200 && fixed.status === 200 && fixed.data.id === typo.data.id, [typo.data, fixed.data]);
check("bookings now get the right price", (await send("GET", `/api/bookings/price?serviceId=${serviceId}&day=${day(0)}`)).data.rate === "1200.00");

// 3. A stopped group price stays stopped
const group = await one("SELECT g.id FROM farmer_group g WHERE NOT EXISTS (SELECT 1 FROM rate_card r WHERE r.farmer_group_id = g.id AND r.rental_service_id = $1) ORDER BY g.id LIMIT 1", [serviceId]);
const running = await setPrice({ serviceId, groupId: group.id, rate: 900, from: day(0) });
await send("POST", `/api/rates/${running.data.id}/stop`, {}, owner);
const planned = await setPrice({ serviceId, groupId: group.id, rate: 950, from: day(1) });
await send("DELETE", `/api/rates/${planned.data.id}`, undefined, owner);
check("removing a planned group price does not bring back a stopped one", planned.status === 200 && (await one("SELECT valid_to FROM rate_card WHERE id = $1", [running.data.id])).valid_to !== null, planned.data);

// 4. A new phone number goes to the open request too
const caller = await farmerIn("Rau");
const old = (await one("SELECT phone FROM farmer WHERE id = $1", [caller.farmerId])).phone;
const asked = await send("POST", "/api/requests", { channel: "call", callerPhone: old, rentalServiceId: services.tractor_rotavator });
const fresh = `61${String(Date.now()).slice(-8)}`;
const changed = await send("PATCH", `/api/farmers/${caller.farmerId}`, { phone: fresh });
check("an open request follows the farmer's new number", changed.status === 200 && (await one("SELECT caller_phone FROM booking_request WHERE farmer_id = $1 ORDER BY id DESC LIMIT 1", [caller.farmerId]))?.caller_phone === fresh, [changed.data, asked.data]);

// 5. A job started before its time
const on = nextDay();
const job = await book(on, "Rau", { slot: { startsAt: time(on, 14), hours: 3 } });
const [crew] = await q("SELECT ms.machine_id::int AS machine, os.operator_id::int AS operator, m.engine_hours FROM machine_schedule ms JOIN operator_schedule os ON os.booking_id = ms.booking_id JOIN machine m ON m.id = ms.machine_id WHERE ms.booking_id = $1 AND m.code LIKE 'TR-%'", [job.data.id]);
await q("INSERT INTO job_card (booking_id, machine_id, operator_id, started_at, hour_meter_start) VALUES ($1, $2, $3, now(), $4)", [job.data.id, crew.machine, crew.operator, crew.engine_hours]);
await q("UPDATE booking SET status = 'in_progress' WHERE id = $1", [job.data.id]);
const soon = new Date(Math.ceil((Date.now() + 90 * 60_000) / 1_800_000) * 1_800_000).toISOString();
const free = await send("GET", `/api/availability?${new URLSearchParams({ serviceId: services.tractor_rotavator, villageId: (await one("SELECT id FROM village WHERE name = 'Rau'")).id, startsAt: soon, hours: 1 })}`);
check("the machine and operator of a job started early are not offered now", free.status === 200 && free.data.needs.every((n) => n.options.length > 0) && free.data.operators.length > 0 && !JSON.stringify(free.data.needs.map((n) => n.options)).includes(`"machineId":${crew.machine},`) && !free.data.operators.some((o) => o.operatorId === crew.operator), free.data?.operators);
await q("UPDATE job_card SET started_at = now() - interval '1 hour', ended_at = now(), hour_meter_end = hour_meter_start WHERE booking_id = $1", [job.data.id]);

// 6. A damaged tool with no amount typed
const kind = "battery_sprayer";
const renter = await farmerIn("Rau");
const hire = await send("POST", "/api/bookings", { farmerId: renter.farmerId, serviceId: services.small_tools, toolKind: kind, preferredDate: day(0), estimatedQuantity: 1 });
await q("UPDATE booking SET queued_at = '2020-01-01' WHERE id = $1", [hire.data.id]);
const tool = await one("SELECT t.id FROM tool t WHERE t.kind = $1 AND t.is_active AND t.condition IN ('good', 'worn') AND NOT EXISTS (SELECT 1 FROM tool_checkout c WHERE c.tool_id = t.id AND c.returned_at IS NULL) LIMIT 1", [kind]);
const lent = await send("POST", "/api/tools", { bookingId: hire.data.id, toolId: tool?.id, days: 1, condition: "good", method: "cash" });
const back = (body) => send("POST", `/api/tool-checkouts/${lent.data.id}/return`, { condition: "damaged", damageNote: "Cracked tank", method: "cash", ...body });
const empty = await back({});
check("a damaged tool is not taken back until the amount is typed", empty.status === 400 && empty.data.error.fields.damageCharge === "tools.errors.damage", [hire.data, lent.data, empty.data]);
check("0 is allowed when it is typed", (await back({ damageCharge: 0 })).status === 200);

// 7. A group with two open requests
const village = (await one("SELECT id FROM village WHERE name = 'Rau'")).id;
const families = (await send("POST", "/api/groups", { name: `Two asks ${Date.now()}`, villageId: village })).data;
const askFor = async (service, ago) => (await one("INSERT INTO booking_request (channel, caller_phone, farmer_group_id, rental_service_id, received_at) VALUES ('group', '9812345678', $1, $2, now() - $3::interval) RETURNING id, received_at", [families.id, service, ago]));
const [older, newer, unsure] = [await askFor(services.tractor_rotavator, "3 days"), await askFor(services.tractor_rotavator, "1 day"), await askFor(null, "5 days")];
const statusOf = async (id) => (await one("SELECT status FROM booking_request WHERE id = $1", [id])).status;
const bookFor = async (more) => { const member = await farmerIn("Rau"); return send("POST", `/api/groups/${families.id}/book`, { serviceId: services.tractor_rotavator, preferredDate: nextDay(), rows: [{ farmerId: member.farmerId, fieldId: member.fieldId, crop: "wheat", estimatedQuantity: 2 }], ...more }); };
const first = await bookFor({ requestId: newer.id });
check("booking one group request leaves the group's others open", first.status < 300 && [await statusOf(newer.id), await statusOf(older.id), await statusOf(unsure.id)].join() === "booked,new,new", first.data);
check("and keeps the place of that request", +(await one("SELECT queued_at FROM booking WHERE id = $1", [first.data.bookings[0].bookingId])).queued_at === +newer.received_at);
await bookFor({});
check("with none chosen, the oldest for that service is answered", [await statusOf(older.id), await statusOf(unsure.id)].join() === "booked,new");

// 8. A field size typed wrong
const owns = await farmerIn("Rau");
const size = (body, farmer = owns.farmerId) => send("PATCH", `/api/farmers/${farmer}/fields/${owns.fieldId}`, body);
const was = (await one("SELECT area_acres FROM field WHERE id = $1", [owns.fieldId])).area_acres;
const perAcre = (await one("SELECT id FROM rental_service WHERE billing_unit = 'acre' ORDER BY id LIMIT 1")).id;
const waits = async (acres) => (await send("POST", "/api/bookings", { farmerId: owns.farmerId, serviceId: perAcre, fieldId: owns.fieldId, crop: "wheat", preferredDate: nextDay(), estimatedQuantity: acres })).data;
const whole = await waits(Number(was));
const part = await waits(Number(was) / 2);
const resized = await size({ enteredArea: "7.5", enteredUnit: "acre" });
check("a field size is corrected", resized.status === 200 && Number(resized.data.areaAcres) === 7.5, resized.data);
const acres = async (id) => Number((await one("SELECT estimated_quantity FROM booking WHERE id = $1", [id])).estimated_quantity);
check("a waiting job for the whole field follows, one for a part does not", (await acres(whole.id)) === 7.5 && (await acres(part.id)) === Number(was) / 2, [whole, part]);
const bigha = await size({ enteredArea: "4", enteredUnit: "bigha" });
check("bigha is turned into acres with the district's size", bigha.status === 200 && Number(bigha.data.areaAcres) > 0 && Number(bigha.data.areaAcres) < 4 && bigha.data.enteredUnit === "bigha", bigha.data);
check("no size, too big, or another farmer's field is refused", [(await size({ enteredArea: "0", enteredUnit: "acre" })).status, (await size({ enteredArea: "501", enteredUnit: "acre" })).status, (await size({ enteredArea: "2", enteredUnit: "acre" }, renter.farmerId)).status].join() === "400,400,404");
check("an operator cannot change it", (await send("PATCH", `/api/farmers/${owns.farmerId}/fields/${owns.fieldId}`, { enteredArea: "2", enteredUnit: "acre" }, operatorCookie)).status === 403);
await finish();
