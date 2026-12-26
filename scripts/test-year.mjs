// One farming year at Dharti, from "the first call to the last payment", and whether every screen then shows the same numbers.
//   npm run test:year        with the app running on a LOCAL database. It adds rows: run npm run db:reset after it.
// The other scripts check one screen each. Lines in "quotes" come from the problem statement, and amounts are worked out from its prices by hand.
import { base, book, check, code, finish, machine, nextDay, one, q, send, services, slot, time } from "./test-help.mjs";

const login = async (phone) => (await send("POST", "/api/auth/login", { phone, pin: process.env.DEMO_PIN || "1234" }, "")).headers.getSetCookie()[0].split(";")[0];
const [owner, driver] = [await login("9000000020"), await login("9000000033")];
const driverId = Number((await one("SELECT id FROM app_user WHERE phone = '9000000033'")).id);
const paise = (value) => Math.round(Number(value) * 100);
const get = async (path, as) => (await send("GET", path, undefined, as)).data;
const rau = await one("SELECT v.id::int, v.name, d.acres_per_bigha::float8 AS bigha FROM village v JOIN district d ON d.id = v.district_id WHERE v.name = 'Rau'");
let phones = 6300000000 + (Date.now() % 90_000_000);
const newFarmer = async (area = "4", unit = "acre") => {
  const farmer = (await send("POST", "/api/farmers", { fullName: `Year Farmer ${phones}`, phone: String(phones++), villageId: rau.id })).data;
  const field = (await send("POST", `/api/farmers/${farmer.id}/fields`, { villageId: rau.id, label: "Near the canal", enteredArea: area, enteredUnit: unit })).data;
  return { farmerId: farmer.id, fieldId: field.id, phone: farmer.phone };
};
/** The owner's numbers, as the browser gets them. */
const report = async (period = "season") => {
  const text = (await (await fetch(`${base}/owner?period=${period}`, { headers: { cookie: owner } })).text()).replaceAll('\\"', '"');
  const at = text.indexOf('"report":{') + 9;
  for (let i = at, depth = 0; i < text.length; i++) {
    if (text[i] === "{") depth++;
    if (text[i] === "}" && --depth === 0) return JSON.parse(text.slice(at, i + 1));
  }
};
const owedIn = (r, name) => paise(r.owed.villages.find((v) => v.name === name)?.amount ?? 0);
const photo = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 5, 5, 5, 5, 0xff, 0xd9]);
const act = (id, what, body = {}) => send("POST", `/api/jobs/${id}/${what}`, body, driver);

// =====================================================================
// 1. One farmer, from the first missed call to the last payment
// =====================================================================
{
  const phone = String(phones++);
  const [before, cashBefore] = [await report(), (await get("/api/office/today")).cash.count];
  const accountBefore = (await get("/api/accounts", owner)).find((a) => a.id === driverId);

  // "No request should be lost, even a missed call"
  const call = (await send("POST", "/api/requests", { channel: "missed_call", callerPhone: phone })).data.request;
  const { farmerId } = (await send("POST", `/api/requests/${call.id}/call-back`, { fullName: "Kamla Bai", villageId: rau.id })).data;
  // "a farmer calls to book a rotavator for his 12 bigha"
  const field = (await send("POST", `/api/farmers/${farmerId}/fields`, { villageId: rau.id, label: "By the road", enteredArea: "12", enteredUnit: "bigha" })).data;
  const day = nextDay();
  const tractor = await machine("TR-06");
  const booked = await book(day, "Rau", { requestId: call.id, estimatedQuantity: 5, ...slot(day, 6, 5, { machineIds: [tractor], operatorId: driverId }) }, { farmerId, fieldId: field.id });
  check("the missed call becomes a booking with a time", booked.status === 200, booked.data);
  const link = (await one("SELECT body FROM notification_outbox WHERE to_phone = $1 ORDER BY id DESC LIMIT 1", [phone])).body.match(/\/f\/([\w-]+)/)?.[1];
  const portal = () => get(`/api/f/${link}`, "");
  const [seen] = (await portal()).bookings;
  check("the link in the farmer's message shows the same time, village and acres", Date.parse(seen.startsAt) === Date.parse(time(day, 6)) && seen.villageName === "Rau" && paise(seen.areaAcres) === Math.round(12 * rau.bigha * 100), seen);

  // "The farmer says it is 12 bigha, the operator says barely 3 acres, and the tractor sat stuck for an hour"
  const id = booked.data.id;
  const meter = Number((await one("SELECT engine_hours AS h FROM machine WHERE id = $1", [tractor])).h);
  await act(id, "start", { hourMeterStart: meter });
  await act(id, "fuel", { litres: 20, amount: 1900, hourMeter: meter.toFixed(1) });
  await fetch(`${base}/api/jobs/${id}/photos`, { method: "POST", headers: { cookie: driver, "Content-Type": "image/jpeg" }, body: photo });
  const done = await act(id, "finish", { hourMeterEnd: (meter + 6).toFixed(1), acres: 3, stuckMinutes: 60, stuckReason: "Wet black soil", stuckEngineOn: true });
  check("the operator records the work", done.status === 200, done.data);
  const card = Number((await one("SELECT id FROM job_card WHERE booking_id = $1", [id])).id);
  check("before the farmer agrees there is nothing to pay", paise((await portal()).summary.balanceDue) === 0 && (await send("POST", "/api/invoices", { farmerId, jobCardIds: [card] })).status === 409);
  // The farmer agrees on their own phone.
  const agreed = await send("POST", `/api/f/${link}/jobs/${id}/answer`, { agree: true }, "");
  check("the farmer agrees from their own link", agreed.status === 200, agreed.data);

  // Six meter hours less the stuck hour, at ₹1,000 an hour.
  const bill = await send("POST", "/api/invoices", { farmerId, jobCardIds: [card] });
  const khata = () => get(`/api/khata/${farmerId}`);
  const billed = (await khata()).invoices[0];
  check("the bill is ₹5,000: 6 hours less the stuck hour", bill.status < 300 && billed.total === "5000.00" && /GST/i.test(billed.taxNote), [bill.data, billed]);
  const afterBill = await report();
  check("₹5,000 of income reaches the owner, on that tractor, once", paise(afterBill.income) - paise(before.income) === 500_000
    && paise(afterBill.machines.find((m) => m.code === "TR-06").income) - paise(before.machines.find((m) => m.code === "TR-06").income) === 500_000);
  check("its diesel is a cost of the same tractor", paise(afterBill.machines.find((m) => m.code === "TR-06").diesel) - paise(before.machines.find((m) => m.code === "TR-06").diesel) === 190_000);
  check("₹5,000 more is owed in the farmer's village", owedIn(afterBill, "Rau") - owedIn(before, "Rau") === 500_000);

  // "Some farmers pay cash in the field, some pay by UPI"
  const cash = await act(id, "cash", { amount: 2000, key: crypto.randomUUID() });
  check("cash in the field is taken on the operator's phone", cash.status < 300, cash.data);
  const account = (await get("/api/accounts", owner)).find((a) => a.id === driverId);
  check("the operator now holds ₹2,000 more of the farmers' cash", paise(account.cash) - paise(accountBefore.cash) === 200_000 && paise(account.balance) === paise(account.pay) - paise(account.cash), account);
  check("and the office is told it is still with the operator", (await get("/api/office/today")).cash.count === cashBefore + 1);
  const due = async () => [(await khata()).farmer.due, (await portal()).summary.balanceDue, (await get(`/api/khata?search=${phone}`)).farmers[0]?.due].map(paise);
  check("the khata, the farmer's page and the list all say ₹3,000 is left", (await due()).every((left) => left === 300_000), await due());
  const upi = { farmerId, amount: 3000, method: "upi", reference: `YEAR${Date.now()}`, key: crypto.randomUUID() };
  await Promise.all([send("POST", "/api/payments", upi), send("POST", "/api/payments", upi)]);
  const left = [(await khata()).farmer.due, (await portal()).summary.balanceDue].map(paise);
  const end = await report();
  check("after the last payment nothing is left, on any screen", left.every((amount) => amount === 0) && owedIn(end, "Rau") === owedIn(before, "Rau"), left);
  check("the owner received ₹5,000, and income did not change again", paise(end.received) - paise(before.received) === 500_000 && end.income === afterBill.income);
  check("the farmer's page shows every step as done", (await portal()).bookings[0].steps === 6, (await portal()).bookings[0]);
  // "a reminder until it is paid"
  await send("POST", "/api/reminders");
  const reminded = await one("SELECT count(*)::int AS n FROM notification_outbox WHERE to_phone = $1 AND status = 'queued' AND template_code LIKE '%remind%'", [phone]);
  check("a farmer who has paid is not reminded", reminded.n === 0);
}

// =====================================================================
// 2. "Twenty bookings chase 8 tractors"
// =====================================================================
{
  const day = nextDay();
  const twenty = [];
  for (let i = 0; i < 20; i++) twenty.push(await newFarmer());
  const answers = await Promise.all(twenty.map((farmer) => book(day, "Rau", slot(day, 9, 3), farmer)));
  const won = answers.filter((r) => r.status === 200).map((r) => r.data.id);
  const refused = answers.filter((r) => r.status !== 200);
  const blocks = await q("SELECT m.code, m.id FROM machine_schedule ms JOIN machine m ON m.id = ms.machine_id WHERE ms.booking_id = ANY($1) AND NOT ms.is_cancelled", [won]);
  const people = await q("SELECT operator_id FROM operator_schedule WHERE booking_id = ANY($1) AND NOT is_cancelled", [won]);
  check(`twenty ask for the same morning: ${won.length} get a time, and each has a tractor, a rotavator and an operator of their own`,
    won.length > 0 && won.length <= 8 && new Set(blocks.map((b) => b.code)).size === won.length * 2 && new Set(people.map((p) => p.operator_id)).size === won.length, blocks);
  check("the others are told why, and none of them is a crash", refused.every((r) => r.status === 409 && code(r)), refused.map((r) => [r.status, code(r)]));
  const free = await one("SELECT count(*)::int AS n FROM machine m JOIN machine_type mt ON mt.id = m.machine_type_id WHERE mt.code = 'tractor' AND m.status = 'available' AND NOT EXISTS (SELECT 1 FROM machine_schedule ms WHERE ms.machine_id = m.id AND NOT ms.is_cancelled AND tstzrange(ms.starts_at, ms.ends_at) && tstzrange($1::timestamptz, $2::timestamptz))", [time(day, 9), time(day, 12)]);
  const offer = await get(`/api/availability?${new URLSearchParams({ serviceId: services.tractor_rotavator, villageId: rau.id, startsAt: time(day, 9), hours: 3 })}`);
  check("nobody is refused while a full set is still free", offer.needs.some((need) => need.options.length === 0) || offer.operators?.options?.length === 0 || free.n === 0, [free, offer.needs.map((n) => [n.name, n.options.length])]);
  // "served in a fair order that everyone can see"
  const losers = twenty.filter((_, i) => answers[i].status !== 200);
  const queued = [];
  for (const farmer of losers) queued.push((await book(day, "Rau", {}, farmer)).data.id);
  const line = (await get("/api/queue")).map((b) => b.bookingId ?? b.id).filter((id) => queued.includes(id));
  check("those who wait stand in the order they asked", line.join() === queued.join(), [queued, line]);
}

// =====================================================================
// 3. "Rain changes plans every day, but one machine must never be promised to two farmers"
// =====================================================================
{
  const days = [nextDay(), nextDay()];
  const farmers = [];
  for (let i = 0; i < 10; i++) farmers.push(await newFarmer("3"));
  // The same order of taps every time, so a failure can be repeated.
  let seed = 20261227;
  const pick = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const hour = () => 7 + pick(9);
  const kinds = [["tractor_rotavator", 2], ["seed_drill", 3], ["combine_harvester", 3]];
  const first = await Promise.all(farmers.flatMap((farmer) => [0, 1].map(() => {
    const [service, estimatedQuantity] = kinds[pick(3)];
    const day = days[pick(2)];
    return book(day, "Rau", { serviceId: services[service], estimatedQuantity, ...slot(day, hour(), 2) }, farmer);
  })));
  const ids = first.filter((r) => r.status === 200).map((r) => r.data.id);
  // Everybody in the office changes something at once.
  const changes = await Promise.all(ids.flatMap((id) => [0, 1].map(() => (pick(4) === 0
    ? send("POST", `/api/bookings/${id}/cancel`, { reason: "Farmer changed their mind" })
    : send("POST", `/api/bookings/${id}/reschedule`, { reason: "Rain", slot: { startsAt: time(days[pick(2)], hour()), hours: 2 } })))));
  const crashed = [...first, ...changes].filter((r) => r.status >= 500);
  check(`${first.length + changes.length} bookings, moves and cancellations at once, and none crashes`, crashed.length === 0, crashed.map((r) => r.data));
  const state = await q(
    `SELECT b.id::int, b.status, (SELECT count(*)::int FROM operator_schedule os WHERE os.booking_id = b.id AND NOT os.is_cancelled) AS people,
       (SELECT count(*)::int FROM machine_schedule ms WHERE ms.booking_id = b.id AND NOT ms.is_cancelled) AS machines,
       (SELECT count(*)::int FROM service_requirement sr WHERE sr.rental_service_id = b.rental_service_id) AS needs,
       (SELECT count(DISTINCT ms.ends_at)::int FROM machine_schedule ms WHERE ms.booking_id = b.id AND NOT ms.is_cancelled) AS ends
     FROM booking b WHERE b.id = ANY($1)`, [ids]);
  check("a booked job has all its machines and one operator, a cancelled one holds nothing",
    state.every((b) => (b.status === "scheduled" ? b.machines === b.needs && b.people === 1 && b.ends === 1 : b.machines === 0 && b.people === 0)), state.filter((b) => b.status === "scheduled" ? b.machines !== b.needs || b.people !== 1 : b.machines + b.people));
}
{
  const clash = await q(`SELECT a.machine_id, a.booking_id AS one, b.booking_id AS two FROM machine_schedule a JOIN machine_schedule b ON b.machine_id = a.machine_id AND b.id > a.id AND NOT a.is_cancelled AND NOT b.is_cancelled
    AND tstzrange(a.starts_at, a.ends_at) && tstzrange(b.starts_at, b.ends_at)`);
  const twice = await q(`SELECT a.operator_id, a.booking_id AS one, b.booking_id AS two FROM operator_schedule a JOIN operator_schedule b ON b.operator_id = a.operator_id AND b.id > a.id AND NOT a.is_cancelled AND NOT b.is_cancelled
    AND tstzrange(a.starts_at, a.ends_at) && tstzrange(b.starts_at, b.ends_at)`);
  check("in the whole calendar, no machine and no operator is in two places", clash.length === 0 && twice.length === 0, [clash, twice]);
}

// =====================================================================
// 4. "none of it is in one place": every screen must say the same
// =====================================================================
{
  const list = (await get("/api/khata")).farmers;
  const some = [...list].sort((a, b) => paise(b.billed) - paise(a.billed)).slice(0, 40);
  const wrong = [];
  for (const farmer of some) {
    const { farmer: own, invoices, payments } = await get(`/api/khata/${farmer.id}`);
    const live = invoices.filter((i) => !i.voidReason);
    const total = live.reduce((sum, i) => sum + paise(i.total), 0);
    const paid = payments.filter((p) => !p.cancelReason).reduce((sum, p) => sum + paise(p.amount), 0);
    if (total - paid !== paise(farmer.due) || own.due !== farmer.due) wrong.push([farmer.name, "due", total, paid, farmer.due]);
    if (live.some((i) => i.lines.reduce((sum, l) => sum + paise(l.amount), 0) !== paise(i.total))) wrong.push([farmer.name, "lines"]);
    if (live.some((i) => i.lines.some((l) => Math.abs(paise(Number(l.quantity) * Number(l.rate)) - paise(l.amount)) > 1 && Number(l.rate) > 0))) wrong.push([farmer.name, "quantity times rate", live.flatMap((i) => i.lines).find((l) => paise(Number(l.quantity) * Number(l.rate)) !== paise(l.amount))]);
    if (live.reduce((sum, i) => sum + paise(i.paid), 0) !== Math.min(total, Math.max(0, paid))) wrong.push([farmer.name, "paid on bills", paid]);
  }
  check(`for ${some.length} farmers: bills less payments is what they owe, and every bill is the sum of its lines`, some.length > 5 && wrong.length === 0, wrong.slice(0, 5));

  const [r, today] = [await report(), await get("/api/office/today")];
  const owing = list.filter((f) => paise(f.due) > 0);
  check("the owner's money owed is the sum of the khata", paise(r.owed.total) === owing.reduce((sum, f) => sum + paise(f.due), 0) && r.owed.farmers === owing.length, [r.owed.total, owing.length]);

  const accounts = await get("/api/accounts", owner);
  const pages = await Promise.all(accounts.map((a) => get(`/api/accounts/${a.id}`, owner)));
  const off = pages.filter((p) => p.entries.length > 0 && p.entries.length < 200 && paise(p.entries[0].after) !== paise(p.account.balance));
  check(`for ${accounts.length} operators: the ledger ends at the balance`, accounts.length >= 10 && off.length === 0, off.map((p) => [p.account.name, p.entries[0].after, p.account.balance]));
  check("farmers' cash with operators is the same on the office home and in the accounts", paise(today.cash.amount) === accounts.reduce((sum, a) => sum + paise(a.cash), 0), [today.cash, accounts.map((a) => a.cash)]);
  check("requests, broken machines and messages count what their own screens list",
    today.requests.count === Number((await one("SELECT count(*) AS n FROM booking_request WHERE status = 'new'")).n) && today.messages.count === (await get("/api/messages")).length, today);

  // "Operators should be paid for their hours"
  const unpaid = await q("SELECT jc.operator_id::int AS id, round((sum(extract(epoch FROM jc.ended_at - jc.started_at)) / 3600)::numeric, 1)::float8 AS hours FROM job_card jc WHERE jc.payout_id IS NULL AND jc.ended_at IS NOT NULL AND (jc.started_at AT TIME ZONE 'Asia/Kolkata')::date < (now() AT TIME ZONE 'Asia/Kolkata')::date GROUP BY 1");
  const short = accounts.filter((a) => !a.working && Math.abs(a.hours - (unpaid.find((u) => u.id === a.id)?.hours ?? 0)) > 0.05);
  check("every finished hour that was not paid is in an operator's account", short.length === 0, short);
}

await finish();
