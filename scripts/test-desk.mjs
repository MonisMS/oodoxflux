// Checks the way from "the farmer speaks" to "the farmer has a time", through the real API.
//   npm run test:desk        with the app running on a LOCAL database, started with DEMO_LOGIN=on,
//   GEMINI_API_KEY=test GEMINI_URL=http://localhost:4599. This script answers in place of Google, so nothing goes online.
import { createServer } from "node:http";
import { base, check, code, finish, nextDay, one, operatorCookie, q, send, services } from "./test-help.mjs";

let answer = {};
let status = 200;
const asked = [];
const google = createServer((request, response) => {
  let body = "";
  request.on("data", (part) => (body += part));
  request.on("end", () => {
    asked.push({ key: request.headers["x-goog-api-key"], ...JSON.parse(body) });
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ status: "completed", steps: [{ type: "thought" }, { type: "model_output", content: [{ type: "text", text: typeof answer === "string" ? answer : JSON.stringify(answer) }] }] }));
  });
}).listen(4599);

const cookie = (await send("POST", "/api/auth/login", { phone: "9000000021", pin: process.env.DEMO_PIN || "1234" }, "")).headers.getSetCookie()[0].split(";")[0];
const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4]);
const speak = async (path, bytes = webm, as = "") => {
  const response = await fetch(base + path, { method: "POST", headers: { cookie: as, "Content-Type": "audio/webm" }, body: bytes });
  return { status: response.status, data: await response.json().catch(() => null) };
};
const is = (r, wantedStatus, wanted) => r.status === wantedStatus && code(r) === wanted;
let phones = 6200000000 + (Date.now() % 90_000_000);
const newPhone = () => String(phones++);
const rau = (await one("SELECT id FROM village WHERE name = 'Rau'")).id;
const newField = { villageId: rau, label: "Near the canal", enteredArea: "4", enteredUnit: "acre" };
const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const work = { serviceId: services.tractor_rotavator, crop: "wheat", estimatedQuantity: 2 };
const suggest = (more) => send("POST", "/api/bookings/suggest", { serviceId: services.tractor_rotavator, villageId: rau, crop: "wheat", quantity: 2, ...more });
const slotOf = (s) => ({ startsAt: s.job.startsAt, hours: s.hours, machineIds: s.job.machineIds, ...(s.job.operatorId === null ? {} : { operatorId: s.job.operatorId }) });

// 1. The demo's farmer button
const demo = await send("POST", "/api/auth/demo", { role: "farmer" }, "");
check("the Farmer button opens a farmer's page", demo.status === 200 && /^\/f\/\d+-\d+-[\w-]{22}$/.test(demo.data.home), demo.data);
check("it signs nobody in", demo.headers.getSetCookie().length === 0);
const page = await fetch(base + demo.data.home);
check("that page opens without a login", page.status === 200);
const token = demo.data.home.slice(3);
const farmerId = Number(token.split("-")[0]);
const field = await one("SELECT id::int, area_acres::float8 AS acres FROM field WHERE farmer_id = $1 ORDER BY label, id LIMIT 1", [farmerId]);

// 2. Speaking
const tomorrow = new Date(Date.parse(today) + 86_400_000).toISOString().slice(0, 10);
answer = { heard: "कल 5 एकड़ गेहूं की कटाई करवानी है", serviceCode: "combine_harvester", crop: "wheat", day: tomorrow, amount: 5, unit: "acre", fieldId: field.id };
const spoken = await speak(`/api/f/${token}/listen`);
check("the farmer's words come back with the form filled in", spoken.status === 200 && spoken.data.heard === answer.heard && spoken.data.serviceCode === "combine_harvester" && spoken.data.inDays === 1 && spoken.data.quantity.amount === 5 && spoken.data.fieldId === field.id, spoken.data);
const sent = asked.at(-1);
check("Google is asked to keep nothing, and gets the recording as it is", sent.store === false && sent.input[1].data === Buffer.from(webm).toString("base64") && sent.input[1].mime_type === "audio/webm", sent);
check("the farmer's name and phone are not sent along", !JSON.stringify(sent).includes("7000000061") && !JSON.stringify(sent).includes("Rathore"));
check("nothing reaches the office before the farmer sends it", (await one("SELECT count(*)::int AS n FROM booking_request WHERE farmer_id = $1 AND status = 'new'", [farmerId])).n === 0);
answer = { heard: "something", villageId: 99999, fieldId: 99999, day: "2020-01-01", phone: "12", crop: "rice", amount: -4, unit: "acre" };
const wrong = await speak("/api/listen", webm, cookie);
check("answers that make no sense are left empty", wrong.status === 200 && JSON.stringify(wrong.data) === JSON.stringify({ heard: "something" }), wrong.data);
answer = { heard: "" };
check("silence says so", is(await speak("/api/listen", webm, cookie), 400, "NOTHING_HEARD"));
answer = "not json";
check("a broken answer is a clear message", is(await speak("/api/listen", webm, cookie), 502, "LISTEN_FAILED"));
status = 500;
check("so is an outage", is(await speak("/api/listen", webm, cookie), 502, "LISTEN_FAILED"));
status = 200;
answer = { heard: "ok" };
const before = asked.length;
check("a file that is not audio is refused", is(await speak("/api/listen", new Uint8Array([1, 2, 3, 4, 5]), cookie), 400, "BAD_AUDIO_TYPE"));
check("a stranger cannot use the office's microphone", (await speak("/api/listen")).status === 401);
check("nor an operator", (await speak("/api/listen", webm, operatorCookie)).status === 403);
check("a wrong farmer page is refused", (await speak(`/api/f/${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}/listen`)).status === 404);
check("and none of these reached Google", asked.length === before);
const many = await Promise.all(Array.from({ length: 24 }, () => speak(`/api/f/${token}/listen`)));
check("one farmer can speak 20 times an hour, even all at once", many.filter((r) => r.status === 200).length === 19 && many.filter((r) => r.status === 429).length === 5, many.map((r) => r.status));

// 3. The farmer sends it, staff approve it, the farmer sees it
const day = nextDay();
const request = await send("POST", `/api/f/${token}/requests`, { serviceId: services.tractor_rotavator, fieldId: field.id, crop: "wheat", preferredDate: day, estimatedQuantity: 2, note: "दो घंटे जुताई" }, "");
check("the farmer sends the request", request.status === 200 && request.data.again === false, request.data);
const listed = (await send("GET", "/api/requests?status=new")).data.items.find((r) => r.id === request.data.id);
check("staff get everything the farmer chose", listed?.asked?.estimatedQuantity === 2 && listed.asked.fieldId === field.id && listed.note === "दो घंटे जुताई", listed);
const form = await (await fetch(`${base}/office/new-booking?request=${request.data.id}`, { headers: { cookie } })).text();
check("the one form opens filled in", form.includes("दो घंटे जुताई"));
const best = await suggest({ preferredDate: day });
check("it offers a time, machines and an operator", best.status === 200 && best.data.hours === 2 && best.data.job.machineIds.length > 0 && best.data.job.operatorId > 0 && best.data.job.startsAt >= `${day}T00:30`, best.data);
check("offering a time saves nothing", (await one("SELECT count(*)::int AS n FROM booking WHERE preferred_date = $1", [day])).n === 0);
const approve = () => send("POST", "/api/bookings/desk", { ...work, farmerId, fieldId: field.id, preferredDate: day, requestId: request.data.id, slot: slotOf(best.data) });
const taps = await Promise.all([approve(), approve()]);
const approved = taps.find((r) => r.status === 200);
check("two taps on Approve make one booking", taps.filter((r) => r.status === 200).length === 1 && taps.some((r) => r.status === 409), taps.map((r) => r.data));
check("it has its time at once", approved.data.status === "scheduled" && approved.data.waitedSeconds >= 0 && approved.data.waitedSeconds < 120, approved.data);
check("the request is answered", (await one("SELECT status FROM booking_request WHERE id = $1", [request.data.id])).status === "booked");
check("the farmer's message is ready", (await one("SELECT count(*)::int AS n FROM notification_outbox WHERE dedupe_key LIKE $1", [`booking_confirmed:${approved.data.id}:%`])).n === 1);
const mine = await one("SELECT to_char(min(starts_at + make_interval(mins => travel_minutes::int)) AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI') AS at FROM machine_schedule WHERE booking_id = $1 AND NOT is_cancelled", [approved.data.id]);
check("it is the time that was shown", best.data.job.startsAt.startsWith(mine.at), [mine, best.data.job.startsAt]);
check("the farmer's page is the one staff can open", approved.data.farmerPage === demo.data.home);
check("office home shows how long it took", /speed/.test(await (await fetch(`${base}/office`, { headers: { cookie } })).text()));

// 4. A call from someone new: farmer, field, request and booking in one step
{
  const phone = newPhone();
  const first = await send("POST", "/api/requests", { channel: "missed_call", callerPhone: phone, calledAt: new Date(Date.now() - 30 * 60_000).toISOString() });
  const on = nextDay();
  const { data: free } = await suggest({ preferredDate: on });
  const body = { ...work, newFarmer: { fullName: "Desk Farmer", phone, villageId: rau }, newField, preferredDate: on, channel: "call", startedAgo: 60, slot: slotOf(free) };
  const saved = await send("POST", "/api/bookings/desk", body);
  const row = await one("SELECT b.booking_request_id::int AS request, f.full_name AS name, fi.area_acres::float8 AS acres FROM booking b JOIN farmer f ON f.id = b.farmer_id JOIN field fi ON fi.id = b.field_id WHERE b.id = $1", [saved.data.id]);
  check("a new farmer and field are saved with the booking", saved.status === 200 && row.name === "Desk Farmer" && row.acres === 4, [saved.data, row]);
  check("their earlier missed call is the one answered", row.request === first.data.request.id && saved.data.waitedSeconds >= 1_790, [row, saved.data]);
  check("the same new farmer twice is refused", is(await send("POST", "/api/bookings/desk", body), 409, "PHONE_EXISTS"));

  const other = newPhone();
  const taken = await send("POST", "/api/bookings/desk", { ...body, newFarmer: { fullName: "Late Farmer", phone: other, villageId: rau } });
  check("a time taken a moment ago is refused", is(taken, 409, "SLOT_NOT_FREE"), taken.data);
  check("and nothing of it is saved", (await q("SELECT 1 FROM farmer WHERE phone = $1", [other])).length === 0 && (await q("SELECT 1 FROM booking_request WHERE caller_phone = $1", [other])).length === 0);
  const { data: next } = await suggest({ preferredDate: on, after: new Date(Date.parse(free.job.startsAt) + 1_800_000).toISOString() });
  check("a later time can be shown", Date.parse(next.job.startsAt) > Date.parse(free.job.startsAt), [free.job, next.job]);
  const waits = await send("POST", "/api/bookings/desk", { ...body, slot: undefined, newFarmer: { fullName: "Waiting Farmer", phone: other, villageId: rau } });
  check("or the farmer joins the waiting list", waits.data.status === "queued" && waits.data.queuePosition > 0, waits.data);
}
{
  const phone = newPhone();
  const tool = await send("POST", "/api/bookings/desk", { serviceId: services.small_tools, toolKind: "water_pump", estimatedQuantity: 2, preferredDate: nextDay(), newFarmer: { fullName: "Tool Farmer", phone, villageId: rau }, channel: "walk_in" });
  check("a tool needs no field", tool.status === 200 && tool.data.status === "queued", tool.data);
  check("no farmer at all is refused", is(await send("POST", "/api/bookings/desk", { ...work, preferredDate: nextDay() }), 400, "CHECK_FORM"));
  check("tools get no time", is(await suggest({ serviceId: services.small_tools, preferredDate: nextDay() }), 400, "TOOLS_ARE_LENT"));
}
// 5. The same rules as everywhere else
{
  const long = await suggest({ serviceId: services.combine_harvester, quantity: 5, preferredDate: nextDay() });
  check("acres become hours by the machine's speed: 5 acres at half an hour each", long.data.hours === 2.5, long.data);
  const villages = await q("SELECT id FROM village ORDER BY id");
  const rain = await Promise.all(villages.map(({ id }) => suggest({ serviceId: services.seed_drill, crop: "soybean", quantity: 4, villageId: id, preferredDate: today })));
  check("soybean waits in a village without 100 mm of rain", rain.every((r) => r.status === 200 && (r.data.why !== "RAIN" || (r.data.rainMm < 100 && r.data.job === null))), rain.map((r) => r.data));
  const soon = await suggest({ preferredDate: today });
  check("a time today leaves half an hour to set off, on the half hour", soon.data.job && Date.parse(soon.data.job.startsAt) >= Date.now() + 30 * 60_000 && Date.parse(soon.data.job.startsAt) % 1_800_000 === 0, soon.data);
  check("only the office can ask for times", (await send("POST", "/api/bookings/suggest", {}, operatorCookie)).status === 403 && (await send("POST", "/api/bookings/desk", {}, operatorCookie)).status === 403);
}
google.close();
google.closeAllConnections();
await finish();
