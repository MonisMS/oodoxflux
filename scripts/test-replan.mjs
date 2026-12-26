// Checks re-planning through the real API: preview, approve, and the farmer's answer.
//   npm run test:replan     with the app running on a LOCAL database. It adds rows: run npm run db:reset after it.
import { base, book, check, code, farmerIn, finish, machine, nextDay, one, operatorCookie, operators, q, send, slot, time } from "./test-help.mjs";

const preview = (event) => send("POST", "/api/replans/preview", event);
const itemsFrom = (jobs) =>
  jobs.map((j) => ({
    bookingId: j.bookingId, oldStartsAt: j.old.startsAt,
    ...(j.new ? { action: "move", startsAt: j.new.startsAt, machineIds: j.new.machineIds, operatorId: j.new.operatorId } : { action: "queue" }),
  }));
const apply = (event, items, key = crypto.randomUUID()) => send("POST", "/api/replans", { key, event, items });
const rain = async (day, villages, from = 0, to = 23) => ({
  cause: "rain", startsAt: time(day, from), endsAt: time(day, to),
  villageIds: (await q("SELECT id FROM village WHERE name = ANY($1)", [villages])).map((v) => v.id),
});
const blocks = (id) => q("SELECT machine_id, starts_at FROM machine_schedule WHERE booking_id = $1 AND NOT is_cancelled ORDER BY 1", [id]);
const status = async (id) => (await one("SELECT status FROM booking WHERE id = $1", [id])).status;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Everything a preview could touch, as one fingerprint. */
const fingerprint = async () =>
  (await one(`SELECT md5(concat(
    (SELECT string_agg(b::text, '' ORDER BY id) FROM booking b), (SELECT string_agg(s::text, '' ORDER BY id) FROM machine_schedule s),
    (SELECT string_agg(o::text, '' ORDER BY id) FROM operator_schedule o), (SELECT string_agg(r::text, '' ORDER BY id) FROM replan r),
    (SELECT count(*) FROM replan_item), (SELECT count(*) FROM notification_outbox), (SELECT count(*) FROM maintenance_event), (SELECT count(*) FROM audit_log))) AS m`)).m;
const linkOf = async (bookingId, template) => {
  const { body } = await one("SELECT body FROM notification_outbox WHERE template_code = $2 AND dedupe_key LIKE 'replan:%:' || $1 ORDER BY id DESC LIMIT 1", [bookingId, template]);
  return { body, token: new URL(/https?:\S+/.exec(body)[0]).pathname.replace("/f/", "") };
};
const itemOf = async (bookingId) => (await one("SELECT id, answer FROM replan_item WHERE booking_id = $1 ORDER BY id DESC LIMIT 1", [bookingId]));
const say = (token, id, answer) => send("POST", `/api/f/${token}/new-times/${id}`, { answer }, "");

// ---------- Rain ----------
{
  const day = nextDay();
  nextDay();
  const tr = { machineIds: [await machine("TR-01")] };
  const [late, early] = [await farmerIn("Rau"), await farmerIn("Rau")];
  await q("UPDATE farmer SET preferred_language = 'hi' WHERE id = ANY($1::bigint[])", [[late.farmerId, early.farmerId]]);
  const second = await book(day, "", slot(day, 8, 2, tr), late);
  const first = await book(day, "", slot(day, 13, 2, tr), early);
  await q("UPDATE booking SET queued_at = now() - interval '20 days' WHERE id = $1", [first.data.id]);
  const dry = await book(day, "Sanwer", slot(day, 9, 2, { machineIds: [await machine("TR-02")] }));
  const event = await rain(day, ["Rau"]);
  const before = await fingerprint();
  const seen = await preview(event);
  check("a preview changes nothing in the database", before === (await fingerprint()));
  const ids = seen.data.map((j) => j.bookingId);
  check("rain in Rau affects the two Rau jobs, not Sanwer", same(ids, [first.data.id, second.data.id]) && !ids.includes(dry.data.id), seen.data);
  check("new times are after the rain", seen.data.every((j) => j.new && Date.parse(j.new.startsAt) >= Date.parse(event.endsAt)), seen.data);
  check("whoever asked first gets the earlier time", Date.parse(seen.data[0].new.startsAt) <= Date.parse(seen.data[1].new.startsAt), seen.data);

  const key = crypto.randomUUID();
  const twice = await Promise.all([apply(event, itemsFrom(seen.data), key), apply(event, itemsFrom(seen.data), key)]);
  const saved = await one("SELECT count(*)::int n FROM replan WHERE client_key = $1", [key]);
  check("tapping Approve twice saves one re-plan", twice.every((r) => r.status === 200) && twice[0].data.id === twice[1].data.id && saved.n === 1, twice.map((r) => r.data));
  const told = await one("SELECT count(*)::int n FROM notification_outbox WHERE dedupe_key LIKE $1", [`replan:${twice[0].data.id}:%`]);
  check("each farmer gets one message", told.n === 2, told);
  const starts = await one("SELECT min(starts_at + travel_minutes * interval '1 minute') AS at FROM machine_schedule WHERE booking_id = $1 AND NOT is_cancelled", [first.data.id]);
  check("approval saves the time that was shown", starts.at.getTime() === Date.parse(seen.data[0].new.startsAt), starts);
  check("booking in the wet village then is refused", code(await book(day, "Rau", slot(day, 16, 1))) === "TOO_WET");

  // The farmer's answer
  const one1 = await linkOf(first.data.id, "new_time");
  const two = await linkOf(second.data.id, "new_time");
  check("the message is in Hindi and complete", /बारिश/.test(one1.body) && !/\{\w+\}/.test(one1.body), one1.body);
  console.log("     ", one1.body);
  const page = await (await fetch(`${base}/f/${one1.token}`)).text();
  check("the farmer's page shows the new time", page.includes("नया समय"));
  const [i1, i2] = [await itemOf(first.data.id), await itemOf(second.data.id)];
  check("a farmer cannot answer for someone else", (await say(two.token, i1.id, "another_time")).status === 404);
  check("a made-up link cannot answer", (await say("1-1-aaaaaaaaaaaaaaaaaaaaaa", i1.id, "accepted")).status === 404);
  const kept = await blocks(first.data.id);
  const ok = await say(one1.token, i1.id, "accepted");
  const changedMind = await say(one1.token, i1.id, "another_time");
  check("OK keeps the time, and only the first answer counts", ok.data.answer === "accepted" && changedMind.data.answer === "accepted" && same(await blocks(first.data.id), kept), [ok.data, changedMind.data]);
  const asked = (await one("SELECT queued_at FROM booking WHERE id = $1", [second.data.id])).queued_at;
  const other = await say(two.token, i2.id, "another_time");
  const back = await one("SELECT status, queued_at FROM booking WHERE id = $1", [second.data.id]);
  check("Another time frees the slot and keeps the old queue place", other.status === 200 && back.status === "queued" && back.queued_at.getTime() === asked.getTime() && (await blocks(second.data.id)).length === 0, [other.data, back]);

  const opened = await send("POST", `/api/replans/${twice[0].data.id}/end`, {});
  check("once it is dry, the village can be booked again", opened.status === 200 && (await book(day, "Rau", slot(day, 16, 1))).status === 200, opened.data);
  check("it cannot be ended twice", (await send("POST", `/api/replans/${twice[0].data.id}/end`, {})).status === 409);
}
// ---------- Rain: staff choose otherwise ----------
{
  const day = nextDay();
  nextDay();
  const [a, b] = [await book(day, "Rau", slot(day, 9, 2)), await book(day, "Rau", slot(day, 13, 2))];
  const event = await rain(day, ["Rau"]);
  const seen = await preview(event);
  const old = await blocks(a.data.id);
  const items = seen.data.map((j) => ({ bookingId: j.bookingId, oldStartsAt: j.old.startsAt, action: j.bookingId === a.data.id ? "keep" : "queue" }));
  const done = await apply(event, items);
  check("staff can leave one job and queue another", done.status === 200 && same(await blocks(a.data.id), old) && (await status(b.data.id)) === "queued", done.data);
}
// ---------- Breakdown ----------
{
  const day = nextDay();
  const broken = await machine("TR-03");
  const job = await book(day, "Rau", slot(day, 10, 2, { machineIds: [broken] }));
  const event = { cause: "breakdown", machineId: broken, note: "Clutch plate gone", startsAt: time(day, 6), endsAt: time(day, 20) };
  const seen = await preview(event);
  check("a broken tractor's job goes to another at the same time", seen.data[0].new.startsAt === seen.data[0].old.startsAt && !seen.data[0].new.machineIds.includes(broken), seen.data);
  check("it keeps its rotavator and operator", seen.data[0].new.machines[1] === seen.data[0].old.machines[1] && seen.data[0].new.operator === seen.data[0].old.operator, seen.data);
  const done = await apply(event, itemsFrom(seen.data));
  check("approving moves it", done.status === 200 && (await blocks(job.data.id)).every((x) => x.machine_id !== broken) && (await blocks(job.data.id)).length === 2, done.data);
  const quiet = await one("SELECT answer, (SELECT count(*)::int FROM notification_outbox WHERE template_code = 'new_time' AND dedupe_key LIKE 'replan:%:' || $1::text) n FROM replan_item WHERE booking_id = $1::bigint", [job.data.id]);
  check("a farmer whose time stays is not told it changed", quiet.answer === null && quiet.n === 0, quiet);
  const mechanic = await one("SELECT to_phone, body FROM notification_outbox WHERE template_code = 'breakdown_alert' ORDER BY id DESC LIMIT 1");
  check("the mechanic gets a message", mechanic.to_phone === "9000000050" && mechanic.body.includes("TR-03") && !/\{\w+\}/.test(mechanic.body), mechanic);
  check("the broken machine cannot be booked", (await book(day, "Rau", slot(day, 15, 1, { machineIds: [broken] }))).status === 409);
  check("reporting it twice is refused", code(await preview(event)) === "ALREADY_BLOCKED");
  await send("POST", `/api/replans/${done.data.id}/end`, {});
  check("once repaired it can be booked", (await book(day, "Rau", slot(day, 15, 1, { machineIds: [broken] }))).status === 200);
}
{
  const busy = await one(`SELECT ms.machine_id, ms.starts_at, ms.ends_at FROM machine_schedule ms JOIN booking b ON b.id = ms.booking_id WHERE b.status = 'in_progress' AND NOT ms.is_cancelled LIMIT 1`);
  const result = await preview({ cause: "breakdown", machineId: busy.machine_id, note: "Belt broke", startsAt: busy.starts_at.toISOString(), endsAt: busy.ends_at.toISOString() });
  check("a running job is never moved", code(result) === "JOB_IN_PROGRESS", result.data);
}
// ---------- Leave ----------
{
  const day = nextDay();
  const [away] = operators;
  const job = await book(day, "Rau", slot(day, 9, 2, { operatorId: away }));
  const event = { cause: "leave", operatorId: away, startsAt: time(day, 0), endsAt: time(day, 23) };
  const seen = await preview(event);
  const done = await apply(event, itemsFrom(seen.data));
  const now = await one("SELECT operator_id::int FROM operator_schedule WHERE booking_id = $1 AND NOT is_cancelled", [job.data.id]);
  check("leave gives the job to another operator", done.status === 200 && now.operator_id !== away && seen.data[0].new.startsAt === seen.data[0].old.startsAt, [seen.data, now]);
  check("the farmer hears the new operator's name", (await one("SELECT count(*)::int n FROM notification_outbox WHERE dedupe_key LIKE $1", [`booking_confirmed:${job.data.id}:%`])).n === 2);
}
// ---------- Things change while the preview is open ----------
{
  const day = nextDay();
  const job = await book(day, "Rau", slot(day, 9, 2));
  const event = await rain(day, ["Rau"], 0, 12);
  const seen = await preview(event);
  const wanted = seen.data[0].new;
  const other = await book(day, "Rau", slot(day, 13, 2, { machineIds: wanted.machineIds, operatorId: wanted.operatorId }));
  // The drive to it may change when the job before it goes. Its work may not.
  const work = () => q("SELECT machine_id, starts_at + make_interval(mins => travel_minutes::int) AS at, ends_at FROM machine_schedule WHERE booking_id = $1 AND NOT is_cancelled ORDER BY 1", [other.data.id]);
  const theirs = await work();
  const done = await apply(event, itemsFrom(seen.data));
  check("someone else's new booking is not overwritten", other.status === 200 && same(await work(), theirs) && done.data.items[0].reason === "SLOT_TAKEN" && (await status(job.data.id)) === "queued", [other.data, done.data]);
  check("that farmer is told they are back in the queue", (await linkOf(job.data.id, "back_in_queue")).body.length > 0);
}
{
  const day = nextDay();
  const [stay, gone] = [await book(day, "Rau", slot(day, 7, 1)), await book(day, "Rau", slot(day, 10, 1))];
  const event = await rain(day, ["Rau"], 0, 12);
  const seen = await preview(event);
  await send("POST", `/api/bookings/${gone.data.id}/cancel`, { reason: "Farmer sold the crop" });
  const done = await apply(event, itemsFrom(seen.data));
  const result = Object.fromEntries(done.data.items.map((i) => [i.bookingId, i.reason]));
  check("a job cancelled meanwhile stays cancelled", result[gone.data.id] === "CHANGED" && (await status(gone.data.id)) === "cancelled" && result[stay.data.id] === null, done.data);
}
{
  const day = nextDay();
  await book(day, "Rau", slot(day, 7, 1));
  const event = await rain(day, ["Rau"], 0, 12);
  const seen = await preview(event);
  await book(day, "Rau", slot(day, 10, 1));
  const before = await fingerprint();
  const done = await apply(event, itemsFrom(seen.data));
  check("a new affected job means: preview again, nothing saved", code(done) === "PREVIEW_OLD" && before === (await fingerprint()), done.data);
}
// ---------- A big day ----------
{
  const day = nextDay();
  for (let i = 0; i < 10; i += 1) await book(day, ["Rau", "Mhow"][i % 2], slot(day, 7 + (i % 5) * 2.5, 1.5));
  const started = performance.now();
  const seen = await preview(await rain(day, ["Rau", "Mhow"]));
  const seconds = (performance.now() - started) / 1000;
  check(`${seen.data.length} jobs are re-planned in under 3 seconds`, seen.data.length >= 6 && seconds < 3, seconds);
  console.log(`      took ${seconds.toFixed(2)} s`);
}
// ---------- No free time, and who may use it ----------
{
  const day = nextDay();
  const job = await book(day, "Rau", slot(day, 9, 2));
  const rotavators = (await q("SELECT m.id FROM machine m JOIN machine_type t ON t.id = m.machine_type_id WHERE t.code = 'rotavator' ORDER BY m.id")).map((r) => r.id);
  const broken = job.data.placed.machines.find((m) => rotavators.includes(m.machineId)).machineId;
  for (const id of rotavators.filter((r) => r !== broken))
    await q("INSERT INTO machine_schedule (machine_id, kind, starts_at, ends_at) VALUES ($1, 'service', $2::timestamptz, $2::timestamptz + interval '20 days')", [id, time(day, 0)]);
  const event = { cause: "breakdown", machineId: broken, note: "Gearbox broke", startsAt: time(day, 0), endsAt: new Date(Date.parse(time(day, 0)) + 14.9 * 86_400_000).toISOString() };
  const seen = await preview(event);
  const mine = seen.data.find((j) => j.bookingId === job.data.id);
  const late = mine.new && Date.parse(mine.new.startsAt) >= Date.parse(event.endsAt);
  check("with every rotavator busy, no time inside the blocked days is offered", mine.new === null || late, mine);
  const queued = await apply(event, seen.data.map((j) => ({ bookingId: j.bookingId, oldStartsAt: j.old.startsAt, action: "queue" })));
  check("the job can go back in the queue", queued.status === 200 && (await status(job.data.id)) === "queued", queued.data);
  const tries = await Promise.all(["/api/replans/preview", "/api/replans", "/api/replans/1/end"].flatMap((p) => [send("POST", p, {}, operatorCookie), send("POST", p, {}, "")]));
  check("operators and visitors cannot", same(tries.map((r) => r.status), [403, 401, 403, 401, 403, 401]), tries.map((r) => r.status));
  check("rain needs a village, and time must run forward", (await preview({ ...(await rain(day, [])) })).status === 400 && (await preview(await rain(day, ["Rau"], 12, 6))).status === 400);
}
await finish();
