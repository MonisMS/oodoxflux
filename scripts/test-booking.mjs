// Checks the booking rules through the real API, including people booking at the same second.
//   npm run test:booking     with the app running on a LOCAL database. It adds rows: run npm run db:reset after it.
import { createHmac } from "node:crypto";
import { base, book, check, code, farmerIn, finish, machine, nextDay, one, operatorCookie, operators, q, send, services, slot, time } from "./test-help.mjs";

// ---------- The last tractor ----------
{
  const day = nextDay();
  const tractors = await q("SELECT m.id FROM machine m JOIN machine_type t ON t.id = m.machine_type_id WHERE t.code = 'tractor' ORDER BY m.code");
  for (const t of tractors.slice(1)) await q("INSERT INTO machine_schedule (machine_id, kind, starts_at, ends_at) VALUES ($1, 'service', $2, $3)", [t.id, time(day, 5), time(day, 21)]);
  const people = [];
  for (let i = 0; i < 10; i += 1) people.push(await farmerIn("Rau"));
  const before = await one("SELECT (SELECT count(*) FROM booking) b, (SELECT count(*) FROM notification_outbox) m");
  const results = await Promise.all(people.map((p) => book(day, "Rau", slot(day, 9, 2), p)));
  const won = results.filter((r) => r.status === 200);
  check("ten people book the last tractor at once: one gets it", won.length === 1 && results.filter((r) => code(r) === "SLOT_NOT_FREE").length === 9, results.map((r) => [r.status, code(r)]));
  const after = await one("SELECT (SELECT count(*) FROM booking) b, (SELECT count(*) FROM notification_outbox) m");
  check("the nine refused leave nothing behind", after.b - before.b === 1 && after.m - before.m === 1, { before, after });
}
// ---------- Two services, one tractor ----------
{
  const day = nextDay();
  const tr3 = await machine("TR-03");
  const a = await book(day, "Rau", slot(day, 9, 2, { machineIds: [tr3] }));
  const b = await book(day, "Rau", { serviceId: services.seed_drill, ...slot(day, 10, 2, { machineIds: [tr3] }) });
  check("rotavator and seed drill cannot share TR-03", a.status === 200 && a.data.placed.machines.some((m) => m.code === "TR-03") && b.status === 409, [a.data, b.data]);
  check("a rotavator job books tractor, rotavator and operator", a.data.placed.machines.length === 2 && a.data.placed.operatorId > 0, a.data);
  check("the first job of the day includes the drive from the depot", a.data.placed.machines[0].travelMinutes > 0, a.data);
}
// ---------- Drive time, both ways ----------
{
  const day = nextDay();
  const tr = await machine("TR-01");
  const only = { machineIds: [tr], operatorId: operators[0] };
  const first = await book(day, "Mhow", slot(day, 12, 2, only));
  const drive = async (hour) => book(day, "Sanwer", slot(day, hour, 2, only));
  const straightAfter = await drive(14);
  const straightBefore = await drive(10);
  check("a job is booked in Mhow at noon", first.status === 200, first.data);
  check("the next job in Sanwer cannot start with no time to drive", straightAfter.status === 409, straightAfter.data);
  check("nor can one end in Sanwer just as Mhow starts", straightBefore.status === 409, straightBefore.data);
  const later = await drive(16.5);
  check("it can start after the drive", later.status === 200 && later.data.placed.machines[0].travelMinutes > 60, later.data);
  const otherTractor = await book(day, "Sanwer", slot(day, 9.5, 2, { machineIds: [await machine("TR-02")], operatorId: operators[0] }));
  check("the operator needs drive time too, even on another tractor", otherTractor.status === 409, otherTractor.data);
}
{
  const day = nextDay();
  const only = { machineIds: [await machine("TR-01")] };
  const [x, y] = [await farmerIn("Mhow"), await farmerIn("Sanwer")];
  const both = await Promise.all([book(day, "", slot(day, 9, 2, only), x), book(day, "", slot(day, 11, 2, only), y)]);
  check("neighbouring jobs saved at the same second still leave time to drive", both.filter((r) => r.status === 200).length === 1, both.map((r) => r.data));
}
{
  // The drive to Mhow at noon was counted from the depot. A job in Mhow just before it leaves nothing to drive.
  const day = nextDay();
  const only = { machineIds: [await machine("TR-01")], operatorId: operators[0] };
  const noon = await book(day, "Mhow", slot(day, 12, 2, only));
  const own = () => one(`SELECT ms.travel_minutes::int AS drive, ms.starts_at + make_interval(mins => ms.travel_minutes::int) AS work, os.starts_at AS "operatorFrom"
    FROM machine_schedule ms JOIN operator_schedule os ON os.booking_id = ms.booking_id AND NOT os.is_cancelled WHERE ms.booking_id = $1 AND ms.machine_id = $2 AND NOT ms.is_cancelled`, [noon.data.id, only.machineIds[0]]);
  const alone = await own();
  const before = await book(day, "Mhow", slot(day, 10, 2, only));
  const after = await own();
  check("a job can be put before another in the same village, and the drive between them goes", before.status === 200 && alone.drive > 0 && after.drive === 0 && after.work.getTime() === alone.work.getTime() && after.operatorFrom.getTime() === alone.work.getTime(), [before.data, alone, after]);
  await send("POST", `/api/bookings/${before.data.id}/cancel`, { reason: "Changed their mind" });
  check("when it is cancelled the drive from the depot comes back", JSON.stringify(await own()) === JSON.stringify(alone), [await own(), alone]);
}
{
  const day = nextDay();
  const called = (more) => book(day, "Rau", more);
  const wrong = [await called({ bookedByPhone: "9876543210" }), await called({ bookedByName: "Sarpanch", bookedByPhone: "123" })];
  const right = await called({ bookedByName: " Sarpanch ", bookedByPhone: "9876543210" });
  const saved = await one("SELECT booked_by_name AS name, booked_by_phone AS phone FROM booking WHERE id = $1", [right.data.id]);
  check("who called for the farmer is saved, and a phone number needs a name", wrong.every((r) => r.status === 400) && saved.name === "Sarpanch" && saved.phone === "9876543210", [wrong.map((r) => r.data), saved]);
}
// ---------- Leave ----------
{
  const day = nextDay();
  const [away] = operators;
  const job = await book(day, "Rau", slot(day, 9, 2, { operatorId: away }));
  const leave = (more) => send("POST", `/api/operators/${away}/leave`, { from: time(day, 0), to: time(day, 23), note: "Sowing at home", ...more });
  check("leave is refused while the operator has a job", code(await leave()) === "OPERATOR_HAS_JOBS");
  const moved = await leave({ reassign: true });
  check("the job goes to another operator at the same time", moved.status === 200 && moved.data.reassigned[0].operatorId !== away, moved.data);
  const blocks = await q("SELECT machine_id FROM machine_schedule WHERE booking_id = $1 AND NOT is_cancelled ORDER BY 1", [job.data.id]);
  check("it keeps the same machines", JSON.stringify(blocks.map((b) => b.machine_id)) === JSON.stringify(job.data.placed.machines.map((m) => m.machineId).sort((a, b) => a - b)), blocks);
  check("the farmer is told about the new operator", (await one("SELECT count(*)::int n FROM notification_outbox WHERE dedupe_key LIKE $1", [`booking_confirmed:${job.data.id}:%`])).n === 2);
  check("an operator on leave cannot be booked", (await book(day, "Rau", slot(day, 15, 1, { operatorId: away }))).status === 409);
}
// ---------- 100 mm of rain ----------
{
  const day = nextDay();
  const farmer = await farmerIn("Betma");
  const sow = () => book(day, "", { serviceId: services.seed_drill, crop: "soybean", ...slot(day, 9, 2) }, farmer);
  const rain = (mm, on) => q("INSERT INTO rainfall (village_id, rained_on, mm, entered_by) VALUES ($1, $2, $3, 1) ON CONFLICT (village_id, rained_on) DO UPDATE SET mm = excluded.mm", [farmer.village, on, mm]);
  check("soybean sowing waits for rain", code(await sow()) === "WAITING_FOR_RAIN");
  await rain(99.9, day);
  check("99.9 mm is not enough", code(await sow()) === "WAITING_FOR_RAIN");
  await rain(500, "2026-05-31");
  check("rain before 1 June does not count", code(await sow()) === "WAITING_FOR_RAIN");
  check("wheat does not wait", (await book(day, "Betma", { serviceId: services.seed_drill, crop: "wheat", ...slot(day, 9, 2) })).status === 200);
  const queued = await book(day, "", { serviceId: services.seed_drill, crop: "soybean" }, farmer);
  check("soybean can still join the queue", queued.status === 200 && queued.data.status === "queued", queued.data);
  await rain(100, day);
  const sown = await send("POST", `/api/bookings/${queued.data.id}/reschedule`, slot(day, 13, 2));
  check("at 100 mm the waiting farmer can be given a time", sown.status === 200, sown.data);
}
// ---------- The queue ----------
{
  const day = nextDay();
  const early = await farmerIn("Rau");
  const request = await one("INSERT INTO booking_request (channel, caller_phone, received_at) VALUES ('missed_call', '9811111111', now() - interval '300 days') RETURNING id").catch(async () =>
    one("SELECT id FROM booking_request WHERE status = 'new' ORDER BY received_at LIMIT 1"));
  const requestId = Number(request.id);
  const normal = await book(day, "Rau");
  const twice = await Promise.all([book(day, "", { requestId }, early), book(day, "", { requestId, serviceId: services.seed_drill }, early)]);
  const kept = twice.find((r) => r.status === 200);
  check("two staff answer one request: it is booked once", twice.filter((r) => r.status === 200).length === 1, twice.map((r) => r.data));
  const at = await one("SELECT b.queued_at = r.received_at AS same FROM booking b JOIN booking_request r ON r.id = b.booking_request_id WHERE b.id = $1", [kept.data.id]);
  check("the farmer keeps the time they first asked", at.same);
  const move = (body) => send("POST", `/api/bookings/${normal.data.id}/move-up`, body);
  check("moving up without a reason is refused", (await move({ priority: 5, reason: "" })).status === 400);
  const up = await move({ priority: 5, reason: "Field floods tomorrow" });
  check("moving up with a reason works and is recorded", up.status === 200 && up.data.to < up.data.from && (await q("SELECT 1 FROM audit_log WHERE action = 'booking.moved_up' AND entity_id = $1", [normal.data.id])).length === 1, up.data);
  const list = await send("GET", `/api/queue?serviceId=${services.tractor_rotavator}`);
  check("the office queue lists them in order", list.data.every((r, i) => r.position === i + 1) && list.data.some((r) => r.suggestedHours === 2), list.data);
}
{
  const day = nextDay();
  const farmer = await farmerIn("Rau");
  const taps = await Promise.all([1, 2, 3].map(() => book(day, "", {}, farmer)));
  check("tapping Save three times makes one booking", taps.filter((r) => r.status === 200).length === 1 && taps.filter((r) => code(r) === "SAME_BOOKING").length === 2, taps.map((r) => r.data));
}
// ---------- Prices ----------
{
  const day = nextDay();
  const member = await farmerIn("Rau");
  const group = await one("INSERT INTO farmer_group (name, village_id, leader_farmer_id) VALUES ('Test group ' || now(), $1, $2) RETURNING id", [member.village, member.farmerId]);
  await q("UPDATE farmer SET farmer_group_id = $1 WHERE id = $2", [group.id, member.farmerId]);
  await q("INSERT INTO rate_card (rental_service_id, farmer_group_id, rate, valid_from) VALUES ($1, $2, 850, '2026-04-01')", [services.tractor_rotavator, group.id]);
  const [inGroup, alone] = [await book(day, "", {}, member), await book(day, "Rau")];
  check("a group member gets the group's rate, others the normal one", inGroup.data.rate === "850.00" && alone.data.rate === "1000.00", [inGroup.data, alone.data]);
  await q("UPDATE rate_card SET rate = 950 WHERE farmer_group_id = $1", [group.id]);
  check("a later price change does not touch a booking", (await one("SELECT quoted_rate FROM booking WHERE id = $1", [inGroup.data.id])).quoted_rate === "850.00");
}
// ---------- Moving and cancelling ----------
{
  const day = nextDay();
  const tr = { machineIds: [await machine("TR-02")] };
  const [a, b] = [await book(day, "Rau", slot(day, 8, 2, tr)), await book(day, "Rau", slot(day, 14, 2, tr))];
  const blocks = () => q("SELECT machine_id, starts_at FROM machine_schedule WHERE booking_id = $1 AND NOT is_cancelled ORDER BY 1", [a.data.id]);
  const before = JSON.stringify(await blocks());
  const clash = await send("POST", `/api/bookings/${a.data.id}/reschedule`, slot(day, 14, 2, tr));
  check("moving onto a taken slot is refused and the old slot stays", clash.status === 409 && JSON.stringify(await blocks()) === before, clash.data);
  check("cancelling needs a reason", (await send("POST", `/api/bookings/${b.data.id}/cancel`, {})).status === 400);
  const cancelled = await send("POST", `/api/bookings/${b.data.id}/cancel`, { reason: "Farmer sold the crop early" });
  const move = await send("POST", `/api/bookings/${a.data.id}/reschedule`, slot(day, 14, 2, tr));
  check("cancelling frees the slot, so the move now works", cancelled.status === 200 && move.status === 200, [cancelled.data, move.data]);
  const restored = await send("POST", `/api/bookings/${a.data.id}/reschedule`, slot(day, 8, 2, tr));
  const notices = await q("SELECT id::int FROM notification_outbox WHERE dedupe_key LIKE $1 ORDER BY id", [`booking_confirmed:${a.data.id}:%`]);
  const pending = (await send("GET", "/api/messages")).data;
  const shown = notices.filter((notice) => pending.some((row) => row.id === notice.id));
  check("returning to the original time shows only the current assignment",
    restored.status === 200 && notices.length === 3 && shown.length === 1 && shown[0].id === notices[2].id);
}
// ---------- Messages and links ----------
{
  const day = nextDay();
  const farmer = await farmerIn("Rau");
  await q("UPDATE farmer SET preferred_language = 'hi' WHERE id = $1", [farmer.farmerId]);
  const booked = await book(day, "", {}, farmer);
  await send("POST", `/api/bookings/${booked.data.id}/reschedule`, slot(day, 9, 2));
  const messages = await q("SELECT body, status FROM notification_outbox o JOIN farmer f ON f.phone = o.to_phone WHERE f.id = $1 ORDER BY o.id DESC LIMIT 2", [farmer.farmerId]);
  check("the farmer gets a Hindi message for the queue and for the time", messages.length === 2 && messages.every((m) => /[ऀ-ॿ]/.test(m.body) && !/\{\w+\}/.test(m.body) && m.status === "queued"), messages);
  const { cost, rate } = await one("SELECT greatest(quoted_rate * estimated_quantity, minimum_charge)::float8 AS cost, quoted_rate::float8 AS rate FROM booking WHERE id = $1", [booked.data.id]);
  const rupees = (amount) => `₹${amount.toLocaleString("en-IN")}`;
  check("both say the price and booking number, for a farmer without internet",
    messages.every((m) => m.body.includes(`रेट: ${rupees(rate)} प्रति`) && m.body.includes(`अंदाज़न खर्च: ${rupees(cost)}`) && m.body.includes(`DHR-${String(booked.data.id).padStart(4, "0")}`)), messages);
  check("the queue message says which field", messages[1].body.includes("खेत: "), messages[1].body);
  const texts = (await send("GET", "/api/messages")).data;
  const short = texts.find((row) => row.body === messages[0].body);
  check("the SMS is short: time, operator, price and number, in at most 2 parts",
    short.sms.length <= 134 && /9:00/.test(short.sms) && short.sms.includes(`₹${rate.toLocaleString("en-IN")}/`) && /ऑपरेटर \d{10}/.test(short.sms) && short.sms.includes("DHR-") && !/http|undefined|null|NaN/.test(short.sms), short.sms);
  check("every waiting message has an SMS text", texts.every((row) => row.sms && !/undefined|null|NaN|\{/.test(row.sms)), texts.filter((row) => !row.sms));
  const bySms = await send("POST", `/api/messages/${short.id}/sent?by=sms`);
  const kept = await one("SELECT channel::text, status::text, body FROM notification_outbox WHERE id = $1", [short.id]);
  check("sending by SMS keeps the text that was sent", bySms.status === 200 && kept.channel === "sms" && kept.status === "sent" && kept.body === short.sms, kept);
  check("another way of sending is refused", (await send("POST", `/api/messages/${texts.find((row) => row.id !== short.id).id}/sent?by=pigeon`)).status === 400);
  console.log("     ", short.sms);
  // Missed calls.
  const phone = "7999912345";
  const [first, again, future] = [new Date(Date.now() - 5 * 3_600_000).toISOString(), undefined, new Date(Date.now() + 3_600_000).toISOString()];
  const missed = (calledAt) => send("POST", "/api/requests", { channel: "missed_call", callerPhone: phone, calledAt });
  const saved = await missed(again);
  const earlier = await missed(first);
  check("a missed call keeps the earliest time, and is saved once", saved.status === 201 && earlier.data.merged && Date.parse(earlier.data.request.receivedAt) === Date.parse(first), earlier.data);
  check("a call from the future is refused", (await missed(future)).status === 400);
  const path = new URL(/https?:\S+/.exec(messages[0].body)[0]).pathname;
  const open = await fetch(base + path);
  check("the link in the message opens without a login", open.status === 200);
  const [id, version, mark] = path.replace("/f/", "").split(/-(\d+)-(.*)/s);
  check("the same link with another farmer's number does not", (await fetch(`${base}/f/${Number(id) + 1}-${version}-${mark}`)).status === 404);
  const { full_name: fullName } = await one("SELECT full_name FROM farmer WHERE id = $1", [farmer.farmerId]);
  const renamed = await send("PATCH", `/api/farmers/${farmer.farmerId}`, { fullName: `${fullName} Ji` });
  check("changing only a farmer's name keeps their link", renamed.status === 200 && (await fetch(base + path)).status === 200, renamed);
  const moved = await send("PATCH", `/api/farmers/${farmer.farmerId}`, { phone: "6999999901" });
  check("a new phone number stops the old link", moved.status === 200 && (await fetch(base + path)).status === 404, moved);
  check("the outbox hides revoked links", !(await send("GET", "/api/messages")).data.some((row) => row.body.includes(path)));
  console.log("     ", messages[0].body);
}
// ---------- The farmer changes the day from their own link ----------
{
  const [day, later] = [nextDay(), nextDay()];
  const [mine, other] = [await farmerIn("Rau"), await farmerIn("Rau")];
  const linkOf = async ({ farmerId }) => {
    const { v } = await one("SELECT link_version AS v FROM farmer WHERE id = $1", [farmerId]);
    return `${farmerId}-${v}-${createHmac("sha256", process.env.SESSION_SECRET).update(`farmer-link:${farmerId}:${v}`).digest("base64url").slice(0, 22)}`;
  };
  const [token, theirs] = [await linkOf(mine), await linkOf(other)];
  const { id } = (await book(day, "Rau", {}, mine)).data;
  const change = (preferredDate, as = token, booking = id) => send("PATCH", `/api/f/${as}/bookings/${booking}`, { preferredDate }, "");
  const row = () => one("SELECT preferred_date::text AS day, quoted_rate AS rate, queued_at::text AS asked FROM booking WHERE id = $1", [id]);
  const before = await row();
  const seen = (await send("GET", `/api/f/${token}`, undefined, "")).data;
  const shown = seen.bookings.find((b) => b.id === id);
  check("the farmer's page shows their phone, the price and that the day can change", /^[6-9]\d{9}$/.test(seen.farmer.phone) && Number(shown.quotedRate) === Number(before.rate) && shown.canChangeDate, shown);
  check("another farmer's link cannot change it", (await change(later, theirs)).status === 404 && (await row()).day === day);
  check("a past day is refused", code(await change("2020-01-01")) === "PAST_DATE" && (await row()).day === day);
  check("a day that does not exist is refused", (await change("2027-02-31")).status === 400);
  const moved = await change(later);
  const after = await row();
  check("the farmer moves their day, and keeps their price and place in the queue", moved.status === 200 && after.day === later && after.rate === before.rate && after.asked === before.asked, [moved.data, after]);
  const fixed = await book(day, "Rau", slot(day, 15, 2), other);
  check("a job with a time can only be moved by the office", fixed.status === 200 && code(await change(later, theirs, fixed.data.id)) === "USE_RESCHEDULE", fixed.data);
}
// ---------- Wrong input ----------
{
  const day = nextDay();
  const combine = { serviceId: services.combine_harvester, estimatedQuantity: undefined };
  check("CH-01 is overdue for service, so it is refused", (await book(day, "Rau", { ...combine, ...slot(day, 9, 2, { machineIds: [await machine("CH-01")] }) })).status === 409);
  const farmer = await farmerIn("Rau");
  const harvest = await book(day, "", { ...combine, ...slot(day, 9, 2) }, farmer);
  check("CH-02 can be booked, and the size comes from the field", harvest.status === 200 && Number((await one("SELECT estimated_quantity q FROM booking WHERE id = $1", [harvest.data.id])).q) === farmer.acres, harvest.data);
  check("a machine job needs a crop", (await book(day, "Rau", { crop: undefined })).data.error.fields.crop);
  check("another farmer's field is refused", code(await book(day, "", { fieldId: farmer.fieldId }, await farmerIn("Mhow"))) === "WRONG_FIELD");
  check("a past date is refused", code(await book("2026-07-01", "Rau")) === "PAST_DATE");
  check("work before 6 am or after 8 pm is refused", code(await book(day, "Rau", slot(day, 5, 1))) === "OUTSIDE_WORK_DAY" && code(await book(day, "Rau", slot(day, 19, 2))) === "OUTSIDE_WORK_DAY");
  const tool = async (toolKind) => send("POST", "/api/bookings", { farmerId: (await farmerIn("Rau")).farmerId, serviceId: services.small_tools, toolKind, preferredDate: day, estimatedQuantity: 2 });
  const [s1, s2, p1] = [await tool("battery_sprayer"), await tool("battery_sprayer"), await tool("water_pump")];
  check("sprayers and pumps have separate waiting lists", s2.data.queuePosition === s1.data.queuePosition + 1 && p1.data.queuePosition === 1, [s1.data, s2.data, p1.data]);
  const tries = await Promise.all([
    send("POST", "/api/bookings", {}, operatorCookie), send("GET", "/api/queue", undefined, operatorCookie), send("GET", `/api/schedule?date=${day}`, undefined, operatorCookie),
    send("POST", "/api/bookings/1/cancel", {}, operatorCookie), send("POST", "/api/bookings/1/reschedule", {}, operatorCookie), send("POST", "/api/bookings/1/move-up", {}, operatorCookie),
    send("PATCH", "/api/bookings/1", {}, operatorCookie), send("POST", "/api/operators/1/leave", {}, operatorCookie), send("GET", "/api/availability", undefined, operatorCookie),
  ]);
  check("an operator is refused by every booking API", tries.every((r) => r.status === 403), tries.map((r) => r.status));
  const board = await send("GET", `/api/schedule?date=${day}`);
  check("the board shows the day", board.data.machines.length === 25 && board.data.operators.length === 10 && board.data.machineBlocks.length > 0, board.data);
}
await finish();
