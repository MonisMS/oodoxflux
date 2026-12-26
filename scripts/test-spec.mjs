// Checks the parts of the problem statement that no other script checks, scene by scene, through the real API.
//   npm run test:spec        with the app running on a LOCAL database. It adds rows: run npm run db:reset after it.
// Lines in "quotes" come from the problem statement. Expected amounts are worked out from its prices, by hand.
import { createHmac } from "node:crypto";
import { base, book, check, code, finish, machine, nextDay, one, operatorCookie, operators, q, send, services, slot, time } from "./test-help.mjs";

const login = async (phone) => (await send("POST", "/api/auth/login", { phone, pin: process.env.DEMO_PIN || "1234" }, "")).headers.getSetCookie()[0].split(";")[0];
const owner = await login("9000000020");
const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const plus = (day, days) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
const is = (r, status, wanted) => r.status === status && code(r) === wanted;
const hindi = (text) => /[\u0900-\u097F]/.test(text ?? "");
const paise = (value) => Math.round(Number(value) * 100);
const village = async (name) => one("SELECT v.id, v.district_id AS district FROM village v WHERE v.name = $1", [name]);
const [rau, mhow] = [await village("Rau"), await village("Mhow")];

// Phone numbers nobody has yet.
let phones = 6100000000 + (Date.now() % 90_000_000);
const newPhone = () => String(phones++);
let names = 0;
const newFarmer = async (more = {}) => send("POST", "/api/farmers", { fullName: `Spec Farmer ${++names}`, phone: newPhone(), villageId: rau.id, ...more });
const addField = (farmerId, more = {}) => send("POST", `/api/farmers/${farmerId}/fields`, { villageId: rau.id, label: "Near the canal", enteredArea: "4", enteredUnit: "acre", ...more });
/** A new farmer with one field of 4 acres. */
const farmerWithField = async (more = {}) => {
  const farmer = (await newFarmer(more)).data;
  const field = (await addField(farmer.id)).data;
  return { farmerId: farmer.id, fieldId: field.id, phone: farmer.phone };
};
const messagesTo = (phone) => q("SELECT id::int, body, template_code AS template, status, dedupe_key AS key FROM notification_outbox WHERE to_phone = $1 ORDER BY id", [phone]);
const pending = async (phone) => (await send("GET", "/api/messages")).data.filter((m) => m.phone === phone);
const linkOf = async (farmerId) => {
  const { v } = await one("SELECT link_version AS v FROM farmer WHERE id = $1", [farmerId]);
  return `${farmerId}-${v}-${createHmac("sha256", process.env.SESSION_SECRET).update(`farmer-link:${farmerId}:${v}`).digest("base64url").slice(0, 22)}`;
};
const page = async (path, cookie = "") => {
  const response = await fetch(base + path, { headers: { cookie }, redirect: "manual" });
  return { status: response.status, to: response.headers.get("location"), text: await response.text() };
};

// =====================================================================
// 1. Calls before the monsoon
// =====================================================================
const log = (phone, more = {}, as) => send("POST", "/api/requests", { channel: "missed_call", callerPhone: phone, ...more }, as);
const waiting = async (phone) => (await send("GET", "/api/requests?status=new")).data.items.filter((r) => r.callerPhone === phone);

// "No request should be lost, even a missed call"
{
  const phone = newPhone();
  const called = await log(phone);
  check("a missed call from a new number is saved with only the number", called.status === 201 && called.data.request.status === "new" && called.data.request.farmerId === null, called.data);
  check("it waits in the list until someone calls back", (await waiting(phone)).length === 1);
  const taps = await Promise.all([log(phone), log(phone), log(phone)]);
  check("three more missed calls stay one request", taps.every((r) => r.status === 200 && r.data.merged) && (await waiting(phone)).length === 1, taps.map((r) => r.data));

  const twoPhones = newPhone();
  await Promise.all([1, 2, 3, 4].map(() => log(twoPhones)));
  check("four taps at the same moment save one request", (await waiting(twoPhones)).length === 1);
}
{
  const phone = newPhone();
  const early = new Date(Date.now() - 3 * 3_600_000).toISOString();
  await log(phone, { note: "Rotavator" });
  await log(phone, { calledAt: early });
  const [row] = await waiting(phone);
  check("the first call's time counts, and the note is kept", Math.abs(Date.parse(row.receivedAt) - Date.parse(early)) < 1000 && row.note === "Rotavator", row);
}
{
  const phone = newPhone();
  await log(phone, { channel: "call", rentalServiceId: services.tractor_rotavator, note: "12 bigha" });
  await log(phone, { channel: "call", rentalServiceId: services.seed_drill, note: "soybean" });
  const rows = await waiting(phone);
  check("a call for another machine is a second request, not swallowed by the first", rows.length === 2 && new Set(rows.map((r) => r.rentalServiceId)).size === 2, rows);
}
{
  const bad = await Promise.all([
    log("12345"), log(newPhone(), { calledAt: new Date(Date.now() + 3_600_000).toISOString() }), log(newPhone(), { calledAt: new Date(Date.now() - 8 * 86_400_000).toISOString() }),
    log(newPhone(), { rentalServiceId: 9999 }), log(newPhone(), { channel: "system_followup" }),
  ]);
  check("a wrong number, a future or old call, an unknown machine and a made-up channel are refused", bad.every((r) => r.status === 400 && Object.keys(r.data.error.fields).length > 0), bad.map((r) => [r.status, r.data]));
  check("an operator or a visitor cannot log or read requests", (await log(newPhone(), {}, operatorCookie)).status === 403 && (await log(newPhone(), {}, "")).status === 401 && (await send("GET", "/api/requests", undefined, operatorCookie)).status === 403);
}
// "sends a WhatsApp voice note asking for a seed drill"
const note = async (id, bytes, as) => {
  const form = new FormData();
  form.set("audio", new File([bytes], "note.ogg", { type: "audio/ogg" }));
  const headers = { cookie: as ?? staffCookie };
  const response = await fetch(`${base}/api/requests/${id}/voice-note`, { method: "POST", headers, body: form });
  return { status: response.status, data: await response.json().catch(() => null) };
};
const staffCookie = await login("9000000021");
const ogg = (n) => Uint8Array.from([0x4f, 0x67, 0x67, 0x53, 0, 2, n, n, n, n]);
const listen = async (id, as = staffCookie) => {
  const response = await fetch(`${base}/api/requests/${id}/voice-note`, { headers: { cookie: as } });
  return { status: response.status, bytes: Buffer.from(await response.arrayBuffer()) };
};
{
  const phone = newPhone();
  const first = (await log(phone, { channel: "whatsapp_voice" })).data.request.id;
  check("a voice note is saved with the request and plays back the same", (await note(first, ogg(1))).status === 200 && (await listen(first)).bytes.equals(Buffer.from(ogg(1))));
  check("a file that is not a sound is refused", (await note(first, new TextEncoder().encode("<script>"))).status === 400);
  check("only the office can hear it", (await listen(first, operatorCookie)).status === 403 && (await listen(first, "")).status === 401);
  const second = (await log(phone, { channel: "whatsapp_voice" })).data.request.id;
  await note(second, ogg(2));
  const kept = await Promise.all((await waiting(phone)).filter((r) => r.hasVoiceNote).map(async (r) => (await listen(r.id)).bytes[6]));
  check("a second voice note does not wipe out the first", kept.sort().join() === "1,2", kept);
}
// Calling back, and saying no.
{
  const phone = newPhone();
  const id = (await log(phone)).data.request.id;
  const callBack = (body) => send("POST", `/api/requests/${id}/call-back`, body);
  check("calling back a new number asks for the name and village", is(await callBack({}), 400, "FARMER_NEEDED"));
  const both = await Promise.all([1, 2].map(() => callBack({ fullName: "Kamla Bai", villageId: rau.id })));
  check("two staff calling back at once save one farmer", both.map((r) => r.status).sort().join() === "200,409" && (await q("SELECT 1 FROM farmer WHERE phone = $1", [phone])).length === 1, both.map((r) => r.data));
  const farmerId = both.find((r) => r.status === 200).data.farmerId;
  const field = (await addField(farmerId)).data;
  await q("UPDATE booking_request SET received_at = now() - interval '2 days' WHERE id = $1", [id]);
  const made = await book(nextDay(), "Rau", { requestId: id }, { farmerId, fieldId: field.id });
  const saved = await one("SELECT b.queued_at < now() - interval '47 hours' AS early, r.status FROM booking b JOIN booking_request r ON r.id = b.booking_request_id WHERE b.id = $1", [made.data.id]);
  check("the booking closes the request and keeps the time of the first call in the queue", saved.early && saved.status === "booked", saved);
  check("one call cannot become two bookings", is(await book(nextDay(), "Rau", { requestId: id }, { farmerId, fieldId: field.id }), 409, "REQUEST_HANDLED"));
  check("a booked request cannot be declined", is(await send("POST", `/api/requests/${id}/decline`, { note: "Too late" }), 409, "REQUEST_HANDLED"));
  const again = await log(phone);
  check("the next call after that is a new request", again.status === 201 && again.data.request.farmerName === "Kamla Bai", again.data);
  const no = `/api/requests/${again.data.request.id}/decline`;
  check("saying no needs a reason", (await send("POST", no, { note: "" })).status === 400);
  const declined = await send("POST", no, { note: "No sprayer on that day" });
  check("a declined request stays on record with its reason", declined.data.status === "declined" && declined.data.note.includes("No sprayer on that day"), declined.data);
}
// How a call ended, and taking it back.
{
  const phone = newPhone();
  const id = (await log(phone)).data.request.id;
  const step = (path, body) => send("POST", `/api/requests/${id}/${path}`, body);
  const find = async (status) => (await send("GET", `/api/requests?status=${status}&search=${phone.slice(2)}`)).data;
  const state = () => one("SELECT status, note, handled_by AS by FROM booking_request WHERE id = $1", [id]);
  await step("called", { outcome: "no_answer" });
  const second = await step("called", { outcome: "no_answer" });
  let list = await find("new");
  check("nobody picked up: still waiting, with the number of tries", list.counts.new === 1 && list.items[0].lastCall.outcome === "no_answer" && list.items[0].lastCall.tries === 2, list);
  await step("undo", { logId: second.data.logId });
  check("a try that was taken back does not count", (await find("new")).items[0].lastCall.tries === 1);
  check("the same step cannot be taken back twice", is(await step("undo", { logId: second.data.logId }), 409, "REQUEST_HANDLED"));
  check("call later needs a time that is still to come", is(await step("called", { outcome: "later", at: new Date(Date.now() - 60_000).toISOString() }), 400, "BAD_TIME"));
  await step("called", { outcome: "later", at: new Date(Date.now() + 3_600_000).toISOString() });
  list = (await send("GET", "/api/requests?status=new")).data.items;
  check("who asked to be called later waits at the end until then", list.at(-1).id === id && list.at(-1).lastCall.due === false, list.at(-1));
  const no = await step("decline", { note: "Not needed" });
  check("a decline can be taken back, and the note is as before", (await step("undo", { logId: no.data.logId })).status === 200 && Object.values(await state()).join() === "new,,", await state());
  const talked = await step("called", { outcome: "talked" });
  check("a new number can be marked as called without a name", (await find("called_back")).counts.called_back === 1);
  await step("decline", { note: "Not needed" });
  check("an older step cannot be taken back over a newer one", is(await step("undo", { logId: talked.data.logId }), 409, "REQUEST_HANDLED") && (await state()).status === "declined");
}
{
  const mine = (await log(newPhone(), { channel: "call" })).data.request.id;
  await send("POST", `/api/requests/${mine}/call-back`, { fullName: "First Caller", villageId: rau.id });
  check("a request cannot be booked for another farmer", is(await book(nextDay(), "Rau", { requestId: mine }), 409, "REQUEST_OF_OTHER_FARMER"));
}
// "each field should be saved once in acres", "the size of a bigha changes from district to district"
{
  const farmer = (await newFarmer()).data;
  const twelve = await addField(farmer.id, { enteredArea: "12", enteredUnit: "bigha" });
  const factor = Number((await one("SELECT acres_per_bigha AS f FROM district WHERE id = $1", [rau.district])).f);
  check("12 bigha is saved in acres, with what the farmer said beside it", twelve.status === 201 && Number(twelve.data.areaAcres) === Math.round(12 * factor * 100) / 100 && Number(twelve.data.enteredArea) === 12, twelve.data);
  const other = await one("SELECT v.id, d.id AS district, d.acres_per_bigha::float8 AS f FROM village v JOIN district d ON d.id = v.district_id WHERE d.id <> $1 LIMIT 1", [rau.district]);
  check("only the owner can change a district's bigha", (await send("PUT", `/api/districts/${other.district}`, { acres: 0.5 })).status === 403);
  await send("PUT", `/api/districts/${other.district}`, { acres: 0.5 }, owner);
  const there = await addField(farmer.id, { villageId: other.id, label: "Across the border", enteredArea: "12", enteredUnit: "bigha" });
  check("the same 12 bigha is 6 acres where a bigha is half an acre", Number(there.data.areaAcres) === 6, there.data);
  await send("PUT", `/api/districts/${other.district}`, { acres: other.f }, owner);
  const kept = (await send("GET", `/api/farmers/${farmer.id}/fields`)).data.items.find((f) => f.id === there.data.id);
  check("a saved field keeps its acres when the bigha is changed later", Number(kept.areaAcres) === 6, kept);
  check("the same field is not saved twice", is(await addField(farmer.id, { label: "near the CANAL" }), 409, "FIELD_EXISTS"));
  const bad = await Promise.all([{ enteredArea: "0" }, { enteredArea: "-3" }, { enteredArea: "abc" }, { enteredArea: "4.555" }, { enteredArea: "501" }, { enteredArea: "9999", enteredUnit: "bigha" }, { enteredArea: "0.01", enteredUnit: "bigha" }, { villageId: 99999 }, { label: " " }]
    .map((more, i) => addField(farmer.id, { label: `Bad ${i}`, ...more })));
  check("a field of nothing, less than nothing, words or too many acres is refused", bad.every((r) => r.status === 400), bad.map((r) => [r.status, code(r)]));
  // "a returning farmer should never have to repeat it"
  const back = (await send("GET", `/api/farmers/lookup?phone=${farmer.phone}`)).data.farmer;
  check("a returning farmer is known by phone, with village and fields", back.id === farmer.id && back.villageName === "Rau" && back.fields.length === 2, back);
  const byAcre = await send("POST", "/api/bookings", { farmerId: farmer.id, fieldId: twelve.data.id, serviceId: services.seed_drill, crop: "wheat", preferredDate: nextDay() });
  const acres = await one("SELECT estimated_quantity::float8 AS a, quoted_rate::float8 AS rate FROM booking WHERE id = $1", [byAcre.data.id]);
  check("a seed drill needs no acres typed: they come from the field, at ₹900 an acre", acres.a === Number(twelve.data.areaAcres) && acres.rate === 900, acres);
  // "confirmed in a simple Hindi message on the farmer's phone"
  const sent = await messagesTo(farmer.phone);
  check("the booking is confirmed in Hindi with nothing left to fill in", sent.length === 1 && hindi(sent[0].body) && !/[{}]/.test(sent[0].body) && sent[0].body.includes("/f/"), sent);
  const twice = await Promise.all([1, 2].map(() => newFarmer({ phone: "6099999991" })));
  check("two taps save a farmer once", twice.map((r) => r.status).sort().join() === "201,409", twice.map((r) => r.data));
}
// Correcting a farmer.
{
  const farmer = await farmerWithField();
  const edit = (body, as) => send("PATCH", `/api/farmers/${farmer.farmerId}`, body, as);
  const renamed = await edit({ fullName: "Right Name", villageId: mhow.id });
  check("a farmer's name and village can be corrected", renamed.status === 200 && renamed.data.fullName === "Right Name" && renamed.data.villageId === Number(mhow.id), renamed.data);
  const oldLink = await linkOf(farmer.farmerId);
  check("their private link still opens", (await send("GET", `/api/f/${oldLink}`, undefined, "")).status === 200);
  const day = nextDay();
  await book(day, "Rau", slot(day, 10, 2), farmer);
  const phone = newPhone();
  const moved = await edit({ phone });
  check("a wrong phone number can be corrected", moved.status === 200 && moved.data.phone === phone, moved.data);
  check("the link sent to the wrong number stops", (await send("GET", `/api/f/${oldLink}`, undefined, "")).status === 404);
  const link = await linkOf(farmer.farmerId);
  check("a new link opens", (await send("GET", `/api/f/${link}`, undefined, "")).status === 200);
  const list = await pending(phone);
  check("the confirmation waiting to be sent goes to the right number, with the new link", list.some((m) => hindi(m.body) && m.body.includes(link)) && (await pending(farmer.phone)).length === 0, [list, await messagesTo(farmer.phone)]);
  const taken = (await newFarmer()).data;
  check("a number that belongs to another farmer is refused", is(await edit({ phone: taken.phone }), 409, "PHONE_EXISTS"));
  check("an operator cannot read or change farmers", (await edit({ fullName: "X" }, operatorCookie)).status === 403 && (await send("GET", "/api/farmers", undefined, operatorCookie)).status === 403);
}
// "The sarpanch wants machines for twenty families at once", "farmer groups should get their agreed rate"
{
  const made = await send("POST", "/api/groups", { name: `Spec group ${phones}`, villageId: rau.id });
  const groupId = made.data.id;
  check("a farmer group is saved once", made.status === 201 && is(await send("POST", "/api/groups", { name: `SPEC GROUP ${phones}`, villageId: rau.id }), 409, "GROUP_EXISTS"), made.data);
  const price = await send("POST", "/api/rates", { serviceId: services.tractor_rotavator, groupId, rate: 900, from: today }, owner);
  check("the owner agrees ₹900 an hour with the group", price.status === 200, price.data);
  const families = [];
  for (let i = 0; i < 20; i++) families.push(await farmerWithField());
  const day = nextDay();
  const rowsOf = (list) => list.map((f) => ({ farmerId: f.farmerId, fieldId: f.fieldId, crop: "wheat", estimatedQuantity: 2 }));
  const bookAll = (list, more = {}) => send("POST", `/api/groups/${groupId}/book`, { serviceId: services.tractor_rotavator, preferredDate: day, rows: rowsOf(list), ...more });
  const count = async () => Number((await one("SELECT count(*) AS n FROM booking WHERE farmer_id = ANY($1::bigint[])", [families.map((f) => f.farmerId)])).n);
  const broken = await bookAll([...families.slice(0, 19), { farmerId: families[19].farmerId, fieldId: families[0].fieldId }]);
  check("one wrong field among twenty saves nothing and names the row", broken.status === 400 && Object.keys(broken.data.error.fields).some((f) => f.startsWith("rows.19.")) && (await count()) === 0, broken.data);
  const all = await bookAll(families);
  check("twenty families are booked at once", all.status === 200 && all.data.count === 20 && (await count()) === 20, all.data);
  check("each at the group's agreed ₹900, not ₹1,000", all.data.bookings?.every((b) => Number(b.rate) === 900), all.data.bookings?.slice(0, 2));
  const places = all.data.bookings?.map((b) => b.queuePosition) ?? [];
  check("they stand in the queue in the order of the list", places.every((p, i) => i === 0 || p > places[i - 1]), places);
  const told = await one("SELECT count(*)::int AS n FROM notification_outbox WHERE to_phone = ANY($1) AND template_code = 'booking_queued'", [families.map((f) => f.phone)]);
  check("every family gets its own message", told.n === 20, told);
  check("a second tap does not book them again", (await bookAll(families)).status === 409 && (await count()) === 20);
  const others = await send("POST", "/api/bookings", { ...rowsOf([families[0]])[0], serviceId: services.combine_harvester, preferredDate: day });
  check("a service without a group price stays at its normal ₹2,000", Number(others.data.rate) === 2000, others.data);
  // A family books on its own at the same moment as the sarpanch.
  const clashes = [];
  for (let i = 0; i < 6; i++) {
    const again = nextDay();
    const answers = await Promise.all([
      bookAll(families, { preferredDate: again }),
      ...families.slice(10, 14).map((f) => send("POST", "/api/bookings", { ...rowsOf([f])[0], serviceId: services.seed_drill, preferredDate: again })),
    ]);
    clashes.push(...answers.filter((r) => r.status !== 200).map((r) => r.data.error));
  }
  check("a family booking for itself at the same moment does not stop the group", clashes.length === 0, clashes);
}

// =====================================================================
// 2. After the 100 mm rain
// =====================================================================
{
  const rain = (body, as) => send("POST", "/api/rain", body, as);
  const place = await one("SELECT v.id, v.name FROM village v WHERE NOT EXISTS (SELECT 1 FROM rainfall r WHERE r.village_id = v.id AND r.rained_on = $1::date) LIMIT 1", [today]);
  const before = (await send("GET", "/api/rain")).data.villages.find((v) => v.villageId === Number(place.id)).totalMm;
  await rain({ villageId: place.id, rainedOn: today, mm: 40 });
  const fixed = await rain({ villageId: place.id, rainedOn: today, mm: 25 });
  check("a second reading of one day corrects it, and is not added", fixed.data.updated === true && Math.abs(fixed.data.totalMm - before - 25) < 0.01, [before, fixed.data.totalMm]);
  const bad = await Promise.all([{ mm: -1 }, { mm: "" }, { mm: 1001 }, { rainedOn: plus(today, 1) }].map((more) => rain({ villageId: place.id, rainedOn: today, mm: 10, ...more })));
  check("less than nothing, no number, too much and tomorrow's rain are refused", bad.every((r) => r.status === 400), bad.map((r) => r.data));
  check("an operator cannot change the rain", (await rain({ villageId: place.id, rainedOn: today, mm: 500 }, operatorCookie)).status === 403);
  await rain({ villageId: place.id, rainedOn: today, mm: 0 });
}
// "served in a fair order that everyone can see"
{
  const open = async (filter) => (await send("GET", `/api/public/queue${filter ? `?filter=${filter}` : ""}`, undefined, "")).data;
  const key = `service:${services.tractor_rotavator}`;
  const list = await open(key);
  const waitingNow = list.entries.filter((e) => e.status === "queued");
  const office = (await send("GET", `/api/queue?serviceId=${services.tractor_rotavator}`)).data;
  check("anyone can see the queue, in the same order as the office", waitingNow.length > 0 && waitingNow.every((e, i) => e.position === i + 1 && e.bookingCode === `DHR-${String(office[i].bookingId).padStart(4, "0")}`), waitingNow.slice(0, 3));
  const people = await q("SELECT full_name AS name, phone FROM farmer");
  const all = JSON.stringify(await Promise.all(list.filters.map((f) => open(f.key))));
  check("it shows no farmer's name, phone, field or money", !people.some((p) => all.includes(p.phone) || all.includes(p.name)) && !/areaAcres|rate|amount|farmer/i.test(all));
  // "A cousin ... wants to jump the queue"
  const last = office.at(-1);
  const jump = (body, as) => send("POST", `/api/bookings/${last.bookingId}/move-up`, body, as);
  check("moving up needs a reason, and an operator cannot do it", (await jump({ priority: 5, reason: "" })).status === 400 && (await jump({ priority: 5, reason: "Hail is coming" }, operatorCookie)).status === 403);
  await jump({ priority: 9, reason: `Hail is coming, call ${last.farmerPhone}` });
  const first = (await open(key)).entries[0];
  check("the farmer moved up is first, with the reason for all to see but no phone number", first.position === 1 && first.movedUp && first.movedUpReason.includes("Hail is coming") && !first.movedUpReason.includes(last.farmerPhone), first);
  check("an unknown list falls back instead of failing", (await open("service:9999")).entries !== undefined);
}
// "which machine and operator is free and when"
{
  const day = nextDay();
  const made = await book(day, "Rau", slot(day, 10, 3, { machineIds: [await machine("TR-05")], operatorId: operators[2] }));
  const board = (await send("GET", `/api/schedule?date=${day}`)).data;
  const mine = board.machineBlocks.filter((b) => b.bookingId === made.data.id);
  check("the day's board shows the booked tractor, with the drive before the work", mine.length === 2 && mine.every((b) => b.travelMinutes > 0 && Date.parse(b.startsAt) === Date.parse(time(day, 10)) - b.travelMinutes * 60_000), mine);
  check("and the operator", board.operatorBlocks.some((b) => b.bookingId === made.data.id && b.operatorId === operators[2]));
  const free = (at) => send("GET", `/api/availability?${new URLSearchParams({ serviceId: services.tractor_rotavator, villageId: rau.id, startsAt: time(day, at), hours: 2 })}`);
  const [during, after] = [(await free(11)).data, (await free(15)).status];
  const tractors = during.needs.find((need) => need.name === "Tractor");
  check("asked again, that tractor is not offered at that time", !tractors.options.some((m) => m.code === "TR-05") && tractors.busy.some((m) => m.code === "TR-05" && m.why === "booked"), tractors);
  check("availability answers for a later time too", after === 200);
  check("a job cannot be booked in the past or at night", (await book(day, "Rau", slot(plus(today, -1), 10, 2))).status === 400 && is(await book(nextDay(), "Rau", slot(day, 19, 3)), 400, "OUTSIDE_WORK_DAY"));
  check("nor for a day that has passed", is(await book(plus(today, -1), "Rau"), 400, "PAST_DATE"));
  check("today still counts as today in India", (await book(today, "Rau")).status === 200);
}

// =====================================================================
// 3. Stuck in the black soil, and one clear bill
// =====================================================================
const operatorPhone = "9000000033";
const driver = await login(operatorPhone);
const stranger = await login("9000000034");
const driverId = Number((await one("SELECT id FROM app_user WHERE phone = $1", [operatorPhone])).id);
const photo = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 5, 5, 5, 5, 0xff, 0xd9]);
const act = (job, what, body = {}, as = driver) => send("POST", `/api/jobs/${job.id}/${what}`, body, as);
/** Books a job for our operator and works it to the end through the operator's screen. */
const worked = async ({ farmer, service = "tractor_rotavator", code: name = "TR-06", hours, acres, stuck = 0, engineOn = true, agree = true, fuel = [] }) => {
  const day = nextDay();
  const id = await machine(name);
  const made = await send("POST", "/api/bookings", { farmerId: farmer.farmerId, fieldId: farmer.fieldId, serviceId: services[service], crop: "wheat", preferredDate: day, estimatedQuantity: service === "tractor_rotavator" ? 5 : acres, ...slot(day, 9, 5, { machineIds: [id], operatorId: driverId }) });
  if (made.status !== 200) throw new Error(`Could not book: ${JSON.stringify(made.data)}`);
  const meter = Number((await one("SELECT engine_hours AS h FROM machine WHERE id = $1", [id])).h);
  const job = { id: made.data.id, meter };
  await act(job, "start", { hourMeterStart: meter });
  for (const [litres, amount, at] of fuel) await act(job, "fuel", { litres, amount, hourMeter: (meter + at).toFixed(1) });
  await fetch(`${base}/api/jobs/${job.id}/photos`, { method: "POST", headers: { cookie: driver, "Content-Type": "image/jpeg" }, body: photo });
  const done = await act(job, "finish", { hourMeterEnd: (meter + hours).toFixed(1), acres, stuckMinutes: stuck, ...(stuck ? { stuckReason: "Stuck in wet soil", stuckEngineOn: engineOn } : {}) });
  if (done.status !== 200) throw new Error(`Could not finish: ${JSON.stringify(done.data)}`);
  if (agree) await act(job, "agree", { confirmed: true });
  job.card = Number((await one("SELECT id FROM job_card WHERE booking_id = $1", [job.id])).id);
  return job;
};
const bill = (farmer, cards, as) => send("POST", "/api/invoices", { farmerId: farmer.farmerId, jobCardIds: cards }, as);
const khata = async (farmer) => (await send("GET", `/api/khata/${farmer.farmerId}`)).data;
const pay = (farmer, amount, more = {}) => send("POST", "/api/payments", { farmerId: farmer.farmerId, amount, method: "cash", key: crypto.randomUUID(), ...more });
{
  const farmer = await farmerWithField();
  const start = Number((await one("SELECT coalesce(sum(amount), 0) AS total FROM fuel_log WHERE machine_id = $1", [await machine("TR-06")])).total);
  const job = await worked({ farmer, hours: 5, acres: 3, stuck: 60, agree: false, fuel: [[20, 1900, 0], [15, 1425.5, 3]] });
  // "The tank was filled twice and nobody knows where the diesel went"
  const fills = await q("SELECT m.code, jc.booking_id::int AS job, f.litres::float8 AS litres, f.amount::float8 AS amount FROM fuel_log f JOIN machine m ON m.id = f.machine_id JOIN job_card jc ON jc.id = f.job_card_id WHERE jc.booking_id = $1 ORDER BY f.id", [job.id]);
  check("both diesel fills are on the machine and the job", fills.length === 2 && fills.every((f) => f.code === "TR-06" && f.job === job.id) && fills.reduce((sum, f) => sum + f.amount, 0) === 3325.5, fills);
  const cost = Number((await one("SELECT sum(amount) AS total FROM fuel_log WHERE machine_id = $1", [await machine("TR-06")])).total);
  check("they are in the tractor's running cost", paise(cost) - paise(start) === 332550, [start, cost]);
  // "the farmer confirms on the screen, so the bill follows"
  check("no bill before the farmer has agreed", is(await bill(farmer, [job.card]), 409, "NOT_AGREED"));
  await act(job, "agree", { confirmed: true });
  const taps = await Promise.all([1, 2, 3].map(() => bill(farmer, [job.card])));
  check("three taps make one bill", taps.every((r) => r.status === 200 && r.data.id === taps[0].data.id), taps.map((r) => r.data));
  const [made] = (await khata(farmer)).invoices;
  check("5 meter hours less the stuck hour is 4 hours: ₹4,000", made.total === "4000.00" && made.lines[0].quantity === "4", made);
  check("the stuck hour is on the bill at ₹0", made.lines.some((l) => l.quantity === "1" && paise(l.amount) === 0), made.lines);
  check("the bill has the job, its acres and its hours", made.lines[0].job.acres === "3" && made.lines[0].job.meterHours === "5" && made.lines[0].job.machineCode === "TR-06", made.lines[0]);
  check("it says there is no GST, and nothing is added for it", /no gst|gst/i.test(made.taxNote) && paise(made.total) === made.lines.reduce((sum, l) => sum + paise(l.amount), 0), made.taxNote);
  const [message] = (await messagesTo(farmer.phone)).filter((m) => m.template === "bill_ready");
  check("the farmer gets the amount and the link in Hindi", hindi(message.body) && message.body.includes("4,000") && message.body.includes(await linkOf(farmer.farmerId)), message);

  // Who may see it.
  const [link, neighbour] = [await linkOf(farmer.farmerId), await farmerWithField()];
  const other = await linkOf(neighbour.farmerId);
  check("the farmer's link shows their bill of ₹4,000 due", (await send("GET", `/api/f/${link}`, undefined, "")).data.summary.balanceDue === "4000.00");
  check("the neighbour's link does not", (await send("GET", `/api/f/${other}`, undefined, "")).data.invoices.length === 0 && (await page(`/f/${other}/bill/${made.id}`)).status === 404);
  check("the printed bill opens for its farmer and for the office only", (await page(`/f/${link}/bill/${made.id}`)).status === 200 && (await page(`/bill/${made.id}`, staffCookie)).status === 200 && (await page(`/bill/${made.id}`)).to === "/login" && (await page(`/bill/${made.id}`, operatorCookie)).status === 307);
  check("an operator cannot bill, take payments or read the khata", (await bill(farmer, [job.card], operatorCookie)).status === 403 && (await send("GET", "/api/khata", undefined, operatorCookie)).status === 403);
  check("a job cannot go on another farmer's bill", is(await bill(neighbour, [job.card]), 404, "NOT_FOUND"));

  // "Some pay cash in the field, some by UPI and some after the harvest"
  const key = crypto.randomUUID();
  const cash = await Promise.all([1, 2].map(() => send("POST", `/api/jobs/${job.id}/cash`, { amount: "1500.50", key }, driver)));
  let now = await khata(farmer);
  check("cash in the field counts at once, and only once", cash.every((r) => r.status === 200) && now.farmer.due === "2499.50" && now.payments.length === 1, [cash.map((r) => r.data), now.farmer]);
  check("another operator cannot add cash to this job", (await send("POST", `/api/jobs/${job.id}/cash`, { amount: "10", key: crypto.randomUUID() }, stranger)).status === 404);
  const held = (await send("GET", "/api/khata")).data.cash.find((c) => c.farmerId === farmer.farmerId);
  check("the office sees the cash is still with the operator", held?.amount === "1500.50", held);
  check("an operator cannot mark it as handed over", (await send("POST", `/api/field-cash/${held.id}/hand-over`, {}, driver)).status === 403);
  await Promise.all([1, 2].map(() => send("POST", `/api/field-cash/${held.id}/hand-over`)));
  check("handed over, it leaves that list and the balance stays", !(await send("GET", "/api/khata")).data.cash.some((c) => c.id === held.id) && (await khata(farmer)).farmer.due === "2499.50");
  check("a UPI payment needs its reference", (await pay(farmer, 100, { method: "upi" })).data.error.fields.reference !== undefined);
  const reference = `spec ${phones}`;
  check("a UPI payment is saved, and the same reference is refused a second time", (await pay(farmer, "499.50", { method: "upi", reference })).status === 200 && is(await pay(farmer, 1, { method: "upi", reference: reference.toUpperCase().replace(" ", "") }), 409, "UPI_ALREADY_SAVED"));
  const bad = await Promise.all([0, -5, "1.234", "abc", ""].map((amount) => pay(farmer, amount)));
  check("₹0, less than nothing, a third decimal and words are refused", bad.every((r) => r.status === 400), bad.map((r) => r.data));

  // A second job: the older bill is settled first.
  const second = await worked({ farmer, hours: 1.5, acres: 1 });
  await bill(farmer, [second.card]);
  await pay(farmer, 2500);
  now = await khata(farmer);
  check("one payment over two bills settles the older one first", now.invoices.map((i) => [i.total, i.paid].join("/")).join() === "1500.00/500.00,4000.00/4000.00" && now.farmer.due === "1000.00", now.invoices.map((i) => [i.total, i.paid]));
  // A wrong bill.
  check("a bill cannot be cancelled without a reason, or by an operator", (await send("POST", `/api/invoices/${made.id}/void`, { reason: "" })).status === 400 && (await send("POST", `/api/invoices/${made.id}/void`, { reason: "Wrong hours" }, driver)).status === 403);
  await Promise.all([1, 2].map(() => send("POST", `/api/invoices/${made.id}/void`, { reason: "Wrong hours" })));
  now = await khata(farmer);
  check("a cancelled bill is kept with its reason but not owed: ₹1,500 billed, ₹4,500 paid", now.invoices.find((i) => i.id === made.id).voidReason === "Wrong hours" && now.farmer.billed === "1500.00" && now.farmer.due === "-3000.00", now.farmer);
  check("the farmer's link and the print page no longer show it", (await send("GET", `/api/f/${link}`, undefined, "")).data.invoices.every((i) => i.id !== made.id) && (await page(`/bill/${made.id}`, staffCookie)).status === 404);
  check("its message is not sent any more", !(await pending(farmer.phone)).some((m) => m.id === message.id));
  const again = await bill(farmer, [job.card]);
  check("the job can go on a new bill with a new number", again.status === 200 && again.data.invoiceNo !== made.invoiceNo && (await khata(farmer)).farmer.due === "1000.00", again.data);
}
{
  // Rounding: 3.33 acres at ₹2,000 is ₹6,660. 100 minutes stuck in 5 hours leaves 3.33 hours: ₹3,330.
  const farmer = await farmerWithField();
  const harvest = await worked({ farmer, service: "combine_harvester", code: "CH-02", hours: 2, acres: 3.33 });
  await bill(farmer, [harvest.card]);
  check("a harvester is billed by the acre: 3.33 acres is ₹6,660", (await khata(farmer)).invoices[0].total === "6660.00");
  const follow = await q("SELECT s.code FROM booking_request r JOIN rental_service s ON s.id = r.rental_service_id WHERE r.parent_booking_id = $1", [harvest.id]);
  check("the harvest asks for a straw reaper", follow.length === 1 && follow[0].code === "straw_reaper", follow);
  const odd = await worked({ farmer, hours: 5, acres: 3, stuck: 100 });
  const off = await worked({ farmer, hours: 4, acres: 3, stuck: 60, engineOn: false });
  const both = await bill(farmer, [odd.card, off.card]);
  const one2 = (await khata(farmer)).invoices.find((i) => i.id === both.data.id);
  check("two jobs go on one clear bill: ₹3,330 and ₹4,000", one2.total === "7330.00" && new Set(one2.lines.filter((l) => paise(l.amount) > 0).map((l) => l.amount)).size === 2, one2.lines.map((l) => [l.description, l.amount]));
  check("with the engine off the meter stood still, so nothing more is taken off", one2.lines.some((l) => l.amount === "4000.00"));
}
{
  // The farmer says no, and the office settles it.
  const farmer = await farmerWithField();
  const job = await worked({ farmer, hours: 5, acres: 3, agree: false });
  await act(job, "dispute", { about: "acres" });
  check("no bill while the farmer disagrees", is(await bill(farmer, [job.card]), 409, "NOT_AGREED"));
  const h = (await send("GET", "/api/office/today")).data;
  const review = (await send("GET", "/api/review")).data;
  check("the office home counts the same disputes as the list", h.disputes.count === review.filter((r) => r.state === "disputed").length && h.disputes.count > 0, h.disputes);
}

// =====================================================================
// 4. Whitefly in August: who has which tool
// =====================================================================
{
  const stock = async () => (await send("GET", "/api/tools")).data;
  const ask = async (toolKind, more = {}) => {
    const { farmerId, phone } = await farmerWithField();
    const made = await send("POST", "/api/bookings", { farmerId, serviceId: services.small_tools, toolKind, preferredDate: today, estimatedQuantity: 1, ...more });
    await q("UPDATE booking SET queue_priority = 9, queue_override_reason = 'First for this test', queue_override_by = (SELECT id FROM app_user WHERE phone = '9000000020'), queued_at = now() - interval '900 days' WHERE id = $1", [made.data.id]);
    return { farmerId, phone, bookingId: made.data.id };
  };
  const give = (who, toolId, days = 1, as) => send("POST", "/api/tools", { bookingId: who.bookingId, toolId, condition: "good", days, method: "cash" }, as);
  const back = (id, body = { condition: "good" }, as) => send("POST", `/api/tool-checkouts/${id}/return`, body, as);
  const daysAgo = (id, days) => q("UPDATE tool_checkout SET checked_out_at = checked_out_at - make_interval(days => $2), due_back_at = due_back_at - make_interval(days => $2) WHERE id = $1", [id, days]);
  const pump = async () => (await stock()).store.find((t) => t.kind === "water_pump" && t.condition !== "damaged");
  // "another kept a pump for a week"
  const keeper = await ask("water_pump");
  const tool = await pump();
  const out = (await give(keeper, tool.id)).data.id;
  await daysAgo(out, 7);
  const row = (await stock()).out.find((t) => t.id === out);
  check("a pump taken for a day and kept a week is 6 days late, and shows who has it", row.lateDays === 6 && row.farmerId === keeper.farmerId && row.phone === keeper.phone, row);
  check("the office home names the late tool", (await send("GET", "/api/office/today")).data.lateTools.names.includes(tool.code));
  check("an operator cannot take it back", (await back(out, undefined, driver)).status === 403);
  const taps = await Promise.all([back(out), back(out)]);
  const done = taps.find((r) => r.status === 200).data;
  check("two taps take it back once", taps.map((r) => r.status).sort().join() === "200,409", taps.map((r) => r.data));
  check("1 day and 6 late days at ₹300 is ₹2,100, and the whole ₹1,000 goes back", done.rent === "300.00" && done.lateFee === "1800.00" && done.billed === "2100.00" && done.refund === "1000.00", done);
  const owes = await khata(keeper);
  check("rent and late days are lines of their own, and the deposit is not income", owes.farmer.due === "2100.00" && owes.payments.length === 0 && owes.invoices[0].lines.map((l) => l.amount).join() === "300.00,1800.00", owes);
  // "returned ... with a cracked tank"
  const breaker = await ask("water_pump");
  const broken = (await give(breaker, (await pump()).id)).data.id;
  const bad = (await back(broken, { condition: "damaged", damageCharge: 1250.5, damageNote: "Cracked tank" })).data;
  check("₹1,250.50 of damage keeps the ₹1,000 deposit and bills ₹250.50 with the ₹300 rent", bad.refund === "0.00" && bad.fromDeposit === "1000.00" && bad.billed === "550.50", bad);
  // Out at 11 pm for a day: midnight in India decides, not in London.
  const late = await ask("water_pump");
  const third = await pump();
  if (third) {
    const night = (await give(late, third.id)).data.id;
    const due = (await one("SELECT to_char(due_back_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') AS at FROM tool_checkout WHERE id = $1", [night])).at;
    check("a tool for one day is due by the end of tomorrow in India", due === `${plus(today, 1)} 23:59`, due);
    await q("UPDATE tool_checkout SET due_back_at = (($1::date)::timestamp AT TIME ZONE 'Asia/Kolkata') - interval '1 minute', checked_out_at = (($1::date - 2)::timestamp AT TIME ZONE 'Asia/Kolkata') + interval '9 hours' WHERE id = $2", [today, night]);
    check("a minute past midnight in India is one day late", (await stock()).out.find((t) => t.id === night).lateDays === 1);
    await back(night);
  }
}

// =====================================================================
// 5. Messages, office home and the owner's numbers
// =====================================================================
{
  const farmer = await farmerWithField();
  const day = nextDay();
  const made = await book(day, "Rau", slot(day, 13, 2), farmer);
  const [message] = await pending(farmer.phone);
  check("the confirmation has the day's time, field and operator, in Hindi", hindi(message.body) && message.body.includes("Near the canal") && /[6-9]\d{9}/.test(message.body), message);
  check("an operator cannot read the messages", (await send("GET", "/api/messages", undefined, driver)).status === 403);
  await Promise.all([1, 2].map(() => send("POST", `/api/messages/${message.id}/sent`)));
  check("sent once, it leaves the list", (await pending(farmer.phone)).length === 0 && (await one("SELECT status FROM notification_outbox WHERE id = $1", [message.id])).status === "sent");
  await send("POST", `/api/bookings/${made.data.id}/reschedule`, { slot: slot(day, 15.5, 2).slot, reason: "Rain in the morning" });
  check("a new time makes a new message", (await pending(farmer.phone)).length === 1);
  await send("POST", `/api/bookings/${made.data.id}/cancel`, { reason: "Farmer sold the field" });
  check("a cancelled booking has no message left to send", (await pending(farmer.phone)).length === 0);
  check("its slot is free again", is(await send("POST", `/api/bookings/${made.data.id}/cancel`, { reason: "Farmer sold the field" }), 409, "ALREADY_CANCELLED") && !(await send("GET", `/api/schedule?date=${day}`)).data.machineBlocks.some((b) => b.bookingId === made.data.id));
}
{
  const h = (await send("GET", "/api/office/today")).data;
  const [requests, messages, queue, money] = [await one("SELECT count(*)::int AS n FROM booking_request WHERE status = 'new'"), (await send("GET", "/api/messages")).data, (await send("GET", "/api/queue")).data, (await send("GET", "/api/khata")).data];
  check("the office home counts what the other screens show", h.requests.count === requests.n && h.messages.count === messages.length && h.waiting.count === queue.filter((r) => r.toolKind === null).length && h.cash.count === money.cash.length, h);
  const owing = money.farmers.filter((f) => Number(f.due) > 0);
  check("the office home counts the same money as the bills screen", h.money.farmers === owing.length && paise(h.money.owed) === owing.reduce((sum, f) => sum + paise(f.due), 0) && h.money.late === owing.filter((f) => f.overdueSince).length && h.toBill.count === money.farmers.reduce((sum, f) => sum + f.readyJobs, 0), [h.money, h.toBill]);
  check("and the same failed messages", h.failedMessages.count === (await one("SELECT count(*)::int AS n FROM notification_outbox WHERE status = 'failed'")).n, h.failedMessages);
  // A booked job counts as late a quarter of an hour after its time.
  const late = () => send("GET", "/api/office/today").then((r) => r.data.jobs.late);
  const before = await late();
  const blocks = await q(`SELECT ms.id, ms.starts_at AS s, ms.ends_at AS e, ms.travel_minutes AS t FROM machine_schedule ms WHERE NOT ms.is_cancelled AND ms.booking_id = (
    SELECT b.id FROM booking b JOIN machine_schedule m ON m.booking_id = b.id AND NOT m.is_cancelled WHERE b.status = 'scheduled'
    GROUP BY b.id HAVING min(m.starts_at) > now() + interval '1 day' AND NOT EXISTS (SELECT 1 FROM machine_schedule o WHERE o.machine_id = ANY(array_agg(m.machine_id)) AND NOT o.is_cancelled
      AND o.starts_at < now() + interval '1 hour' AND o.ends_at > now() - interval '1 hour') ORDER BY b.id LIMIT 1)`).then((r) => r.rows ?? r);
  if (blocks.length > 0) {
    const move = async (from) => { for (const b of blocks) await q("UPDATE machine_schedule SET starts_at = now() + $2::interval, ends_at = now() + interval '30 minutes', travel_minutes = 0 WHERE id = $1", [b.id, from]); };
    await move("-10 minutes");
    check("a job ten minutes past its time is not late yet", (await late()) === before, await late());
    await move("-20 minutes");
    check("after a quarter of an hour it is", (await late()) === before + 1, await late());
    for (const b of blocks) await q("UPDATE machine_schedule SET starts_at = $2, ends_at = $3, travel_minutes = $4 WHERE id = $1", [b.id, b.s, b.e, b.t]);
  } else check("a job was found to run late", false);
}
// "what each machine earned and cost ... today, this week and this season"
{
  const report = async (period) => {
    const json = (await page(`/owner?period=${period}`, owner)).text.replaceAll('\\"', '"');
    const at = json.indexOf('"report":{') + 9;
    for (let i = at, depth = 0; i < json.length; i++) {
      if (json[i] === "{") depth++;
      if (json[i] === "}" && --depth === 0) return JSON.parse(json.slice(at, i + 1));
    }
  };
  const before = { today: await report("today"), week: await report("week"), season: await report("season") };
  const farmer = await farmerWithField({ villageId: mhow.id });
  const job = await worked({ farmer, hours: 3, acres: 2, fuel: [[10, 950, 0]] });
  const made = await bill(farmer, [job.card]);
  const after = { today: await report("today"), week: await report("week"), season: await report("season") };
  const of = (r) => r.machines.find((m) => m.code === "TR-06");
  const grew = (period, pick) => paise(pick(after[period])) - paise(pick(before[period]));
  for (const period of ["today", "week", "season"])
    check(`${period}: 3 hours bring TR-06 ₹3,000 and cost ₹950 of diesel`, grew(period, (r) => of(r).income) === 300_000 && grew(period, (r) => of(r).diesel) === 95_000 && grew(period, (r) => r.left) === 205_000, [of(before[period]), of(after[period])]);
  const owedIn = (r) => Number(r.owed.villages.find((v) => v.name === "Mhow")?.amount ?? 0);
  check("the ₹3,000 is owed in the farmer's village", owedIn(after.today) - owedIn(before.today) === 3000, [owedIn(before.today), owedIn(after.today)]);
  // Yesterday 11:59 pm in India is not today; 12:01 am is.
  const at = (clock) => q("UPDATE job_card SET started_at = $2::timestamptz - interval '3 hours', ended_at = $2 WHERE id = $1", [job.card, clock]);
  await at(`${plus(today, -1)}T23:59:00+05:30`);
  check("a job that ended before midnight in India is yesterday's income", paise(of(await report("today")).income) === paise(of(before.today).income));
  if (Date.now() > Date.parse(`${today}T00:01:00+05:30`)) {
    await at(`${today}T00:01:00+05:30`);
    check("one that ended just after is today's, though London still says yesterday", paise(of(await report("today")).income) === paise(of(before.today).income) + 300_000);
  }
  await send("POST", `/api/invoices/${made.data.id}/void`, { reason: "Test is over" });
  check("a cancelled bill is no income", paise(of(await report("season")).income) === paise(of(before.season).income));
  check("staff and operators do not see the owner's numbers", (await page("/owner", driver)).status === 307 && (await page("/owner")).status === 307);
}

// Finding a caller from any page
{
  const name = `Zyra${Date.now() % 100000}`;
  const surname = (await newFarmer({ fullName: `Aarti ${name}` })).data;
  const first = (await newFarmer({ fullName: `${name} Patel` })).data;
  const found = (await send("GET", `/api/farmers?sort=match&q=${name.toLowerCase()}`)).data.items.map((f) => f.id);
  check("the search puts a first name before a surname", found.join() === [first.id, surname.id].join(), found);
}
await finish();
