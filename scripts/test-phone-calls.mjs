// What the app saves after a call. With "voice", whole calls too: a made-up farmer speaks Hindi (Sarvam's voice),
// scripts/phone.mjs holds the line, and the app listens, asks and saves.
// Started by scripts/test-phone.mjs. It removes the requests it made.
import { spawn } from "node:child_process";
import WebSocket from "ws";
import { check as pass, db, one, q, base, send } from "./test-help.mjs";
import { indiaDay } from "../shared/dates.ts";

const check = (name, ok, detail) => (pass(name, ok, detail), ok || (globalThis.phoneFailed = (globalThis.phoneFailed ?? 0) + 1));
const withVoice = process.argv[3] === "voice";
const secret = process.env.PHONE_LINE_SECRET;
const day = (days) => indiaDay(Date.now() + days * 86_400_000);
const NUMBERS = { full: "6000000901", fix: "6000000902", hang: "6000000903", missed: "6000000904", report: "6000000905", free: "6000000906" };
const clean = async () => {
  const numbers = Object.values(NUMBERS);
  await q("DELETE FROM audit_log WHERE entity = 'booking_request' AND entity_id IN (SELECT id FROM booking_request WHERE caller_phone = ANY($1))", [numbers]);
  await q("DELETE FROM booking_request WHERE caller_phone = ANY($1)", [numbers]);
  await q("DELETE FROM audit_log WHERE action = 'phone.call' AND details ->> 'from' = ANY($1)", [numbers]);
  await q("DELETE FROM farmer WHERE phone = $1", [NUMBERS.fix]);
};
await clean();
await q("INSERT INTO farmer (full_name, phone, village_id) SELECT 'Suresh Verma', $1, id FROM village WHERE name = 'Hatod'", [NUMBERS.fix]);

const speech = async (text) => {
  const response = await fetch("https://api.sarvam.ai/text-to-speech", {
    method: "POST", headers: { "Content-Type": "application/json", "api-subscription-key": process.env.SARVAM_API_KEY },
    body: JSON.stringify({ text, language_code: "hi-IN", model: "bulbul:v3", speaker: "rohan", speech_sample_rate: 8000 }),
  });
  if (!response.ok) throw new Error(`Sarvam: ${response.status} ${await response.text()}`);
  return Buffer.from((await response.json()).audios[0], "base64").subarray(44);
};

const line = withVoice && spawn(process.execPath, ["--env-file=.env.local", "--no-warnings", "scripts/phone.mjs", new URL(base).port || "3000", "local"], { stdio: ["ignore", "pipe", "inherit"] });
if (line) await new Promise((done, fail) => (line.stdout.once("data", done), line.once("exit", () => fail(new Error("scripts/phone.mjs stopped: is it already running?")))));
if (line) line.stdout.on("data", (text) => process.stdout.write(text));
// Exotel leaves the token out of the address and sends it in the first message.
const address = "ws://127.0.0.1:3198/api/phone";

/** Rings, and gives one answer after each beep. */
async function ring(id, from, answers) {
  const sounds = await Promise.all(answers.map((answer) => (answer.length > 1 && answer !== "hang up" ? speech(answer) : answer)));
  const socket = new WebSocket(address);
  const give = (event) => socket.readyState === 1 && socket.send(JSON.stringify({ stream_sid: id, ...event }));
  let ends = Date.now(), speaking = null, spokeAt = 0, waited = [];
  await new Promise((done) => {
    const timer = setInterval(() => {
      const piece = speaking?.subarray(0, 320);
      if (piece?.length === 320) speaking = speaking.subarray(320);
      else if (speaking) [speaking, spokeAt] = [null, Date.now()];
      give({ event: "media", media: { payload: (piece?.length === 320 ? piece : Buffer.alloc(320, 1)).toString("base64") } });
    }, 20);
    const close = () => (clearInterval(timer), clearTimeout(late), socket.close(), done());
    const late = setTimeout(close, 90_000);
    socket.on("open", () => (give({ event: "connected" }), give({ event: "start", start: { stream_sid: id, call_sid: id, from: `0${from}`, custom_parameters: { token: secret } } })));
    socket.on("close", close);
    socket.on("message", (data) => {
      const event = JSON.parse(data);
      if (event.event === "media") {
        const ms = Buffer.from(event.media.payload, "base64").length / 16;
        // The tick is shorter than a full piece: only speech counts as an answer to the farmer.
        if (spokeAt && ms === 100) (waited.push(Date.now() - spokeAt), (spokeAt = 0));
        ends = Math.max(ends, Date.now()) + ms;
      } else if (event.event === "clear") ends = Date.now();
      else if (event.event === "mark") setTimeout(() => {
        give({ event: "mark", mark: event.mark });
        // The second mark of a question is its beep.
        if (Number(event.mark.name) % 2) return;
        const answer = sounds.shift();
        if (answer === "hang up") return give({ event: "stop" }), close();
        if (Buffer.isBuffer(answer)) setTimeout(() => (speaking = answer), 500);
      }, Math.max(0, ends - Date.now()));
    });
  });
  return waited;
}
const saved = (phone) => one(`SELECT br.id::int, br.channel, br.note, br.voice_note_path AS sound, rs.code, a.details FROM booking_request br LEFT JOIN rental_service rs ON rs.id = br.rental_service_id
  LEFT JOIN audit_log a ON a.entity = 'booking_request' AND a.entity_id = br.id AND a.action = 'request.from_phone' WHERE br.caller_phone = $1 ORDER BY a.id DESC LIMIT 1`, [phone]);
const report = (id, phone, token = secret) => fetch(`${base}/api/phone/ended?token=${token}&CallSid=${id}&CallFrom=0${phone}`).then((r) => r.status);

const callsOf = (phone) => q("SELECT channel, status FROM booking_request WHERE caller_phone = $1", [phone]);
/** The end of a call that is already understood, as scripts/phone.mjs sends it. */
const endOf = (id, phone, answers, sound = Buffer.alloc(16_000, 1)) =>
  fetch(`${base}/api/phone/turn`, {
    method: "POST", headers: { "Content-Type": "application/json", authorization: `Bearer ${secret}` },
    body: JSON.stringify({ callId: id, from: `0${phone}`, ended: true, sound: sound.toString("base64"),
      call: { id, phone, farmer: null, ask: "check", tries: 0, fixes: 0, turns: 2, skipped: [], answers, heard: ["कल स्प्रेयर चाहिए"], confirmed: false, requestId: null } }),
  }).then((r) => r.status);

async function free() {
  check("a wrong secret is refused", (await report("x", NUMBERS.report, "wrong-wrong-wrong-wrong")) === 401 && (await fetch(`${base}/api/phone/turn`, { method: "POST", body: "{}" })).status === 401);
  await Promise.all([report("t-lost", NUMBERS.report), report("t-lost", NUMBERS.report)]);
  const lost = await callsOf(NUMBERS.report);
  check("a call that never reached us is a missed call, once", lost.length === 1 && lost[0].channel === "missed_call", lost);

  await report("t-first", NUMBERS.free);
  const { Sanwer: villageId } = Object.fromEntries((await q("SELECT id::int, name FROM village")).map((v) => [v.name, v.id]));
  const told = { serviceCode: "small_tools", toolKind: "battery_sprayer", villageId, day: day(1), quantity: { amount: 2, unit: "day" }, machines: 2, time: "morning", fullName: "मोहन पाटीदार" };
  const twice = [await endOf("t-free", NUMBERS.free, told), await endOf("t-free", NUMBERS.free, told), await report("t-free", NUMBERS.free)];
  const now = await callsOf(NUMBERS.free);
  check("ringing again answers the missed call, and nothing is saved twice", twice.every((status) => status === 200) && now.length === 1 && now[0].channel === "call", [twice, now]);
  const item = (await send("GET", `/api/requests?search=${NUMBERS.free}`)).data?.items?.[0];
  check("the office sees what was told, and that nobody said yes", item?.told?.villageName === "Sanwer" && item.told.confirmed === false && item.told.day === day(1) && item.told.machines === 2 && item.told.time === "morning" && item.hasVoiceNote && !("callId" in item.told), item);
  const byName = (await send("GET", `/api/requests?search=${encodeURIComponent("पाटीदार")}`)).data?.items ?? [];
  check("a new farmer is found by the name they gave", byName.some((each) => each.id === item?.id && each.told.fullName === "मोहन पाटीदार"), byName.length);
  await report("t-again", NUMBERS.free);
  const again = [await callsOf(NUMBERS.free), (await send("GET", `/api/requests?search=${NUMBERS.free}`)).data?.items?.[0]?.told?.machines];
  check("a second call without a word adds nothing, and hides nothing", again[0].length === 1 && again[1] === 2, again);
  const audio = await fetch(`${base}/api/requests/${item?.id}/voice-note`);
  check("only staff can listen to a call", audio.status === 401, audio.status);
}

async function spoken() {
  const calls = await Promise.all([
    ring("t-full", NUMBERS.full, ["मुझे कल सुबह दो हार्वेस्टर चाहिए, सांवेर में, आठ बीघा गेहूँ के लिए।", "मेरा नाम रमेश पटेल है।", "हाँ, सही है।"]),
    ring("t-fix", NUMBERS.fix, ["रोटावेटर चाहिए परसों शाम को, पाँच बीघा, सोयाबीन के लिए।", "नहीं, दस बीघा है।", "हाँ जी।"]),
    ring("t-hang", NUMBERS.hang, ["सीड ड्रिल चाहिए, देपालपुर में।", "hang up"]),
    ring("t-missed", NUMBERS.missed, ["hang up"]),
  ]);
  await new Promise((done) => setTimeout(done, 5000));
  const [full, fix, hang, missed] = await Promise.all([NUMBERS.full, NUMBERS.fix, NUMBERS.hang, NUMBERS.missed].map(saved));
  const villages = Object.fromEntries((await q("SELECT id::int, name FROM village")).map((v) => [v.name, v.id]));
  check("a new farmer: everything from three sentences", full?.channel === "call" && full.code === "combine_harvester" && full.details.confirmed && full.details.villageId === villages.Sanwer
    && full.details.quantity?.amount === 8 && full.details.quantity.unit === "bigha" && full.details.day === day(1) && full.details.crop === "wheat" && full.details.machines === 2 && full.details.time === "morning" && /रमेश|Ramesh/i.test(full.details.fullName ?? ""), full);
  check("a known farmer puts the size right", fix?.code === "tractor_rotavator" && fix.details.confirmed && fix.details.villageId === villages.Hatod && fix.details.quantity?.amount === 10 && fix.details.day === day(2), fix);
  check("the recordings are there", [full, fix, hang].every((r) => r?.sound), [full?.sound, fix?.sound, hang?.sound]);
  check("hanging up halfway keeps what was said", hang?.channel === "call" && hang.code === "seed_drill" && hang.details.villageId === villages.Depalpur && hang.details.confirmed === false, hang);
  check("hanging up at once is a missed call", missed?.channel === "missed_call" && !missed.sound, missed);
  console.log("Farmers waited for the next sentence (ms):", calls.flat().join(", "));
}

try {
  await free();
  if (withVoice) await spoken();
} finally {
  if (!process.env.KEEP_CALLS) {
    const sounds = await q("SELECT voice_note_path AS path FROM booking_request WHERE caller_phone = ANY($1) AND voice_note_path LIKE 'local:%'", [Object.values(NUMBERS)]);
    const { unlink } = await import("node:fs/promises");
    for (const { path } of sounds) await unlink(`.local-uploads/voice-notes/${path.slice(6)}`).catch(() => undefined);
    await clean();
  }
  if (line) line.kill();
  await db.end();
}
