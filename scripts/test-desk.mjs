// Checks the way from "the farmer speaks" to "the farmer has a time", through the real API.
//   npm run test:desk        with the app running on a LOCAL database, started with DEMO_LOGIN=on,
//   SARVAM_API_KEY=test SARVAM_URL=http://localhost:4599/sarvam GEMINI_API_KEY=test GEMINI_URL=http://localhost:4599.
//   This script answers in place of Sarvam and Google, so nothing goes online and nothing is paid for.
import { createServer } from "node:http";
import { base, check, code, finish, nextDay, one, operatorCookie, q, send, services } from "./test-help.mjs";

let answer = {};
let status = 200;
const asked = [];
// What Sarvam answers. It starts with no credit left, so that Gemini hears the recording itself.
let sarvam = { status: 402, transcript: "" };
const written = [];
const google = createServer((request, response) => {
  let body = "";
  request.on("data", (part) => (body += part));
  request.on("end", () => {
    if (request.url === "/sarvam") {
      written.push({ key: request.headers["api-subscription-key"], body });
      const now = typeof sarvam === "function" ? sarvam() : sarvam;
      response.writeHead(now.status, { "Content-Type": "application/json" });
      return response.end(JSON.stringify(now.status === 200 ? { transcript: now.transcript, language_code: "hi-IN" } : { error: { code: "x", message: now.message ?? "No credits available." } }));
    }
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
const person = await one("SELECT full_name AS name, phone FROM farmer WHERE id = $1", [farmerId]);
check("the demo opens only a farmer of the demo data", person.phone.startsWith("70000"), person);
const field = await one("SELECT id::int, area_acres::float8 AS acres FROM field WHERE farmer_id = $1 ORDER BY label, id LIMIT 1", [farmerId]);

// 2. Speaking
const tomorrow = new Date(Date.parse(today) + 86_400_000).toISOString().slice(0, 10);
answer = { heard: "कल 5 एकड़ गेहूं की कटाई करवानी है", serviceCode: "combine_harvester", crop: "wheat", day: tomorrow, amount: 5, unit: "acre", fieldId: field.id };
const spoken = await speak(`/api/f/${token}/listen`);
check("the farmer's words come back with the form filled in", spoken.status === 200 && spoken.data.heard === answer.heard && spoken.data.serviceCode === "combine_harvester" && spoken.data.inDays === 1 && spoken.data.quantity.amount === 5 && spoken.data.fieldId === field.id, spoken.data);
const sent = asked.at(-1);
check("Google is asked to keep nothing, and gets the recording as it is", sent.store === false && sent.input[1].data === Buffer.from(webm).toString("base64") && sent.input[1].mime_type === "audio/webm", sent);
check("with no Sarvam credit it is asked once, not again and again, and Gemini hears it instead", written.length === 1, written.length);
check("the farmer's name and phone are not sent along", !JSON.stringify(sent).includes(person.phone) && !JSON.stringify(sent).includes(person.name));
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

// The usual way: Sarvam writes, our own rules read, and Gemini is asked only for what is left.
let voice = 10;
const newVoice = () => new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 9, 9, voice++]);
const hear = async (transcript, path = "/api/listen", as = cookie, bytes = newVoice()) => {
  sarvam = { status: 200, transcript };
  const before = [asked.length, written.length];
  const r = await speak(path, bytes, as);
  return { ...r, gemini: asked.length - before[0], sarvam: written.length - before[1] };
};
const own = `/api/f/${token}/listen`;
const clear = await hear("कल 5 एकड़ गेहूँ की कटाई करवानी है।", own, "");
check("a clear sentence fills the form and never costs a Gemini call", clear.gemini === 0 && clear.sarvam === 1 && clear.data.serviceCode === "combine_harvester" && clear.data.crop === "wheat" && clear.data.inDays === 1 && clear.data.quantity.amount === 5, clear);
check("Sarvam gets the newest model, the right key and hints", written.at(-1).key === "test" && written.at(-1).body.includes("saaras:v4") && written.at(-1).body.includes("रोटावेटर"));
check("and not the farmer's name or phone", !written.at(-1).body.includes(person.name) && !written.at(-1).body.includes(person.phone));
const twice = newVoice();
await hear("कल जुताई करवानी है", "/api/listen", cookie, twice);
const again = await hear("something else", "/api/listen", cookie, twice);
check("the same recording is not paid for twice", again.sarvam === 0 && again.data.serviceCode === "tractor_rotavator", again);
answer = { fullName: "Ramesh Patel", serviceCode: "straw_reaper" };
const caller = await hear("नंबर लिखिए 9876501234। राऊ गाँव से रमेश पटेल, कल 3 घंटे रोटावेटर चाहिए।");
check("for a new caller Gemini is asked for the name only", caller.gemini === 1 && Object.keys(asked.at(-1).response_format.schema.properties).join() === "fullName" && caller.data.fullName === "Ramesh Patel", asked.at(-1).response_format);
check("it gets the words, not the sound, and not the phone number", asked.at(-1).input.length === 1 && asked.at(-1).input[0].type === "text" && !JSON.stringify(asked.at(-1)).includes("9876501234"), asked.at(-1).input);
check("the rules win over Gemini", caller.data.serviceCode === "tractor_rotavator" && caller.data.villageId === rau && caller.data.phone === "9876501234", caller.data);
const regular = await hear("नंबर 7000000061, कल 3 घंटे रोटावेटर चाहिए।");
check("a farmer we know needs no Gemini", regular.gemini === 0 && regular.data.phone === "7000000061", regular);
const crowd = await hear("कल 5 एकड़ गेहूँ की कटाई करवानी है। सोयाबीन की बोवनी।", own, "");
check("a second voice in the background is not guessed at, Gemini decides", crowd.gemini === 1 && crowd.data.serviceCode === "straw_reaper" && crowd.data.quantity.amount === 5, crowd);
status = 500;
const alone = await hear("अगले हफ्ते 5 एकड़ गेहूँ की कटाई", own, "");
check("when Gemini is down the rest of the form is still filled", alone.status === 200 && alone.data.serviceCode === "combine_harvester" && alone.data.inDays === undefined, alone);
status = 200;
check("silence says so and costs no Gemini call", await hear("", own, "").then((r) => is(r, 400, "NOTHING_HEARD") && r.gemini === 0));
check("so does a lone name that noise turned into", await hear("हातोद।", own, "").then((r) => is(r, 400, "NOTHING_HEARD") && r.gemini === 0));
let turn = 0;
const start = written.length;
sarvam = () => (turn++ === 0 ? { status: 503, message: "busy" } : { status: 200, transcript: "कल जुताई करवानी है" });
const busy = await speak("/api/listen", newVoice(), cookie);
check("when Sarvam is busy it is asked once more", busy.status === 200 && busy.data.serviceCode === "tractor_rotavator" && written.length - start === 2, busy);
await q("DELETE FROM audit_log WHERE action IN ('farmer.spoke', 'office.spoke')");
sarvam = { status: 200, transcript: "कल जुताई करवानी है" };
const many = await Promise.all(Array.from({ length: 24 }, () => speak(`/api/f/${token}/listen`)));
check("one farmer can speak 20 times an hour, even all at once", many.filter((r) => r.status === 200).length === 20 && many.filter((r) => r.status === 429).length === 4, many.map((r) => r.status));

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
  const body = { ...work, newFarmer: { fullName: "Desk Farmer", phone, villageId: rau }, newField, preferredDate: on, channel: "call", startedAgo: 60, slot: slotOf(free), note: "Gate locked, call first", said: "Two hours of tilling" };
  const saved = await send("POST", "/api/bookings/desk", body);
  const row = await one("SELECT b.booking_request_id::int AS request, f.full_name AS name, fi.area_acres::float8 AS acres FROM booking b JOIN farmer f ON f.id = b.farmer_id JOIN field fi ON fi.id = b.field_id WHERE b.id = $1", [saved.data.id]);
  check("a new farmer and field are saved with the booking", saved.status === 200 && row.name === "Desk Farmer" && row.acres === 4, [saved.data, row]);
  check("their earlier missed call is the one answered", row.request === first.data.request.id && saved.data.waitedSeconds >= 1_790, [row, saved.data]);
  const kept = await one("SELECT note FROM booking_request WHERE id = $1", [row.request]);
  check("what staff heard and wrote stays with the earlier request", kept.note === "Two hours of tilling\nGate locked, call first", kept);
  const operator = await one("SELECT u.phone FROM operator_schedule os JOIN app_user u ON u.id = os.operator_id WHERE os.booking_id = $1 AND NOT os.is_cancelled", [saved.data.id]);
  const login = await send("POST", "/api/auth/login", { phone: operator.phone, pin: process.env.DEMO_PIN || "1234" }, "");
  const job = await send("GET", `/api/jobs/${saved.data.id}`, undefined, login.headers.getSetCookie()[0].split(";")[0]);
  check("the operator sees the note", job.data.note === "Gate locked, call first", job.data);
  check("staff see it on the board", (await send("GET", `/api/board/bookings/${saved.data.id}`)).data.note === "Gate locked, call first");
  check("the farmer's page does not show it", !(await (await fetch(base + saved.data.farmerPage)).text()).includes("Gate locked"));
  const about = (await send("GET", `/api/farmers/lookup?phone=${phone}`)).data.farmer.about;
  check("the form tells what a farmer already has", about.bookings.length === 1 && about.bookings[0].id === saved.data.id && about.bookings[0].startsAt !== null && about.requests.length === 0 && Number(about.due) === 0 && about.overdueSince === null, about);
  await send("POST", "/api/requests", { channel: "missed_call", callerPhone: phone });
  check("and what they ask for next", (await send("GET", `/api/farmers/lookup?phone=${phone}`)).data.farmer.about.requests.length === 1);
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
// 6. Several machines in one go: each is a request of its own, so each gets its own time
{
  const on = nextDay();
  const sendAll = (body) => send("POST", `/api/f/${token}/requests`, { fieldId: field.id, crop: "wheat", preferredDate: on, ...body }, "");
  const works = [{ serviceId: services.tractor_rotavator, machines: 2, estimatedQuantity: 4 }, { serviceId: services.combine_harvester, machines: 1, estimatedQuantity: 3 }];
  const all = await sendAll({ works });
  const list = (await send("GET", "/api/requests?status=new")).data.items;
  const tractors = (all.data.ids ?? []).map((id) => list.find((r) => r.id === id)).filter((r) => r?.asked.serviceId === services.tractor_rotavator);
  check("2 tractors and a harvester are three requests", all.status === 200 && all.data.ids.length === 3 && tractors.length === 2, all.data);
  check("the two tractors share the 4 hours", tractors.every((r) => r.asked.estimatedQuantity === 2 && r.asked.machines === 2) && tractors.map((r) => r.asked.machine).sort().join() === "1,2", tractors);
  const second = await sendAll({ works });
  check("sending it again adds nothing", second.data.again === true && second.data.ids.join() === all.data.ids.join(), second.data);
  const approveOne = async (r) => { const free = await suggest({ preferredDate: on }); return send("POST", "/api/bookings/desk", { ...work, farmerId, fieldId: field.id, preferredDate: on, requestId: r.id, slot: slotOf(free.data) }); };
  const [one1, two2] = [await approveOne(tractors[0]), await approveOne(tractors[1])];
  check("staff give both tractors a time", one1.status === 200 && two2.status === 200 && one1.data.id !== two2.data.id, [one1.data, two2.data]);
  const used = await q("SELECT machine_id FROM machine_schedule WHERE booking_id = ANY($1) AND NOT is_cancelled", [[one1.data.id, two2.data.id]]);
  check("they are different machines", used.length === 4 && new Set(used.map((r) => r.machine_id)).size === 4, used);
  check("approving one of them again is refused", (await approveOne(tractors[1])).status === 409);
  check("a third is refused", is(await send("POST", "/api/bookings/desk", { ...work, farmerId, fieldId: field.id, preferredDate: on }), 409, "SAME_BOOKING"));
  check("asking again for tractors already booked says so", is(await sendAll({ works: [works[0]] }), 409, "ALREADY_BOOKED"));
  const count = async () => (await one("SELECT count(*)::int AS n FROM booking_request WHERE farmer_id = $1", [farmerId])).n;
  const had = await count();
  check("nothing chosen, or too many of one, is refused", is(await sendAll({ works: [] }), 400, "CHECK_FORM") && is(await sendAll({ works: [{ ...works[0], machines: 4 }] }), 400, "CHECK_FORM"));
  check("3 harvesters are refused, because we own 2", is(await sendAll({ preferredDate: nextDay(), works: [{ ...works[1], machines: 3 }] }), 400, "CHECK_FORM") && (await count()) === had);
  check("when one part is wrong, none is saved", is(await sendAll({ preferredDate: nextDay(), works: [works[0], { serviceId: services.small_tools }] }), 400, "CHECK_FORM") && (await count()) === had);
}
{
  const ask = (works) => send("POST", `/api/f/${token}/requests`, { fieldId: field.id, crop: "wheat", preferredDate: nextDay(), works }, "");
  const split = await ask([{ serviceId: services.tractor_rotavator, machines: 3, estimatedQuantity: 1 }]);
  const parts = await q("SELECT (details->>'estimatedQuantity')::numeric AS part FROM audit_log WHERE action = 'request.from_link' AND entity_id = ANY($1)", [split.data.ids ?? []]);
  check("farmer requests preserve the full hour across three machines", parts.map(p => Number(p.part)).sort().join() === "0.33,0.33,0.34", parts);
}
// 7. A sarpanch's request is for the whole group
{
  const phone = newPhone();
  const group = (await send("POST", "/api/groups", { name: `Desk group ${phone}`, villageId: rau })).data;
  const leader = (await send("POST", "/api/bookings/desk", { ...work, preferredDate: nextDay(), newFarmer: { fullName: "Sarpanch", phone, villageId: rau }, newField })).data;
  const farmer = await one("SELECT farmer_id::int AS id, field_id::int AS field FROM booking WHERE id = $1", [leader.id]);
  const called = new Date(Date.now() - 7_200_000).toISOString();
  const noted = await send("POST", "/api/requests", { channel: "group", callerPhone: phone, farmerGroupId: group.id, calledAt: called });
  check("a group request is saved", noted.status === 201, noted);
  const asking = { id: noted.data.request.id };
  await send("POST", "/api/bookings/desk", { ...work, preferredDate: nextDay(), farmerId: farmer.id, fieldId: farmer.field });
  const open = await one("SELECT status FROM booking_request WHERE id = $1", [asking.id]);
  check("the sarpanch's own booking leaves the group's request open", open.status === "new", open);
  const all = await send("POST", `/api/groups/${group.id}/book`, { serviceId: services.tractor_rotavator, preferredDate: nextDay(), requestId: asking.id, rows: [{ farmerId: farmer.id, fieldId: farmer.field, crop: "wheat", estimatedQuantity: 1 }] });
  const kept = await one("SELECT b.queued_at = r.received_at AS same, r.status FROM booking b JOIN booking_request r ON r.id = b.booking_request_id WHERE r.id = $1", [asking.id]);
  check("booking the group answers it, and the families keep its place", all.status < 300 && kept?.same && kept.status === "booked", [all, kept]);
}
// 8. What if it rains
{
  await send("POST", "/api/bookings/desk", { serviceId: services.seed_drill, crop: "soybean", estimatedQuantity: 4, preferredDate: nextDay(), newFarmer: { fullName: "Sowing Farmer", phone: newPhone(), villageId: rau }, newField });
  const villageIds = (await q("SELECT DISTINCT f.village_id::int AS id FROM booking b JOIN field f ON f.id = b.field_id JOIN rental_service rs ON rs.id = b.rental_service_id WHERE b.status = 'queued' AND rs.code = 'seed_drill' AND b.crop = 'soybean'")).map((v) => v.id);
  const count = async () => (await one("SELECT (SELECT count(*) FROM machine_schedule)::int + (SELECT count(*) FROM audit_log)::int + (SELECT count(*) FROM booking WHERE status = 'scheduled')::int AS n")).n;
  const before = await count();
  const plan = await send("POST", "/api/rain/what-if", { villageIds, rainDay: tomorrow });
  check("the rain plan lists everyone who waits to sow", plan.status === 200 && plan.data.rows.length > 0 && plan.data.rows.some((row) => row.job), plan.data);
  check("and saves nothing", (await count()) === before);
  check("only the office sees it", (await send("POST", "/api/rain/what-if", { villageIds, rainDay: tomorrow }, operatorCookie)).status === 403);
}
google.close();
google.closeAllConnections();
await finish();
