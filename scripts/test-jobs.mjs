// Checks an operator's job from start to the farmer's answer, through the real API.
//   npm run test:jobs        with the app running on a LOCAL database. It adds rows: run npm run db:reset after it.
// Lines in "quotes" come from the problem statement.
import pg from "pg";

const base = process.argv[2] ?? "http://localhost:3000";
const url = new URL(process.env.DATABASE_URL);
if (!["localhost", "127.0.0.1"].includes(url.hostname)) throw new Error("This test changes data: use a local database");
const db = new pg.Client({ connectionString: url.href });
await db.connect();
const q = async (text, values) => (await db.query(text, values)).rows;
const one = async (text, values) => (await q(text, values))[0];
let failed = 0;
const check = (name, ok, detail) => {
  if (!ok) failed += 1;
  console.log(ok ? "PASS" : "FAIL", name, ok ? "" : (JSON.stringify(detail) ?? ""));
};
const send = async (as, method, path, body, more = {}) => {
  const raw = body instanceof Uint8Array;
  const response = await fetch(base + path, {
    method,
    redirect: "manual",
    headers: { cookie: as, ...more, ...(body ? { "Content-Type": raw ? "image/jpeg" : "application/json" } : {}) },
    body: raw ? body : body && JSON.stringify(body),
  });
  const bytes = Buffer.from(await response.arrayBuffer());
  let data = null;
  try {
    data = JSON.parse(bytes.toString());
  } catch {}
  return { status: response.status, headers: response.headers, bytes, data };
};
const login = async (phone) =>
  (await send("", "POST", "/api/auth/login", { phone, pin: process.env.DEMO_PIN || "1234" })).headers.getSetCookie()[0].split(";")[0];
const code = (r) => r.data?.error?.code;
const fields = (r) => Object.keys(r.data?.error?.fields ?? {});
const is = (r, status, wanted) => r.status === status && code(r) === wanted;
const same = (a, b) => Number(a) === Number(b);

const [staff, operator, other] = [await login("9000000021"), await login("9000000031"), await login("9000000032")];
const idOf = async (phone) => Number((await one("SELECT id FROM app_user WHERE phone = $1", [phone])).id);
const [operatorId, otherId] = [await idOf("9000000031"), await idOf("9000000032")];
const services = Object.fromEntries((await q("SELECT id, code FROM rental_service")).map((r) => [r.code, r.id]));

// Each job gets its own far-away day, so jobs do not get in each other's way.
let days = 45;
const nextDay = () => new Date(Date.now() + 5.5 * 3_600_000 + days++ * 86_400_000).toISOString().slice(0, 10);
const used = [];
/** Staff book a job for our operator. Work left open by an earlier test is closed first, unless `keepOpen`. */
async function newJob({ service = "tractor_rotavator", machine = "TR-02", hours = 5, by = operatorId, keepOpen = false, more = {} } = {}) {
  if (!keepOpen) await q("UPDATE job_card SET started_at = least(started_at, now() - interval '1 hour'), ended_at = now(), hour_meter_end = hour_meter_start WHERE ended_at IS NULL");
  const day = nextDay();
  const farmer = await one(
    `SELECT f.id AS "farmerId", fi.id AS "fieldId" FROM farmer f JOIN field fi ON fi.farmer_id = f.id JOIN village v ON v.id = fi.village_id
     WHERE v.name = 'Rau' AND NOT f.id = ANY($1::bigint[]) AND f.farmer_group_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM booking b WHERE b.farmer_id = f.id AND b.status IN ('queued', 'scheduled')) LIMIT 1`,
    [used],
  );
  used.push(farmer.farmerId);
  const m = await one("SELECT id, engine_hours::float8 AS meter FROM machine WHERE code = $1", [machine]);
  const made = await send(staff, "POST", "/api/bookings", {
    farmerId: Number(farmer.farmerId), fieldId: Number(farmer.fieldId), serviceId: services[service], crop: "wheat", preferredDate: day, estimatedQuantity: hours,
    slot: { startsAt: `${day}T09:00:00+05:30`, hours, machineIds: [m.id], operatorId: by }, ...more,
  });
  if (made.status !== 200) throw new Error(`Could not book a job: ${JSON.stringify(made.data)}`);
  return { id: made.data.id, day, machineId: m.id, machine, meter: m.meter };
}
const act = (job, what, body = {}, as = operator) => send(as, "POST", `/api/jobs/${job.id}/${what}`, body);
const get = (job, as = operator) => send(as, "GET", `/api/jobs/${job.id}`);
const card = (job) => one("SELECT * FROM job_card WHERE booking_id = $1", [job.id]);
const billable = (job) => one("SELECT * FROM job_card_billable WHERE booking_id = $1", [job.id]);
const engine = async (job) => (await one("SELECT engine_hours::float8 AS h FROM machine WHERE id = $1", [job.machineId])).h;
/** Straw reaper requests made after a harvest. */
const straw = (job) => q("SELECT r.status, s.code AS service, (SELECT id FROM booking WHERE field_id = h.field_id AND rental_service_id = s.id AND created_at > h.created_at LIMIT 1) AS booking FROM booking_request r JOIN rental_service s ON s.id = r.rental_service_id JOIN booking h ON h.id = r.parent_booking_id WHERE r.channel = 'system_followup' AND r.parent_booking_id = $1", [job.id]);
/** A small file that starts like a real JPEG. `n` makes each one different. */
const photo = (n = 1) => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, n, n, n, n, 0xff, 0xd9]);
const started = async (options) => {
  const job = await newJob(options);
  job.start = await act(job, "start", { hourMeterStart: job.meter });
  return job;
};
const ready = async (options) => {
  const job = await started(options);
  job.photo = await act(job, "photos", photo());
  return job;
};
const work = (job, hours, more = {}) => ({ hourMeterEnd: job.meter + hours, acres: 3, ...more });
const finished = async (hours, more, options) => {
  const job = await ready(options);
  job.finish = await act(job, "finish", work(job, hours, more));
  return job;
};

// ---------- An operator sees only their own jobs ----------
{
  const job = await newJob();
  const list = (as, day) => send(as, "GET", `/api/jobs?date=${day}`);
  const mine = await list(operator, job.day);
  const row = mine.data?.jobs?.find((j) => j.id === job.id);
  check("the operator sees the job on its day", row !== undefined, mine.data);
  check("with the way to the village, and what the tractor pulls", row?.latitude > 20 && row.longitude > 70 && "pulls" in row, row);
  check("with the farmer, village, field, machine and its meter", Boolean(row?.farmerName && row.farmerPhone && row.villageName && row.fieldLabel && row.machineCode === "TR-02" && same(row.machineMeter, job.meter)), row);
  check("a job not started yet says so", row?.stage === "scheduled", row);
  const eve = new Date(Date.parse(`${job.day}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const before = (await list(operator, eve)).data;
  check("the day before, it is already in the list of the next days", before?.next?.some((j) => j.id === job.id) && !before.jobs.some((j) => j.id === job.id), before);
  const theirs = await list(other, job.day);
  check("another operator does not see it", theirs.status === 200 && !theirs.data.jobs.some((j) => j.id === job.id), theirs.data);
  check("another operator cannot open it", is(await get(job, other), 404, "NOT_FOUND"));
  check("another operator cannot start it", is(await act(job, "start", { hourMeterStart: job.meter }, other), 404, "NOT_FOUND"));
  check("the office cannot start a job for the operator", is(await act(job, "start", { hourMeterStart: job.meter }, staff), 403, "NOT_ALLOWED"));
  check("nobody can start it without signing in", is(await act(job, "start", { hourMeterStart: job.meter }, ""), 401, "SIGN_IN"));
  check("a job number that does not exist is not found", is(await get({ id: 99999999 }), 404, "NOT_FOUND"));
  await act(job, "start", { hourMeterStart: job.meter });
  const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  const open = await list(operator, today);
  check("a job left open stays on the list on other days", Boolean(open.data?.jobs?.some((j) => j.id === job.id)), open.data);
}
// ---------- "the start ... hour meter readings" ----------
{
  const job = await newJob();
  check("no photo, diesel or finish before the start", (await Promise.all([
    act(job, "photos", photo()), act(job, "fuel", { litres: 20, amount: 1900, hourMeter: job.meter }), act(job, "finish", work(job, 5)),
  ])).every((r) => is(r, 409, "JOB_NOT_STARTED")));
  const empty = await act(job, "start", {});
  check("the start meter is needed", is(empty, 400, "CHECK_FORM") && fields(empty).includes("hourMeterStart"), empty.data);
  const slip = await act(job, "start", { hourMeterStart: job.meter + 5000 });
  check("a start reading far from the machine's meter is refused", is(slip, 400, "METER_START") && fields(slip).includes("hourMeterStart"), slip.data);
  const taps = await Promise.all([1, 2, 3].map(() => act(job, "start", { hourMeterStart: job.meter })));
  check("tapping Start three times starts it once", taps.every((r) => r.status === 200 && r.data.stage === "started"), taps.map((r) => r.data));
  const saved = await card(job);
  check("the start meter is saved with the machine and operator", saved && same(saved.hour_meter_start, job.meter) && saved.machine_id === job.machineId && same(saved.operator_id, operatorId), saved);
  check("the booking is now in progress", (await one("SELECT status FROM booking WHERE id = $1", [job.id])).status === "in_progress");
  check("staff can no longer cancel it", is(await send(staff, "POST", `/api/bookings/${job.id}/cancel`, { reason: "Farmer changed mind" }), 409, "JOB_STARTED"));
}
{
  const job = await newJob();
  await send(staff, "POST", `/api/bookings/${job.id}/cancel`, { reason: "Farmer changed mind" });
  check("a cancelled job cannot be started", is(await act(job, "start", { hourMeterStart: job.meter }), 404, "NOT_FOUND"));
}
// ---------- "every diesel fill should be noted against the machine and the job" ----------
{
  const job = await started();
  const fill = { litres: 25.5, amount: "2409.75", hourMeter: job.meter + 1 };
  const taps = await Promise.all([act(job, "fuel", fill), act(job, "fuel", fill)]);
  const saved = () => q("SELECT * FROM fuel_log WHERE job_card_id = (SELECT id FROM job_card WHERE booking_id = $1) ORDER BY id", [job.id]);
  const [first, ...rest] = await saved();
  check("a diesel fill is saved against the machine and the job", taps[0].status === 200 && first?.machine_id === job.machineId && same(first.litres, 25.5) && first.amount === "2409.75" && same(first.filled_by, operatorId), [taps[0].data, first]);
  check("tapping Save twice saves one fill", first && rest.length === 0, rest);
  await act(job, "fuel", { ...fill, hourMeter: job.meter + 3 });
  check("filling the tank twice is two fills", (await saved()).length === 2);
  check("the job shows its fills", (await get(job)).data?.fuel?.length === 2);
  const wrong = await act(job, "fuel", { litres: 0, amount: 0, hourMeter: job.meter });
  check("diesel needs litres and cost", is(wrong, 400, "CHECK_FORM") && fields(wrong).includes("litres") && fields(wrong).includes("amount"), wrong.data);
  const low = await act(job, "fuel", { ...fill, hourMeter: job.meter - 1 });
  check("a fill cannot be at a lower meter than the start", is(low, 400, "METER_ORDER") && fields(low).includes("hourMeter"), low.data);
  check("another operator cannot add diesel to it", is(await act(job, "fuel", fill, other), 404, "NOT_FOUND"));
}
// ---------- "a photo of the finished field" ----------
{
  const job = await started();
  check("a job cannot be finished without a photo", is(await act(job, "finish", work(job, 5)), 409, "PHOTO_NEEDED"));
  check("a file that is not a photo is refused", is(await act(job, "photos", new TextEncoder().encode("<script>hello</script>")), 400, "BAD_PHOTO"));
  const big = new Uint8Array(4_600_000);
  big.set(photo());
  check("a photo that is too large is refused", is(await act(job, "photos", big), 400, "PHOTO_TOO_LARGE"));
  check("another operator cannot add a photo", is(await act(job, "photos", photo(), other), 404, "NOT_FOUND"));
  const added = await act(job, "photos", photo(7));
  await act(job, "photos", photo(7));
  await act(job, "photos", photo(8));
  const photos = (await get(job)).data?.photos ?? [];
  check("photos are saved, and sending one again does not double it", added.status === 200 && photos.length === 2, [added.data, photos]);
  const view = (as) => send(as, "GET", photos[0]?.url ?? "/api/jobs/0/photos/0");
  const seen = await view(operator);
  check("the operator sees the same photo back", seen.status === 200 && seen.headers.get("content-type") === "image/jpeg" && seen.bytes.equals(Buffer.from(photo(7))), seen.status);
  check("it is not kept in shared caches", /private|no-store/.test(seen.headers.get("cache-control") ?? "") && seen.headers.get("x-content-type-options") === "nosniff", [...seen.headers]);
  check("the office sees it", (await view(staff)).status === 200);
  check("another operator does not", is(await view(other), 404, "NOT_FOUND"));
  check("nor does anyone who is not signed in", (await view("")).status === 401);
}
// ---------- "the start and end hour meter readings, the area covered" ----------
{
  const job = await ready();
  const low = await act(job, "finish", work(job, -1));
  check("the end meter cannot be lower than the start", is(low, 400, "METER_ORDER") && fields(low).includes("hourMeterEnd"), low.data);
  const slip = await act(job, "finish", work(job, 900));
  check("an end reading that cannot be right is refused", is(slip, 400, "METER_TOO_HIGH") && fields(slip).includes("hourMeterEnd"), slip.data);
  const empty = await act(job, "finish", {});
  check("the end meter and acres are needed", is(empty, 400, "CHECK_FORM") && fields(empty).includes("hourMeterEnd") && fields(empty).includes("acres"), empty.data);
  const noReason = await act(job, "finish", work(job, 5, { stuckMinutes: 60, stuckEngineOn: true }));
  check("stuck time needs a reason", is(noReason, 400, "CHECK_FORM") && fields(noReason).includes("stuckReason"), noReason.data);
  const noEngine = await act(job, "finish", work(job, 5, { stuckMinutes: 60, stuckReason: "Wet black soil" }));
  check("stuck time needs engine on or off", is(noEngine, 400, "CHECK_FORM") && fields(noEngine).includes("stuckEngineOn"), noEngine.data);
  const long = await act(job, "finish", work(job, 1, { stuckMinutes: 90, stuckReason: "Wet black soil", stuckEngineOn: true }));
  check("with the engine on, it cannot be stuck longer than the meter ran", is(long, 400, "STUCK_TOO_LONG") && fields(long).includes("stuckMinutes"), long.data);
  check("nothing was saved by the refused tries", (await card(job))?.ended_at === null);
  check("another operator cannot finish it", is(await act(job, "finish", work(job, 5), other), 404, "NOT_FOUND"));
}
// ---------- Tests 7 and 9: finish twice; "stuck ... for an hour that nobody wants to pay for" ----------
{
  const job = await ready();
  const meter = await engine(job);
  const input = work(job, 5, { acres: 3.25, stuckMinutes: 60, stuckReason: "Wet black soil", stuckEngineOn: true });
  check("the farmer cannot agree before the job is finished", is(await act(job, "agree", { confirmed: true }), 409, "JOB_NOT_FINISHED"));
  const taps = await Promise.all([act(job, "finish", input), act(job, "finish", input)]);
  check("test 7: tapping Finish twice gives the same finished job", taps.every((r) => r.status === 200 && r.data.stage === "finished"), taps.map((r) => r.data));
  const again = await act(job, "finish", work(job, 7, { acres: 9 }));
  const saved = await card(job);
  check("test 7: sending it again later changes nothing", again.status === 200 && same(again.data.acres, 3.25) && same(saved?.area_covered_acres, 3.25) && same(saved.hour_meter_end, job.meter + 5), again.data);
  check("the booking is completed", (await one("SELECT status FROM booking WHERE id = $1", [job.id])).status === "completed");
  check("test 9: the machine's meter goes up by 5", same(await engine(job), meter + 5), [meter, await engine(job)]);
  check("it cannot be billed before the farmer agrees", saved?.ended_at && (await billable(job)) === undefined);
  check("another operator cannot agree for the farmer", is(await act(job, "agree", { confirmed: true }, other), 404, "NOT_FOUND"));
  const agreed = await Promise.all([act(job, "agree", { confirmed: true }), act(job, "agree", { confirmed: true })]);
  check("the farmer agrees once, even with two taps", agreed.every((r) => r.status === 200 && r.data.stage === "agreed") && agreed[0].data.agreedAt === agreed[1].data.agreedAt, agreed.map((r) => r.data));
  const bill = await billable(job);
  check("test 9: 5 meter hours, 1 stuck with the engine on: 4 hours are billed", same(bill?.billable_quantity, 4) && same(bill.billable_amount, 4000), bill);
  check("after agreeing, it cannot be disputed", is(await act(job, "dispute", { about: "acres" }), 409, "ALREADY_AGREED"));
  check("nor can photos be added", is(await act(job, "photos", photo(9)), 409, "ALREADY_AGREED"));
}
{
  const job = await finished(4, { stuckMinutes: 60, stuckReason: "Wet black soil", stuckEngineOn: false });
  await act(job, "agree", { confirmed: true });
  check("stuck with the engine off: the meter never counted it, so all 4 hours are billed", same((await billable(job))?.billable_quantity, 4), [job.finish.data, await billable(job)]);
}
{
  const job = await finished(1, { stuckMinutes: 180, stuckReason: "Wet black soil", stuckEngineOn: false });
  check("with the engine off, it can be stuck longer than the meter ran", job.finish.status === 200, job.finish.data);
}
{
  const job = await finished(3, { acres: 4 }, { service: "combine_harvester", machine: "CH-02", hours: 3, more: { estimatedQuantity: 4 } });
  check("no straw reaper is offered before the farmer agrees", (await straw(job)).length === 0);
  await Promise.all([act(job, "agree", { confirmed: true }), act(job, "agree", { confirmed: true })]);
  const offered = await straw(job);
  check("after a harvest there is one straw reaper request, for staff to call about", offered.length === 1 && offered[0].status === "new" && offered[0].service === "straw_reaper" && offered[0].booking === null, offered);
  check("and one message to the farmer", (await one("SELECT count(*)::int AS n FROM notification_outbox WHERE dedupe_key = $1", [`straw_reaper_offer:${job.id}`])).n === 1);
  const bill = await billable(job);
  check("a combine is billed by acres done: 4 acres is 8,000 rupees", same(bill?.billable_quantity, 4) && same(bill.billable_amount, 8000), [job.finish.data, bill]);
}
// ---------- Test 8: the farmer disputes ----------
{
  const job = await finished(5, {}, { machine: "TR-03" }); // TR-02 is due for service by now
  check("a dispute needs a subject", is(await act(job, "dispute", {}), 400, "CHECK_FORM"));
  const noNote = await act(job, "dispute", { about: "other" });
  check("\"something else\" needs a note", is(noNote, 400, "CHECK_FORM") && fields(noNote).includes("note"), noNote.data);
  const input = { about: "acres", note: "It was only 2 acres" };
  const taps = await Promise.all([act(job, "dispute", input), act(job, "dispute", input)]);
  check("the farmer disputes the acres, once even with two taps", taps.every((r) => r.status === 200 && r.data.stage === "disputed" && r.data.dispute.about === "acres" && r.data.dispute.note === input.note), taps.map((r) => r.data));
  check("what the operator recorded is kept", same((await card(job))?.area_covered_acres, 3));
  check("test 8: a disputed job cannot be agreed on the operator's phone", is(await act(job, "agree", { confirmed: true }), 409, "JOB_DISPUTED"));
  check("test 8: a disputed job cannot be billed", taps[0].status === 200 && (await billable(job)) === undefined);
}
{
  const job = await finished(5, {}, { machine: "TR-03" }); // TR-02 is due for service by now
  const quick = await act(job, "dispute", { about: "stuck_time" });
  check("acres or stuck time can be disputed without typing", quick.status === 200 && quick.data.dispute.about === "stuck_time" && quick.data.dispute.note === null, quick.data);
}
// ---------- "one machine must never be promised to two farmers at the same time" ----------
/** Moves a booked job so that its work began some hours ago. Clears the calendar around it. */
const moveTo = async (job, hoursAgo) => {
  for (const table of ["machine_schedule", "operator_schedule"]) {
    await q(`UPDATE ${table} SET is_cancelled = true WHERE NOT is_cancelled AND booking_id IS DISTINCT FROM $1 AND starts_at BETWEEN now() - interval '7 days' AND now() + interval '7 days'`, [job.id]);
    await q(`UPDATE ${table} SET starts_at = now() - $2 * interval '1 hour', ends_at = now() - $2 * interval '1 hour' + (ends_at - starts_at) WHERE booking_id = $1 AND NOT is_cancelled`, [job.id, hoursAgo]);
  }
};
const start = (job, as = operator, meter = job.meter) => act(job, "start", { hourMeterStart: meter }, as);
{
  const first = await started({ machine: "TR-03" });
  const second = await newJob({ machine: "TR-04", keepOpen: true });
  check("an operator cannot run two jobs at once", first.start.status === 200 && is(await start(second), 409, "FINISH_OTHER_JOB"), (await get(second)).data);
  const third = await newJob({ machine: "TR-03", by: otherId, keepOpen: true });
  check("a machine cannot work on two fields at once", is(await start(third, other), 409, "MACHINE_ON_OTHER_JOB"), (await get(third, other)).data);
  await act(first, "photos", photo());
  await act(first, "finish", work(first, 2));
  check("the next job starts once the first is finished", (await start(second)).status === 200);
}
// ---------- "The bill should follow from what was recorded" ----------
{
  const first = await finished(5, {}, { machine: "TR-04" });
  const second = await newJob({ machine: "TR-04" });
  const overlap = await start(second, operator, first.meter + 2);
  check("hours already recorded for one farmer cannot be recorded for the next", is(overlap, 400, "METER_ALREADY_USED") && fields(overlap).includes("hourMeterStart"), overlap.data);
  check("the next job starts where the last one ended", (await start(second, operator, first.meter + 5)).status === 200);
}
{
  const job = await ready({ machine: "TR-04" });
  const still = await act(job, "finish", work(job, 0));
  check("a finished field needs a meter that moved", is(still, 400, "METER_NOT_MOVED") && fields(still).includes("hourMeterEnd"), still.data);
}
// ---------- "nobody knows where the diesel went" ----------
{
  const job = await started({ machine: "TR-05" });
  const fill = { litres: 20, amount: 1900 };
  const slip = await act(job, "fuel", { ...fill, hourMeter: job.meter + 5000 });
  check("a diesel fill far above the machine's meter is refused", is(slip, 400, "METER_TOO_HIGH") && fields(slip).includes("hourMeter"), slip.data);
  await act(job, "photos", photo());
  await act(job, "finish", work(job, 3));
  check("a fill after the work still goes to the machine and the job", (await act(job, "fuel", { ...fill, hourMeter: job.meter + 3 })).data?.fuel?.length === 1);
}
// ---------- "Staff should see ... which machine and operator is free and when" ----------
{
  const job = await newJob({ machine: "TR-05", hours: 6 });
  await moveTo(job, 2);
  await start(job);
  await act(job, "photos", photo());
  await q("UPDATE job_card SET started_at = now() - interval '1 hour' WHERE booking_id = $1", [job.id]);
  const done = await act(job, "finish", work(job, 1));
  const busy = async (table) => (await one(`SELECT count(*)::int AS n FROM ${table} WHERE booking_id = $1 AND NOT is_cancelled AND ends_at > now() + interval '1 minute'`, [job.id])).n;
  check("finishing early frees the machine and the operator", done.status === 200 && (await busy("machine_schedule")) === 0 && (await busy("operator_schedule")) === 0, [done.data, await busy("machine_schedule"), await busy("operator_schedule")]);
  check("the finished job can still be opened and agreed", (await act(job, "agree", { confirmed: true })).data?.stage === "agreed");
}
// ---------- "get forgotten" ----------
{
  const job = await newJob({ machine: "TR-06" });
  await moveTo(job, 30);
  const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  const list = await send(operator, "GET", `/api/jobs?date=${today}`);
  check("yesterday's job that was never started stays on the list", Boolean(list.data?.jobs?.some((j) => j.id === job.id)), list.data);
}
// ---------- Test 6: "one of Dharti's harvesters stops mid-field with a snapped belt" ----------
{
  await q("UPDATE machine SET last_service_engine_hours = engine_hours WHERE code LIKE 'CH-%'");
  const job = await newJob({ service: "combine_harvester", machine: "CH-02", hours: 5, more: { estimatedQuantity: 10 } });
  await moveTo(job, 1);
  await start(job);
  const stop = await send(operator, "POST", `/api/jobs/${job.id}/breakdown`, { machineId: job.machineId, meterEnd: job.meter + 1, acresDone: 4, note: "The belt snapped" });
  check("the harvester stops after 4 acres and 6 are left", stop.status === 200 && stop.data.acresLeft === 6 && stop.data.next !== null, stop.data);
  check("the farmer cannot agree before there is a photo", is(await act(job, "agree", { confirmed: true }), 409, "PHOTO_NEEDED"));
  await act(job, "photos", photo());
  check("then the farmer agrees to the 4 acres", (await act(job, "agree", { confirmed: true })).data?.stage === "agreed");
  check("a split harvest waits for its last part before the straw reaper", (await straw(job)).length === 0);
  const waiting = await newJob({ service: "combine_harvester", machine: "CH-01", hours: 1, more: { estimatedQuantity: 1 } });
  await q("UPDATE machine SET status = 'under_repair' WHERE code = 'CH-01'");
  check("a broken machine cannot start the next farmer's job", is(await start(waiting), 409, "MACHINE_BROKEN"), (await get(waiting)).data);
  await q("UPDATE machine SET status = 'available' WHERE code = 'CH-01'");
  await q("UPDATE job_card SET started_at = least(started_at, now() - interval '1 hour'), ended_at = now(), hour_meter_end = hour_meter_start WHERE ended_at IS NULL");

  const next = { id: stop.data.nextBookingId };
  const { phone } = await one("SELECT u.phone FROM operator_schedule os JOIN app_user u ON u.id = os.operator_id WHERE os.booking_id = $1 AND NOT os.is_cancelled", [next.id]);
  const driver = await login(phone);
  const meter = Number((await get(next, driver)).data.machineMeter);
  await start(next, driver, meter);
  await act(next, "photos", photo(), driver);
  await act(next, "finish", { hourMeterEnd: meter + 3, acres: 6 }, driver);
  await act(next, "agree", { confirmed: true }, driver);
  check("after the last part there is one straw reaper request", (await straw(job)).length + (await straw(next)).length === 1);
  const parts = [await billable(job), await billable(next)];
  check("test 6: the 4 and 6 acres come to 20,000 rupees", same(parts[0]?.billable_amount, 8000) && same(parts[1]?.billable_amount, 12000), parts);
}
{
  // The farmer lets someone else finish the field. The part we cut still has straw on it.
  await q("UPDATE machine SET status = 'available', last_service_engine_hours = engine_hours WHERE code LIKE 'CH-%'");
  const job = await newJob({ service: "combine_harvester", machine: "CH-02", hours: 5, more: { estimatedQuantity: 10 } });
  await moveTo(job, 1);
  await start(job);
  const stop = await send(operator, "POST", `/api/jobs/${job.id}/breakdown`, { machineId: job.machineId, meterEnd: job.meter + 1, acresDone: 4, note: "The belt snapped" });
  await act(job, "photos", photo());
  await act(job, "agree", { confirmed: true });
  const before = (await straw(job)).length;
  const cancelled = await send(staff, "POST", `/api/bookings/${stop.data?.nextBookingId}/cancel`, { reason: "A neighbour cut the rest" });
  check("when the rest of a split harvest is cancelled, the straw reaper is offered", cancelled.status === 200 && before === 0 && (await straw(job)).length === 1, [stop.data, cancelled.data, before]);
}
{
  // The tractor pulls a rotavator. If only the rotavator is broken, the job cannot start either.
  const job = await newJob({ machine: "TR-06" });
  const { id: tool } = await one("SELECT m.id FROM machine_schedule ms JOIN machine m ON m.id = ms.machine_id JOIN machine_type t ON t.id = m.machine_type_id WHERE ms.booking_id = $1 AND NOT t.has_engine", [job.id]);
  await q("UPDATE machine SET status = 'under_repair' WHERE id = $1", [tool]);
  check("nor can a job whose rotavator is broken", is(await start(job), 409, "MACHINE_BROKEN"));
  await q("UPDATE machine SET status = 'available' WHERE id = $1", [tool]);
  check("after the repair it starts", (await start(job)).status === 200);
}

// ---------- "operators are paid by the hour": work done without signal keeps its own time ----------
{
  const HOUR = 3600;
  const late = (job, what, body, ago) => send(operator, "POST", `/api/jobs/${job.id}/${what}`, body, { "x-done-ago": String(ago) });
  const hoursAgo = async (job, column) => (await one(`SELECT extract(epoch FROM now() - ${column}) / 3600 AS h FROM job_card WHERE booking_id = $1`, [job.id])).h;
  const near = (a, b) => Math.abs(Number(a) - b) < 0.02;
  // Old work moves out of the way. The meter rules are off only for this, because they check the hours again.
  const cleared = async () => {
    await q("SET session_replication_role = replica");
    await q("UPDATE job_card SET started_at = started_at - interval '30 days', ended_at = ended_at - interval '30 days' WHERE operator_id = $1 OR machine_id = (SELECT id FROM machine WHERE code = 'TR-06')", [operatorId]);
    await q("SET session_replication_role = DEFAULT");
  };
  await q("UPDATE job_card SET started_at = least(started_at, now() - interval '1 hour'), ended_at = now(), hour_meter_end = hour_meter_start WHERE ended_at IS NULL");
  await cleared();
  const job = await newJob({ machine: "TR-06" });
  const begun = await late(job, "start", { hourMeterStart: job.meter }, 6 * HOUR);
  check("a start sent 6 hours late began 6 hours ago", begun.status === 200 && near(await hoursAgo(job, "started_at"), 6), begun.data);
  await act(job, "photos", photo());
  const ended = await late(job, "finish", work(job, 4), 2 * HOUR);
  check("a finish sent 2 hours late ended 2 hours ago, so 4 hours are paid", ended.status === 200 && near(await hoursAgo(job, "ended_at"), 2), ended.data);
  const log = await q("SELECT details FROM audit_log WHERE action = 'job.sent_late' AND entity_id = $1 ORDER BY id", [job.id]);
  check("the log says how late each came", log.length === 2 && log[0].details.minutes === 360 && log[1].details.minutes === 120, log);
  await late(job, "finish", work(job, 4), 9 * HOUR);
  check("sending the finish again does not move its time", near(await hoursAgo(job, "ended_at"), 2));
  const after = await newJob({ machine: "TR-06" });
  await late(after, "start", { hourMeterStart: job.meter + 4 }, 5 * HOUR);
  check("a late start cannot go back over the last job's hours", near(await hoursAgo(after, "started_at"), 2), await card(after));
  await act(after, "photos", photo());
  await late(after, "finish", work({ meter: job.meter + 4 }, 1), 8 * HOUR);
  const { ok } = await one("SELECT ended_at > started_at AS ok FROM job_card WHERE booking_id = $1", [after.id]);
  check("a finish is never before its own start", ok === true, await card(after));
  await cleared();
  const old = await newJob({ machine: "TR-06" });
  await late(old, "start", { hourMeterStart: job.meter + 5 }, 400 * HOUR);
  check("no more than 14 days are believed", near(await hoursAgo(old, "started_at"), 336));
  const { data: open } = await get(old);
  check("the job carries what the breakdown form needs", open.stop?.acres > 0 && open.stop.machines[0]?.id === old.machineId, open.stop);
  for (const wrong of ["-50", "soon", ""]) {
    await q("UPDATE job_card SET started_at = least(started_at, now() - interval '1 hour'), ended_at = now(), hour_meter_end = hour_meter_start WHERE ended_at IS NULL");
    const now = await newJob({ machine: "TR-06" });
    await late(now, "start", { hourMeterStart: now.meter }, wrong);
    check(`a strange delay (${JSON.stringify(wrong)}) means now`, near(await hoursAgo(now, "started_at"), 0), await card(now));
  }
}

await db.end();
console.log(failed ? `\n${failed} failed` : "\nAll passed");
process.exit(failed ? 1 : 0);
