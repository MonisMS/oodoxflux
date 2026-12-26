// Checks a breakdown in the middle of a field, through the real API.
//   npm run test:breakdown     with the app running on a LOCAL database. It adds rows: run npm run db:reset after it.
import { book, check, code, farmerIn, finish, machine, nextDay, one, operatorCookie, operators, q, send, services, slot, time } from "./test-help.mjs";

const [free, other] = [operators[4], operators[5]];
/** Books a job, then makes it as if work started an hour ago. The field has 10 acres unless said otherwise. */
const running = async ({ tractor = "TR-05", operator = free, acres = 10, hours = 5, service = "tractor_rotavator", day = nextDay() } = {}) => {
  // Tests book from two weeks ahead, so this week's calendar can be cleared for each case.
  for (const table of ["machine_schedule", "operator_schedule"]) await q(`UPDATE ${table} SET is_cancelled = true WHERE NOT is_cancelled AND starts_at < now() + interval '7 days'`);
  const farmer = await farmerIn("Rau");
  await q("UPDATE field SET area_acres = $1, entered_area = $1, entered_unit = 'acre' WHERE id = $2", [acres, farmer.fieldId]);
  await q("UPDATE farmer SET preferred_language = 'hi' WHERE id = $1", [farmer.farmerId]);
  const wanted = tractor ? { machineIds: [await machine(tractor)], operatorId: operator } : { operatorId: operator };
  const booked = await book(day, "", { serviceId: services[service], estimatedQuantity: service === "combine_harvester" ? acres : hours, ...slot(day, 8, hours, wanted) }, farmer);
  if (booked.status !== 200) throw new Error(JSON.stringify(booked.data));
  const id = booked.data.id;
  await q("UPDATE booking SET queued_at = now() - interval '9 days', status = 'in_progress' WHERE id = $1", [id]);
  await q("UPDATE machine_schedule SET starts_at = now() - interval '90 minutes', ends_at = now() - interval '90 minutes' + (ends_at - starts_at) WHERE booking_id = $1", [id]);
  await q("UPDATE operator_schedule SET starts_at = now() - interval '90 minutes', ends_at = now() - interval '90 minutes' + (ends_at - starts_at) WHERE booking_id = $1", [id]);
  const engine = booked.data.placed.machines[0].machineId;
  const card = await one(
    "INSERT INTO job_card (booking_id, machine_id, operator_id, started_at, hour_meter_start) SELECT $1, id, $2, now() - interval '1 hour', engine_hours FROM machine WHERE id = $3 RETURNING id::int, hour_meter_start::float8 AS meter",
    [id, operator, engine],
  );
  return { ...farmer, id, day, card: card.id, meter: card.meter, engine, machines: booked.data.placed.machines.map((m) => m.machineId) };
};
const stop = (job, more = {}, as) => send("POST", `/api/jobs/${job.id}/breakdown`, { machineId: job.engine, meterEnd: job.meter + 1, acresDone: 4, note: "Belt broke", ...more }, as);
const booking = (id) => one("SELECT *, estimated_quantity::float8 AS quantity FROM booking WHERE id = $1", [id]);
const repair = (id) => send("POST", `/api/machines/${id}/repaired`, {});
const bill = async (id) => {
  await q("UPDATE job_card SET finished_field_photo_path = 'test.jpg', farmer_confirmed_at = now() WHERE booking_id = $1", [id]);
  return one("SELECT minimum_charge::float8 AS minimum, billable_quantity::float8 AS quantity, billable_amount::float8 AS amount FROM job_card_billable WHERE booking_id = $1", [id]);
};

// ---------- 4 of 10 acres ----------
{
  const job = await running();
  const first = await booking(job.id);
  const mistakes = await Promise.all([stop(job, { meterEnd: job.meter - 1 }), stop(job, { acresDone: 10 }), stop(job, { meterEnd: job.meter + 90 }), stop(job, { machineId: await machine("CH-01") }), stop(job, { note: "" }), stop(job, { acresDone: undefined })]);
  check("wrong entries are refused", mistakes.every((r) => r.status === 400) && JSON.stringify(mistakes.map(code)) === JSON.stringify(["METER_ORDER", "FIELD_DONE", "METER_TOO_HIGH", "WRONG_MACHINE", "CHECK_FORM", "CHECK_FORM"]), mistakes.map((r) => r.data));
  check("and nothing changes", (await booking(job.id)).status === "in_progress" && (await one("SELECT ended_at FROM job_card WHERE id = $1", [job.card])).ended_at === null);
  check("another operator, or a visitor, cannot stop this job", (await stop(job, {}, operatorCookie)).status === 404 && (await stop(job, {}, "")).status === 401);

  const taps = await Promise.all([stop(job), stop(job), stop(job)]);
  const [{ data }] = taps;
  check("three taps make one follow-on job", taps.every((r) => r.status === 200 && r.data.nextBookingId === data.nextBookingId) && (await q("SELECT 1 FROM booking WHERE continues_booking_id = $1", [job.id])).length === 1, taps.map((r) => r.data));
  check("4 acres are saved and 6 are left", data.acresDone === 4 && data.acresLeft === 6, data);
  const [closed, next] = [await booking(job.id), await booking(data.nextBookingId)];
  check("the first job is closed", closed.status === "completed");
  check("the rest keeps the price and the queue place", next.quoted_rate === first.quoted_rate && next.queued_at.getTime() === first.queued_at.getTime() && next.quantity === 3, next);
  const machines = await q("SELECT machine_id FROM machine_schedule WHERE booking_id = $1 AND NOT is_cancelled", [next.id]);
  check("another tractor comes, with the same working rotavator", machines.length === 2 && !machines.some((m) => m.machine_id === job.engine) && machines.some((m) => m.machine_id === job.machines[1]), [machines, job.machines]);
  const block = await one("SELECT starts_at, travel_minutes FROM machine_schedule WHERE booking_id = $1 AND NOT is_cancelled ORDER BY starts_at LIMIT 1", [next.id]);
  check("it does not have to leave before now", block.starts_at.getTime() >= Date.now() - 5_000, block);
  const old = await q("SELECT ends_at FROM machine_schedule WHERE booking_id = $1 AND NOT is_cancelled", [job.id]);
  check("the first machine's calendar ends now", old.length === 2 && old.every((b) => Math.abs(b.ends_at.getTime() - Date.now()) < 20_000), old);
  check("the machine is under repair and cannot be booked", (await one("SELECT status FROM machine WHERE id = $1", [job.engine])).status === "under_repair" && (await book(job.day, "Rau", slot(job.day, 9, 1, { machineIds: [job.engine] }))).status === 409);
  const farmer = await q("SELECT body FROM notification_outbox WHERE dedupe_key = $1", [`job_stopped:${job.card}`]);
  check("the farmer gets one Hindi message", farmer.length === 1 && /4 एकड़/.test(farmer[0].body) && /6 एकड़/.test(farmer[0].body) && !/\{\w+\}/.test(farmer[0].body), farmer);
  console.log("     ", farmer[0].body);
  const mechanic = await one("SELECT body FROM notification_outbox WHERE template_code = 'breakdown_alert' ORDER BY id DESC LIMIT 1");
  check("the mechanic learns which machine and where", mechanic.body.includes("TR-05") && mechanic.body.includes("राऊ") && !/\{\w+\}/.test(mechanic.body), mechanic);
  const paid = await bill(job.id);
  check("the first part is billed for its own hour, with no minimum", paid.quantity === 1 && paid.minimum === 0 && paid.amount === Number(first.quoted_rate), paid);
  check("the second part has no minimum either", Number(next.minimum_charge) === 0, next);

  check("a repaired machine can be booked again", (await repair(job.engine)).status === 200 && (await repair(job.engine)).status === 409 && (await one("SELECT status FROM machine WHERE id = $1", [job.engine])).status === "available");
}
// ---------- Nothing done ----------
{
  const job = await running();
  const first = await booking(job.id);
  const { data } = await stop(job, { meterEnd: job.meter, acresDone: 0 });
  const [closed, next] = [await booking(job.id), await booking(data.nextBookingId)];
  check("0 acres: the first job is cancelled and all 10 acres move", closed.status === "cancelled" && data.acresLeft === 10 && next.quantity === first.quantity, [data, closed.status]);
  check("the whole job keeps its minimum charge", next.minimum_charge === first.minimum_charge && Number(first.minimum_charge) > 0, [first.minimum_charge, next.minimum_charge]);
  check("sending it again gives the same answer", (await stop(job, { acresDone: 0 })).data.nextBookingId === data.nextBookingId);
  await repair(job.engine);
}
// ---------- The second machine breaks too ----------
{
  const job = await running();
  const { data } = await stop(job);
  await q("DELETE FROM machine_schedule WHERE booking_id = $1", [data.nextBookingId]);
  await q("DELETE FROM operator_schedule WHERE booking_id = $1", [data.nextBookingId]);
  await q("UPDATE booking SET status = 'in_progress' WHERE id = $1", [data.nextBookingId]);
  const tr6 = await machine("TR-06");
  const card = await one("INSERT INTO job_card (booking_id, machine_id, operator_id, started_at, hour_meter_start) SELECT $1, id, $2, now() - interval '1 hour', engine_hours FROM machine WHERE id = $3 RETURNING id::int, hour_meter_start::float8 AS meter", [data.nextBookingId, other, tr6]);
  const again = await stop({ id: data.nextBookingId, card: card.id, engine: tr6, meter: card.meter }, { acresDone: 2.5 });
  check("a third machine gets the last 3.5 acres", again.status === 200 && again.data.acresLeft === 3.5, again.data);
  await repair(job.engine);
  await repair(tr6);
}
// ---------- The rotavator breaks, not the tractor ----------
{
  const job = await running();
  const [, rotavator] = job.machines;
  const { data } = await stop(job, { machineId: rotavator });
  const used = (await q("SELECT machine_id FROM machine_schedule WHERE booking_id = $1 AND NOT is_cancelled", [data.nextBookingId])).map((m) => m.machine_id);
  check("only the rotavator is replaced", used.includes(job.engine) && !used.includes(rotavator), [used, job.machines]);
  await repair(rotavator);
}
// ---------- A combine, billed by the acre ----------
{
  const job = await running({ tractor: "CH-02", service: "combine_harvester", hours: 5 });
  const { data } = await stop(job);
  const next = await booking(data.nextBookingId);
  check("with no other combine, 6 acres wait in the queue", data.next === null && next.status === "queued" && next.quantity === 6, data);
  const queue = await send("GET", `/api/queue?serviceId=${services.combine_harvester}`);
  check("at the farmer's old place", queue.data.some((r) => r.bookingId === Number(next.id) && new Date(r.queuedAt).getTime() === next.queued_at.getTime()), queue.data);
  const paid = await bill(job.id);
  check("the bill is for 4 acres", paid.quantity === 4 && paid.amount === 4 * Number(next.quoted_rate), paid);
  check("the farmer is told it waits", /job_waits/.test((await one("SELECT template_code t FROM notification_outbox WHERE dedupe_key = $1", [`job_stopped:${job.card}`])).t));
  await repair(job.engine);
}
// ---------- A machine at the end of its service hours ----------
{
  const job = await running({ tractor: "TR-06", operator: other, hours: 3 });
  await q("UPDATE machine SET last_service_engine_hours = engine_hours - coalesce(service_interval_hours, (SELECT service_interval_hours FROM machine_type t WHERE t.id = machine_type_id)) + 1 WHERE id = $1", [job.engine]);
  const done = await stop(job);
  check("a machine due for service can still close its job", done.status === 200, done.data);
}
// ---------- Its later jobs ----------
{
  const day = nextDay();
  const later = await book(day, "Rau", slot(day, 9, 2, { machineIds: [await machine("TR-07")] }));
  const job = await running({ tractor: "TR-07" });
  const operator = await stop(job);
  const event = { cause: "breakdown", machineId: job.engine, note: "Belt broke", startsAt: new Date(Date.now() + 60_000).toISOString(), endsAt: time(day, 23) };
  if (Date.parse(event.endsAt) - Date.parse(event.startsAt) > 15 * 86_400_000) event.startsAt = time(day, 0);
  const count = () => one("SELECT (SELECT count(*)::int FROM maintenance_event WHERE machine_id = $1 AND resolved_at IS NULL AND kind = 'breakdown') e, (SELECT count(*)::int FROM notification_outbox WHERE template_code = 'breakdown_alert') m", [job.engine]);
  const before = await count();
  const seen = await send("POST", "/api/replans/preview", event);
  const mine = seen.data.find((j) => j.bookingId === later.data.id);
  check("staff can move its later jobs with re-plan", operator.status === 200 && mine?.new && !mine.new.machineIds.includes(job.engine), seen.data);
  const items = seen.data.map((j) => ({ bookingId: j.bookingId, oldStartsAt: j.old.startsAt, ...(j.new ? { action: "move", startsAt: j.new.startsAt, machineIds: j.new.machineIds, operatorId: j.new.operatorId } : { action: "queue" }) }));
  const saved = await send("POST", "/api/replans", { key: crypto.randomUUID(), event, items });
  check("the mechanic is not told twice", saved.status === 200 && JSON.stringify(await count()) === JSON.stringify(before), [before, await count(), saved.data]);
  await repair(job.engine);
  check("Repaired also opens its calendar", (await one("SELECT count(*)::int n FROM machine_schedule WHERE machine_id = $1 AND kind = 'breakdown' AND NOT is_cancelled AND ends_at > now()", [job.engine])).n === 0);
  check("an operator cannot mark a repair", (await send("POST", `/api/machines/${job.engine}/repaired`, {}, operatorCookie)).status === 403);
}
await finish();
