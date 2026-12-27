// Checks the phone line: what it understands, what it asks next, how it hears, and what it saves.
//   npm run test:phone                    the conversation and the live sound. No app, no database, no cost.
//   npm run test:phone -- http://localhost:3000          also saving through the app, on a LOCAL database. No cost.
//   npm run test:phone -- http://localhost:3000 voice    also whole spoken calls. About Rs 3 at Sarvam.
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { EventEmitter } from "node:events";

registerHooks({ resolve: (name, context, next) => next(name.startsWith(".") && !context.parentURL?.includes("node_modules") && !/\.\w+$/.test(name) ? `${name}.ts` : name, context) });
const talk = await import("../shared/phone-talk.ts");
const { answerCall, ear } = await import("../server/phone/line.ts");
const { dayPartIn, machinesIn } = await import("../shared/spoken.ts");
const { indiaDay } = await import("../shared/dates.ts");
let failed = 0;
const check = (name, ok, detail) => {
  if (!ok) failed += 1;
  console.log(ok ? "PASS" : "FAIL", name, ok ? "" : JSON.stringify(detail));
};
const day = (days) => indiaDay(Date.now() + days * 86_400_000);

// ---------- The conversation ----------
const villages = [{ id: 1, name: "Sanwer", nameHi: "सांवेर" }, { id: 2, name: "Hatod", nameHi: "हातोद" }, { id: 3, name: "Bagh", nameHi: "बाग" }];
/** Plays a whole call. An answer is words, or keys such as { keys: "8" }, or "" for silence. */
const play = (answers, farmer = null, phone = "9876543210") => {
  let call = talk.startCall("t", phone, farmer);
  const asked = [call.ask];
  let say = [];
  for (const answer of answers) {
    const { said = "", keys } = typeof answer === "string" ? { said: answer } : answer;
    ({ call, say } = talk.settle(call, { said, keys }, talk.readWords(call, said, villages)));
    asked.push(call.ask);
  }
  return { call, say, asked: asked.join(" "), a: call.answers };
};
const all = play(["कल सुबह दो हार्वेस्टर चाहिए सांवेर में आठ बीघा गेहूं", "मेरा नाम रमेश पटेल है", "हाँ सही है"]);
check("everything in one sentence leaves only the name and a yes", all.asked === "work name check " && all.call.confirmed && all.a.fullName === "रमेश पटेल" && all.a.villageId === 1 && all.a.quantity.amount === 8 && all.a.day === day(1) && all.a.machines === 2 && all.a.time === "morning", all);
const farmer = { name: "Ramesh Patel", villageId: 2 };
const known = play(["रोटावेटर चाहिए परसों शाम को पाँच बीघा सोयाबीन", "जी"], farmer);
check("a known farmer is not asked for a name or a village", known.asked === "work check " && known.a.villageId === 2 && known.call.confirmed && known.a.machines === 1, known);
const steps = play(["ट्रैक्टर चाहिए", "सांवेर", "आठ", "कल", "सुबह", "सोयाबीन", "सीता बाई", "ठीक है"]);
check("short answers, one at a time", steps.asked === "work village quantity day time crop name check " && steps.a.quantity.unit === "bigha" && steps.a.fullName === "सीता बाई", steps);
const keys = play(["", { keys: "3" }, "हातोद", { keys: "12" }, { keys: "2" }, { keys: "4" }, { keys: "2" }, "मोहन", { keys: "1" }]);
check("a whole call with keys", keys.call.confirmed && keys.a.serviceCode === "combine_harvester" && keys.a.quantity.amount === 12 && keys.a.day === day(1) && keys.a.crop === "wheat" && keys.a.time === "any", keys);
const tool = play(["स्प्रेयर चाहिए कल", "दो दिन", "हाँ"], farmer);
check("a tool is asked for in days, and has no crop", tool.asked === "work quantity check " && tool.a.quantity.unit === "day" && tool.a.quantity.amount === 2, tool);

check("“not right” is a no, though “right” is in it", ["सही नहीं है", "नहीं", "जी नहीं", "गलत है", "ठीक नहीं है", "no"].every((said) => talk.yesOrNo(said) === "no"));
check("“nothing to change” is a yes", ["हाँ", "जी हाँ", "सही है", "ठीक है", "बिल्कुल सही", "कुछ नहीं बदलना", "कोई गलती नहीं", "हाँ जी", "yes"].every((said) => talk.yesOrNo(said) === "yes"), ["हाँ", "जी हाँ", "सही है", "ठीक है", "बिल्कुल सही", "कुछ नहीं बदलना", "कोई गलती नहीं", "हाँ जी", "yes"].map(talk.yesOrNo));
check("noise is neither", ["", "हम्म", "ट्रैक्टर"].every((said) => talk.yesOrNo(said) === undefined));
const start = "कल सुबह हार्वेस्टर चाहिए दस बीघा गेहूं";
const fixed = play([start, "नहीं हातोद नहीं सांवेर में है", "हाँ"], { ...farmer, villageId: 2 });
const fixed1 = play([start, "नहीं परसों", "हाँ"], farmer);
check("one wrong thing is put right by itself, and read back again", fixed1.asked === "work check check " && fixed1.a.day === day(2) && fixed1.a.quantity.amount === 10 && fixed1.call.confirmed, fixed1);
check("two villages in one answer are not guessed", fixed.a.villageId === 2 && fixed.asked.startsWith("work check change"), fixed);
const fixed2 = play([start, "नहीं", "बारह बीघा है", "हाँ"], farmer);
check("a plain no asks what to change", fixed2.asked === "work check change check " && fixed2.a.quantity.amount === 12, fixed2);
const switched = play([start, "स्प्रेयर चाहिए", "तीन दिन", "हाँ"], farmer);
check("another machine asks again for what no longer fits", switched.asked === "work check quantity check " && switched.a.toolKind === "battery_sprayer", switched);
const noYes = play([start, "हम्म", "हम्म"], farmer);
check("without a yes the office is told to check", noYes.call.ask === null && !noYes.call.confirmed && noYes.say[0].clip === "saved_part", noYes);

const far = play(["कल दोपहर में हार्वेस्टर चाहिए दस बीघा गेहूं", "रामपुरा", "हेलो, गाँव का नाम रामपुरा है।", "गोपाल", "हाँ"]);
check("a village that is not in the list is written down as it was said", far.a.villageSaid === "रामपुरा" && !far.a.villageId && far.say[0].clip === "saved_part", far);
const nobody = play(["", "", ""]);
check("silence ends the call soon", nobody.call.ask === null && !talk.saidSomething(nobody.call), nobody);
check("a call always ends", play(Array(40).fill("अबक")).call.ask === null && play(Array(40).fill("नहीं परसों नहीं")).call.ask === null);
const hidden = play([{ keys: "9876501234" }], null, null);
check("a hidden number is asked for", hidden.call.phone === "9876501234" && hidden.asked === "phone work", hidden);
check("numbers as the phone company writes them", ["09876543210", "+919876543210", "919876543210", "9876543210"].every((n) => talk.mobileOf(n) === "9876543210") && ["01123456789", "", undefined, "anonymous"].every((n) => talk.mobileOf(n) === null));
check("a name is not taken from noise", ["हेलो", "क्या बोलना है", "कल", "नौ आठ सात", "मेरा ट्रैक्टर खराब है भाई"].map(talk.nameIn).filter(Boolean).length <= 1 && talk.nameIn("हेलो") === undefined && talk.nameIn("कल") === undefined);
check("names", talk.nameIn("मेरा नाम मोहन लाल पाटीदार है") === "मोहन लाल पाटीदार" && talk.nameIn("जी सीता बाई।") === "सीता बाई" && talk.nameIn("मैं गोविंद परमार बोल रहा हूँ") === "गोविंद परमार", ["मेरा नाम मोहन लाल पाटीदार है", "जी सीता बाई।", "मैं गोविंद परमार बोल रहा हूँ"].map(talk.nameIn));
const text = talk.readBack(all.call, villages);
check("everything is read back", ["रमेश पटेल", "2 हार्वेस्टर", "सुबह", "सांवेर", "8 बीघा", "गेहूँ", "कल"].every((part) => text.includes(part)) && !/undefined|null/.test(text), text);
const recorded = JSON.parse(readFileSync("server/phone/voice/texts.json", "utf8"));
check("every sentence has its sound", Object.entries(talk.CLIPS).every(([name, words]) => recorded[name] === words && existsSync(`server/phone/voice/${name}.wav`)), Object.keys(talk.CLIPS).filter((name) => recorded[name] !== talk.CLIPS[name]));

// How many machines, and when it suits them.
const wrongOf = (read, list) => list.filter(([said, right]) => read(said) !== right).map(([said, right]) => [said, read(said), right]);
const times = wrongOf(dayPartIn, [
  ["कल सुबह 9 बजे चाहिए", "morning"], ["सुबह-सुबह", "morning"], ["दोपहर बाद", "afternoon"], ["शाम को", "evening"], ["शाम 6 बजे", "evening"], ["नौ बजे", "morning"], ["साढ़े दस बजे", "morning"],
  ["9:30 बजे", "morning"], ["दो बजे", "afternoon"], ["5 बजे", "evening"], ["6 बजे", undefined], ["कभी भी", "any"], ["किसी भी टाइम", "any"], ["सुबह से शाम तक", "any"],
  ["सुबह नहीं, शाम को", "evening"], ["शाम को नहीं सुबह", "morning"], ["सुबह नहीं", undefined], ["रात को", undefined], ["रात 10 बजे", undefined], ["कल पाँच बीघा", undefined], ["tomorrow morning", "morning"], ["at 4 pm", "evening"], ["", undefined],
]);
check("the part of the day", times.length === 0, times);
const counts = wrongOf((said) => machinesIn(said, "tractor_rotavator"), [
  ["मुझे दो ट्रैक्टर चाहिए। 5 बीघा जमीन के लिए कल सुबह 9 बजे।", 2], ["एक ट्रैक्टर और एक रोटावेटर चाहिए", 1], ["ट्रैक्टर तीन चाहिए", 3], ["2 बड़े ट्रैक्टर", 2], ["चार मशीन भेजो", 4], ["दो नहीं तीन ट्रैक्टर", 3],
  ["ट्रैक्टर पाँच बीघा", undefined], ["पाँच बीघा ट्रैक्टर", undefined], ["ट्रैक्टर 9 बजे", undefined], ["9 बजे ट्रैक्टर", undefined], ["100 ट्रैक्टर", undefined], ["ट्रैक्टर चाहिए", undefined], ["आधा ट्रैक्टर", undefined], ["दो ट्रैक्टर नहीं", undefined],
]);
check("how many machines, and no other number", counts.length === 0, counts);
check("each kind of machine is counted by its own name", machinesIn("एक ट्रैक्टर और दो हार्वेस्टर", "combine_harvester") === 2 && machinesIn("दो पानी के पंप", "water_pump") === 2 && machinesIn("तीन सीड ड्रिल", "seed_drill") === 3 && machinesIn("दो ट्रैक्टर बोवनी के लिए", "seed_drill") === 2);
const more = play([start, "नहीं, तीन हार्वेस्टर चाहिए", "नहीं, शाम को", "हाँ"], farmer);
check("the number and the time can be put right", more.asked === "work check check check " && more.a.machines === 3 && more.a.time === "evening" && more.a.quantity.amount === 10 && more.call.confirmed, more);
const same = play([start, "हाँ एक हार्वेस्टर सही है"], farmer);
check("“yes, one harvester” is a yes", same.asked === "work check " && same.call.confirmed && same.a.machines === 1, same);
const early1 = play(["हेलो, मेरा नाम मोहन कुमार पाटीदार है। मुझे 10 बीघा के लिए एक ट्रैक्टर और एक रोटावेटर चाहिए, कल सुबह।", "मेरा गाँव रामगढ़ है", "गाँव का नाम रामगढ़ है", "गेहूँ की", "हाँ"]);
check("a name in the first sentence is not asked for again", early1.asked === "work village village crop check " && early1.a.fullName === "मोहन कुमार पाटीदार" && early1.a.villageSaid === "रामगढ़", early1);
check("a name inside a long answer", talk.namedIn("मेरा पूरा नाम, मेरा पूरा नाम मोहन लाल पाटीदार है। अरे हमने पहले बताया था।") === "मोहन लाल पाटीदार" && talk.namedIn("मेरा नाम रमेश है और मुझे ट्रैक्टर चाहिए") === "रमेश" && talk.namedIn("गाँव का नाम सांवेर है") === undefined && talk.namedIn("मुझे ट्रैक्टर चाहिए") === undefined);
check("a village without the words around it", talk.placeIn("मेरा गाँव रामगढ़ पड़ता है") === "रामगढ़" && talk.placeIn("रामपुरा") === "रामपुरा" && talk.placeIn("जी रामपुरा में") === "रामपुरा", ["मेरा गाँव रामगढ़ पड़ता है", "जी रामपुरा में"].map(talk.placeIn));
const place = (name, nameHi) => ({ id: 12, name, nameHi });
check("a village number is not a village name", !talk.soundsLike("12-20", place("Sanwer", "सांवेर")) && !talk.soundsLike("बारबंकी।", place("Sanwer", "सांवेर")) && !talk.soundsLike("मेरा गाँव रामगढ़ है", place("Bagli", "बागली"))
  && talk.soundsLike("मेरा गाँव पिगडम्बर है", place("Pigdambar", "पिगडंबर")) && talk.soundsLike("गौतम पुरा में", place("Gautampura", "गौतमपुरा")) && talk.soundsLike("सानवेर", place("Sanwer", "सांवेर")) && talk.soundsLike("हाट पिपलिया", place("Hatpipliya", "हाटपिपल्या")) && talk.soundsLike("टोंक खुर्द", place("Tonk Khurd", "टोंक खुर्द")));
check("a name or a size that is said twice counts once", talk.nameIn("मोहन पाटीदार, मोहन पाटीदार।") === "मोहन पाटीदार" && play(["तीन बीघा जमीन है, तीन बीघा के लिए ट्रैक्टर"]).a.quantity?.amount === 3 && !play(["तीन बीघा और पाँच बीघा के लिए ट्रैक्टर"]).a.quantity);

// ---------- The live sound ----------
const RATE = 8000;
/** Something like a voice: a buzz that goes up and down about four times a second, with gaps. */
const voice = (ms, loud = 5000) => Buffer.from(Int16Array.from({ length: (RATE * ms) / 1000 }, (_, i) => loud * Math.max(0, Math.sin((2 * Math.PI * 4 * i) / RATE)) * Math.sin((2 * Math.PI * 180 * i) / RATE)).buffer);
let seed = 7;
const noise = (ms, loud) => Buffer.from(Int16Array.from({ length: (RATE * ms) / 1000 }, () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * loud).buffer);
const frames = (sound) => Array.from({ length: Math.floor(sound.length / 320) }, (_, i) => sound.subarray(i * 320, (i + 1) * 320));
const mix = (a, b) => Buffer.from(Int16Array.from({ length: a.length / 2 }, (_, i) => a.readInt16LE(i * 2) + (i * 2 < b.length ? b.readInt16LE(i * 2) : 0)).buffer);
const hears = (sound) => { const one = ear(); return frames(sound).map((frame) => one.hear(frame).speaking); };
check("a quiet voice is heard", hears(Buffer.concat([noise(1000, 60), voice(800, 1500)])).some(Boolean));
check("a steady engine is not a voice", !hears(noise(6000, 3000)).slice(20).some(Boolean));
check("a voice over an engine is heard", hears(mix(noise(4000, 1500), Buffer.concat([Buffer.alloc(32_000), voice(1500, 9000)]))).slice(100).some(Boolean));
check("a knock is not a voice", !hears(Buffer.concat([noise(1000, 60), voice(60, 20_000), noise(1000, 60)])).some(Boolean));

/** Plays Exotel. `live` is what the farmer does: called every 20 ms with the time, it gives a sound, a key or "hang up". */
function exotel(live, given = "right") {
  const line = new EventEmitter();
  const seen = { played: 0, clears: 0, marks: 0, closed: false, most: 0 };
  let ends = Date.now();
  const give = (event) => line.emit("message", JSON.stringify({ stream_sid: "s", ...event }));
  line.send = (message) => {
    const event = JSON.parse(message);
    if (event.event === "media") {
      const bytes = Buffer.from(event.media.payload, "base64");
      if (bytes.length % 320) seen.bad = bytes.length;
      seen.played += bytes.length;
      ends = Math.max(ends, Date.now()) + bytes.length / 16;
      seen.most = Math.max(seen.most, ends - Date.now());
    } else if (event.event === "mark") setTimeout(() => ((seen.marks += 1), give({ event: "mark", mark: event.mark })), Math.max(0, ends - Date.now()));
    else if (event.event === "clear") ((seen.clears += 1), (ends = Date.now()));
  };
  const stop = () => (clearInterval(timer), (seen.closed = true));
  line.close = () => (stop(), line.emit("close"));
  const began = Date.now();
  let sent = 0;
  const timer = setInterval(() => {
    for (; sent < Date.now() - began && !seen.closed; sent += 20) {
      const now = live(sent, seen);
      if (now === "hang up") return stop(), give({ event: "stop" }), line.emit("close");
      if (now?.key) give({ event: "dtmf", dtmf: { digit: now.key } });
      give({ event: "media", media: { payload: (Buffer.isBuffer(now) ? now : noise(20, 60)).toString("base64") } });
    }
  }, 20);
  setTimeout(() => give({ event: "start", start: { stream_sid: "s", call_sid: "c1", from: "09876543210", custom_parameters: { token: given } } }));
  return { line, seen };
}
/** An answerer that asks `count` questions of one second and keeps what it gets. */
const quiz = (count, wait = {}, slow = 0) => {
  const got = [], ended = [];
  return {
    got, ended,
    turn: async (input) => {
      if (input.call) got.push(input);
      await new Promise((done) => setTimeout(done, input.call ? slow : 0));
      const n = (input.call?.n ?? 0) + 1;
      return { call: { n, ask: "q" }, sound: noise(1000, 3000), wait: n > count ? null : { manyKeys: false, pauseMs: 700, mostMs: 6000, ...wait } };
    },
    end: async (input) => void ended.push(input),
  };
};
const at = (from, sound) => { const list = frames(sound); return (ms) => list[(ms - from) / 20]; };
const run = async (who, live, given) => { const { line, seen } = exotel(live, given); await answerCall(line, who, (token) => token === "right"); return { ...who, seen }; };
const typed = [[1900, "1"], [2200, "2"], [2500, "#"]];
const [spoke, early, pressed, many, hung, mute, long, wrong, none] = await Promise.all([
  run(quiz(1), at(2000, voice(1200))),
  run(quiz(1), at(600, voice(1200))),
  run(quiz(1), (ms) => (ms === 400 ? { key: "3" } : undefined)),
  run(quiz(1, { manyKeys: true }), (ms) => { const one = typed.find(([when]) => when === ms); return one && { key: one[1] }; }),
  run(quiz(3), (ms) => (ms === 2600 ? "hang up" : at(2000, voice(3000))(ms))),
  run(quiz(1), () => undefined),
  run({ ...quiz(0), turn: async () => ({ call: { ask: null }, sound: noise(6000, 3000), wait: null }) }, () => undefined),
  run(quiz(1), () => undefined, "wrong"),
  run(quiz(1), () => undefined, null),
]);
check("without the right token a call is closed: nothing is played, asked or saved", [wrong, none].every((r) => r.seen.closed && r.seen.played === 0 && r.got.length === 0 && r.ended.length === 0), [wrong.seen, none.seen]);
check("an answer is heard, and ends with a pause", spoke.got.length === 1 && spoke.got[0].sound.length / 16 > 1200 && spoke.got[0].sound.length / 16 < 2600 && spoke.seen.closed, spoke.got.map((g) => g.sound?.length));
check("the recording is kept", spoke.ended.length === 1 && spoke.ended[0].sound.length > spoke.got[0].sound.length - 1);
check("an answer that starts before the beep is not cut off", early.got[0]?.sound?.length / 16 > 1200, early.got.map((g) => g.sound?.length));
check("a key stops the question at once", pressed.got[0]?.keys === "3" && pressed.seen.clears === 1, [pressed.got, pressed.seen]);
check("a number ends with #", many.got[0]?.keys === "12", many.got);
check("hanging up in the middle still saves", hung.ended.length === 1 && hung.ended[0].call !== null, hung.ended.length);
check("silence is passed on as silence", mute.got.length === 1 && !mute.got[0].sound && !mute.got[0].keys);
check("sound is never sent more than about 2 seconds ahead, in whole pieces", long.seen.most < 2400 && !long.seen.bad && long.seen.played >= 96_000, long.seen);

// ---------- Whole calls through the app ----------
if (process.argv[2]) await import("./test-phone-calls.mjs");
if (failed + (globalThis.phoneFailed ?? 0) > 0) process.exitCode = 1;
console.log(process.exitCode ? "Some checks failed" : "All checks passed");
