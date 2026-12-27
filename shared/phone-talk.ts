// What the phone line asks a farmer, and what it does with each answer. No sound, no database and no network in here,
// so a whole call can be played out in a test. server/phone/turn.ts does the listening, the speaking and the saving.

import { indiaDay } from "./dates";
import { dayPartIn, leftOpen, machinesIn, plain, understand, type DayPart, type Open, type Spoken } from "./spoken";

export type Ask = "phone" | "work" | "service" | "village" | "quantity" | "day" | "time" | "crop" | "name" | "check" | "change";
export type Answers = Pick<Spoken, "serviceCode" | "toolKind" | "crop" | "villageId" | "quantity"> & {
  fullName?: string;
  /** What they called their village when it is not in our list. */
  villageSaid?: string;
  /** The day itself and not "tomorrow", so it stays right when staff read it later. */
  day?: string;
  /** How many machines. Not asked: without a number it is read back as one, and the farmer can put it right. */
  machines?: number;
  /** When it suits them. The office decides the hour. */
  time?: DayPart;
};
export type Call = {
  id: string;
  phone: string | null;
  farmer: { name: string; villageId: number } | null;
  /** The question being answered now. `null` when the call is over. */
  ask: Ask | null;
  /** How often this question went wrong. */
  tries: number;
  /** How often something was put right after it was read back. */
  fixes: number;
  turns: number;
  /** Asked twice and still not clear: a person asks. */
  skipped: Ask[];
  answers: Answers;
  heard: string[];
  /** The farmer heard everything read back and said yes. */
  confirmed: boolean;
  requestId: number | null;
};
type Village = { id: number; name: string; nameHi: string | null };
/** One thing to say: a sentence that is always the same, or everything we wrote down in this call. */
export type Say = { clip: Clip } | "readBack";

/** Sentences that never change. Their sound is kept in server/phone/voice: after a change here, run npm run phone:voice. */
export const CLIPS = {
  welcome: "नमस्ते! धरती एग्री रेंटल्स में आपका स्वागत है। यह कॉल रिकॉर्ड होती है।",
  work: "बीप के बाद एक साथ बताइए। कौन सी मशीन चाहिए, किस गाँव में, कितने बीघा के लिए, और किस दिन?",
  work_known: "बीप के बाद एक साथ बताइए। कौन सी मशीन चाहिए, कितने बीघा के लिए, और किस दिन?",
  service: "कौन सी मशीन चाहिए? जैसे रोटावेटर, सीड ड्रिल, हार्वेस्टर या स्प्रेयर।",
  village: "खेत किस गाँव में है?",
  quantity: "कितने बीघा का काम है?",
  quantity_tool: "कितने दिन के लिए चाहिए?",
  day: "किस दिन चाहिए?",
  time: "किस समय ठीक रहेगा? सुबह, दोपहर, या शाम?",
  crop: "कौन सी फसल है?",
  name: "आपका पूरा नाम क्या है?",
  phone: "आपका नंबर हमें नहीं दिखा। अपना दस अंकों का मोबाइल नंबर दबाइए, या बोलिए।",
  check: "सही है तो हाँ बोलिए। कुछ बदलना है तो सही बात बोलिए।",
  change: "क्या बदलना है? सही बात बोलिए। जैसे, दस बीघा है।",
  // Asked again, now with the keys to press: they work next to an engine, and when nobody can listen.
  service_again: "बटन दबाइए। रोटावेटर के लिए एक, सीड ड्रिल के लिए दो, हार्वेस्टर के लिए तीन, स्ट्रॉ रीपर के लिए चार, स्प्रेयर के लिए पाँच, पानी के पंप के लिए छह।",
  village_again: "सिर्फ़ गाँव का नाम बोलिए।",
  quantity_again: "बीघा का नंबर दबाइए, फिर हैश दबाइए। या फिर से बोलिए।",
  quantity_tool_again: "दिनों का नंबर दबाइए, फिर हैश दबाइए। या फिर से बोलिए।",
  day_again: "आज के लिए एक, कल के लिए दो, परसों के लिए तीन दबाइए। या तारीख बोलिए।",
  time_again: "सुबह के लिए एक, दोपहर के लिए दो, शाम के लिए तीन दबाइए। कभी भी ठीक है, तो चार दबाइए।",
  crop_again: "सोयाबीन के लिए एक, गेहूँ के लिए दो, दूसरी फसल के लिए तीन दबाइए।",
  check_again: "सही है तो एक दबाइए। कुछ बदलना है तो दो दबाइए।",
  sorry: "माफ़ कीजिए, समझ नहीं आया।",
  not_heard: "आवाज़ नहीं आई। बीप के बाद थोड़ा ज़ोर से बोलिए।",
  saved: "धन्यवाद। आपकी माँग दर्ज हो गई है। समय तय करके हमारा ऑफ़िस आपको फ़ोन करेगा। नमस्ते।",
  saved_part: "धन्यवाद। आपकी बात लिख ली है। बाकी बात पूछने के लिए हमारा ऑफ़िस आपको फ़ोन करेगा। नमस्ते।",
  busy: "अभी बहुत कॉल आ रहे हैं। आपका नंबर लिख लिया है। हमारा ऑफ़िस आपको फ़ोन करेगा। नमस्ते।",
  trouble: "माफ़ कीजिए, अभी फ़ोन लाइन में दिक्कत है। थोड़ी देर बाद फिर फ़ोन कीजिए। नमस्ते।",
} as const;
export type Clip = keyof typeof CLIPS;

/** ASSUMPTION: after this many answers a person is quicker than one more question. */
const MOST_TURNS = 18;
const MOST_FIXES = 4;

const SERVICE_KEYS: Record<string, Pick<Answers, "serviceCode" | "toolKind">> = {
  1: { serviceCode: "tractor_rotavator" }, 2: { serviceCode: "seed_drill" }, 3: { serviceCode: "combine_harvester" }, 4: { serviceCode: "straw_reaper" },
  5: { serviceCode: "small_tools", toolKind: "battery_sprayer" }, 6: { serviceCode: "small_tools", toolKind: "water_pump" },
};
const CROP_KEYS: Record<string, Answers["crop"]> = { 1: "soybean", 2: "wheat", 3: "other" };

const TIME_KEYS: Record<string, DayPart> = { 1: "morning", 2: "afternoon", 3: "evening", 4: "any" };

const WORK_HI: Record<string, string> = {
  tractor_rotavator: "रोटावेटर", seed_drill: "सीड ड्रिल", combine_harvester: "हार्वेस्टर", straw_reaper: "स्ट्रॉ रीपर", battery_sprayer: "स्प्रेयर", water_pump: "पानी का पंप",
};
const CROP_HI = { soybean: "सोयाबीन", wheat: "गेहूँ", other: "दूसरी फसल" };
const TIME_HI = { morning: "सुबह", afternoon: "दोपहर", evening: "शाम", any: "कभी भी" };
const UNIT_HI = { hour: "घंटे", acre: "एकड़", day: "दिन", bigha: "बीघा" };

/** The ten digits of an Indian mobile number, however the phone company writes it. */
export const mobileOf = (number: string | undefined) => number?.replace(/\D/g, "").match(/^(?:0|91|0091)?([6-9]\d{9})$/)?.[1] ?? null;

export const startCall = (id: string, phone: string | null, farmer: Call["farmer"]): Call => ({
  id, phone, farmer, ask: phone ? "work" : "phone", tries: 0, fixes: 0, turns: 0, skipped: [], answers: farmer ? { villageId: farmer.villageId } : {}, heard: [], confirmed: false, requestId: null,
});

const isTool = (answers: Answers) => answers.serviceCode === "small_tools";
/** Tools are lent for days, and a field is never measured in days. */
const sizeFits = (answers: Answers) => answers.quantity !== undefined && (answers.quantity.unit === "day") === isTool(answers);

function missing(call: Call): Ask[] {
  const { answers, farmer, skipped } = call;
  const open: [Ask, boolean][] = [
    ["service", !answers.serviceCode], ["village", !answers.villageId], ["quantity", !sizeFits(answers)], ["day", !answers.day],
    // A tool is fetched from the office, at any time.
    ["time", !answers.time && !isTool(answers)], ["crop", !answers.crop && !isTool(answers)], ["name", !answers.fullName && !farmer],
  ];
  return open.filter(([ask, isOpen]) => isOpen && !skipped.includes(ask)).map(([ask]) => ask);
}

// ---------- Reading an answer ----------

/** Yes, no, or not clear. "सही नहीं है" has a yes in it and is a no, so the no is looked for first. */
export function yesOrNo(said: string): "yes" | "no" | undefined {
  const text = ` ${plain(said)} `;
  const nothingWrong = / (कोई|कुछ) (भी )?नही| (कोई|कुछ) (भी )?(गलती|गलत|दिक्कत|बदलाव|बदलना|बदलनी)( भी)? नही| बदलना नही|no change|nothing wrong/.test(text);
  if (!nothingWrong && / (नही|नहीं|ना|मत|गलत|बदल\S*|no|not|nahi|nahin|wrong|change|galat) /.test(text)) return "no";
  if (nothingWrong || / (हां|हा|हाँ|जी|सही|ठीक|बिल्कुल|बराबर|ओके|यस|yes|yeah|haan|han|ok|okay|correct|right|sahi|theek) /.test(text)) return "yes";
  return undefined;
}

/** Words that turn up when noise or half a sentence is written down. None of them is in a name. */
const NOT_A_NAME = /^(हेलो|हैलो|हलो|नमस्ते|सुनो|सुनिए|बोलो|बोलिए|आवाज|अच्छा|ठीक|हां|नही|नहीं|क्या|कौन|कहां|कहा|मशीन|ट्रैक्टर|रोटावेटर|हार्वेस्टर|बीघा|एकड|एकड़|गांव|कल|आज|परसों|चाहिए|और|तो|भी|में|को|से|मुझे|हमें|सुबह|दोपहर|शाम|गेहूं|सोयाबीन|था|थी|गया|गई|रुको|hello|ok|okay|yes|no|what|tractor|machine|the|and|thank|you)$/;
export function nameIn(said: string): string | undefined {
  const words = said.normalize("NFC").replace(/[।,.!?"']+/g, " ").replace(/\s+/g, " ").trim()
    .replace(/^(जी|हाँ|हां|नहीं)\s+/, "")
    .replace(/^.*?(नाम|name is|this is|मैं)\s+(है\s+|तो\s+)?/i, "")
    .replace(/\s+(है|हैं|हूँ|हूं|बोल रहा.*|बोल रही.*|बात कर.*|लिखिए|लिखो|जी|speaking)$/i, "").replace(/\s+(है|जी)$/, "").trim();
  const parts = words.split(" ");
  // Said twice to be clear.
  const half = parts.slice(0, parts.length / 2).join(" ");
  if (parts.length % 2 === 0 && words === `${half} ${half}`) return nameIn(half);
  if (!words || words.length < 2 || words.length > 60 || parts.length > 4 || /\d/.test(plain(words)) || parts.some((part) => NOT_A_NAME.test(plain(part)))) return undefined;
  return words;
}

/** A name that was said as one: "मेरा नाम … है". It can be anywhere in a long answer. */
export function namedIn(said: string): string | undefined {
  const names = said.normalize("NFC").split(/[।,.!?\n]+/).flatMap((part) => {
    const name = /(?:^|\s)(?:मेरा|हमारा|my)\s+(?:पूरा\s+|full\s+)?(?:नाम|name)\s+(?:है\s+|तो\s+|is\s+)?(.+)$/i.exec(part)?.[1]?.replace(/\s+(है|हैं|हूँ|हूं|और|मुझे|गाँव|गांव|and|i)(\s.*)?$/i, "");
    return name ? [nameIn(name)] : [];
  }).filter((name) => name !== undefined);
  return names[0];
}
/** Only the village out of "हेलो, गाँव का नाम बाराबंकी है". */
export function placeIn(said: string): string {
  const words = said.normalize("NFC").replace(/[।,.!?"']+/g, " ").replace(/\s+/g, " ").trim()
    .replace(/^.*(?:गाँव|गांव|village)\s+(?:(?:का|के)\s+)?(?:(?:नाम|name)\s+)?(?:(?:है|तो|is)\s+)?/i, "").replace(/^(?:(?:हेलो|हैलो|जी|हाँ|हां|नहीं)\s+)+/, "")
    .replace(/(?:\s+(?:है|हैं|में|मे|से|पड़ता|पड़ता|का|के|जी|गाँव|गांव))+$/, "").trim();
  return (words && words.split(" ").length <= 4 ? words : said).slice(0, 80);
}

/**
 * Whether a village that an AI picked was really said. Without this, "12-20" became village number 12.
 * Up to two letters in five may differ, because names are often written down a little wrong.
 */
export function soundsLike(said: string, village: Village): boolean {
  const words = plain(said).split(" ");
  return [village.name, village.nameHi].some((each) => {
    if (!each) return false;
    const name = plain(each);
    const size = name.split(" ").length;
    const most = Math.max(1, Math.floor(name.length * 0.4));
    return words.some((_, i) => [size, size + 1].some((length) => lettersApart(words.slice(i, i + length).join(""), name.replaceAll(" ", "")) <= most));
  });
}
function lettersApart(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}

const FILLER = /^(है|हैं|होगा|होगी|करीब|लगभग|का|की|के|खेत|जमीन|जी|हां|बस|कुल|पूरा|काम|लिए|about|is|its|it)$/;
/** "आठ" is an answer when the question was how many bigha. */
const bareNumber = (said: string, unit: string) => understand(`${plain(said).split(" ").filter((word) => !FILLER.test(word)).join(" ")} ${unit}`, []).quantity;

export type Found = Partial<Answers>;
const dayAfter = (days: number, now: number) => indiaDay(now + days * 86_400_000);
/** Keeps what fits a call from everything the rules or the AI found. */
export function toAnswers(found: Spoken & Pick<Answers, "fullName" | "machines" | "time">, now: number): Found {
  const { serviceCode, toolKind, crop, villageId, quantity, inDays, fullName, machines, time } = found;
  return Object.fromEntries(
    Object.entries({ serviceCode, toolKind, crop, villageId, quantity, fullName, machines, time, day: inDays === undefined ? undefined : dayAfter(inDays, now) }).filter(([, value]) => value !== undefined),
  );
}

/** What our own free rules read in an answer to this question. */
export function readWords(call: Call, said: string, villages: Village[], now = Date.now()): Found {
  if (!said) return {};
  // A name can sound like a village or a day, so nothing else is read from it.
  if (call.ask === "name") return toAnswers({ fullName: namedIn(said) ?? nameIn(said) }, now);
  if (call.ask === "phone") return {};
  const found = understand(said, villages, [], now);
  const kind = found.serviceCode ? (found.toolKind ?? found.serviceCode) : (call.answers.toolKind ?? call.answers.serviceCode);
  const all: Found = toAnswers({ ...found, machines: machinesIn(said, kind), time: dayPartIn(said), fullName: call.farmer ? undefined : namedIn(said) }, now);
  if (call.ask === "quantity") all.quantity ??= bareNumber(said, isTool({ ...call.answers, ...all }) ? "दिन" : "बीघा");
  if ((call.ask === "check" || call.ask === "change") && /(^| )नाम( |$)|\bname\b/.test(plain(said))) all.fullName = namedIn(said) ?? nameIn(said);
  if (all.quantity === undefined) delete all.quantity;
  if (all.fullName === undefined) delete all.fullName;
  return all;
}

function readKeys(call: Call, keys: string, now: number): Found {
  const day = { 1: 0, 2: 1, 3: 2 }[keys];
  const number = Number(keys);
  switch (call.ask) {
    case "work":
    case "service": return SERVICE_KEYS[keys] ?? {};
    case "day": return day === undefined ? {} : { day: dayAfter(day, now) };
    case "time": return TIME_KEYS[keys] ? { time: TIME_KEYS[keys] } : {};
    case "crop": return CROP_KEYS[keys] ? { crop: CROP_KEYS[keys] } : {};
    case "quantity": return number > 0 && number <= 500 ? { quantity: { amount: number, unit: isTool(call.answers) ? "day" : "bigha" } } : {};
    default: return {};
  }
}

/** What an AI should look for after the rules. Empty when they were enough, or when nothing was said about the rest. */
export function stillOpen(call: Call, said: string, found: Found): Open[] {
  if (!said) return [];
  const rules: Spoken = { ...found, ...(found.day ? { inDays: 0 } : {}) };
  switch (call.ask) {
    case "work": return leftOpen(said, rules, { staff: true, isKnown: true }).filter((open) => !(open === "village" && call.farmer));
    case "check": if (yesOrNo(said) === "yes" || plain(said).split(" ").length < 3) return [];
    // falls through
    case "change": return Object.keys(found).length > 0 ? [] : ["service", "machines", "crop", "day", "time", "quantity", "village"];
    case "service": case "crop": case "day": case "time": return found[call.ask === "service" ? "serviceCode" : call.ask] ? [] : [call.ask];
    case "quantity": return found.quantity ? [] : ["quantity"];
    case "village": return found.villageId ? [] : ["village"];
    case "name": return found.fullName ? [] : ["name"];
    default: return [];
  }
}

// ---------- The next step ----------

/** One answer: the words that were heard, or the keys that were pressed. Neither means silence. */
export type Answer = { said?: string; keys?: string };

/** Takes an answer into the call and says what to do next. `found` is what was read in the words. */
export function settle(before: Call, answer: Answer, found: Found, now = Date.now()): { call: Call; say: Say[] } {
  const call: Call = structuredClone(before);
  const { ask } = call;
  const said = answer.said?.trim() ?? "";
  call.turns += 1;
  if (said) call.heard.push(said.slice(0, 300));
  else if (answer.keys && ask !== "phone") call.heard.push(`[${answer.keys}]`);
  const silent = !said && !answer.keys;

  // "One tractor" is nothing new when no number was said before.
  const state = () => JSON.stringify({ ...call.answers, machines: call.answers.machines ?? 1 });
  const last = state();
  Object.assign(call.answers, answer.keys ? readKeys(call, answer.keys, now) : found);
  // Another machine leaves the old tool behind.
  if (call.answers.serviceCode !== "small_tools") delete call.answers.toolKind;
  if (call.answers.villageId && found.villageId) delete call.answers.villageSaid;
  const learned = state() !== last;

  const sorry: Say = { clip: silent ? "not_heard" : "sorry" };
  if (ask === "phone") {
    call.phone = mobileOf(answer.keys) ?? understand(said, []).phone ?? null;
    if (call.phone) {
      call.ask = "work";
      call.tries = 0;
      return { call, say: question(call) };
    }
  } else if (ask === "check" || ask === "change") {
    if (learned) {
      call.fixes += 1;
      return call.fixes > MOST_FIXES ? over(call) : next(call, []);
    }
    const choice = answer.keys ? ({ 1: "yes", 2: "no" } as Record<string, string>)[answer.keys] : yesOrNo(said);
    if (ask === "check" && choice === "yes") {
      call.confirmed = true;
      if (call.answers.serviceCode) call.answers.machines ??= 1;
      return over(call);
    }
    if (ask === "check" && choice === "no") {
      call.ask = "change";
      call.tries = 0;
      return { call, say: [{ clip: "change" }] };
    }
  } else if (ask === "work") {
    // The open question is asked once. What it left out is asked for piece by piece.
    return next(call, learned ? [] : [sorry]);
  } else if (ask && !missing(call).includes(ask)) return next(call, []);

  // Not understood. Once more, and then a person asks.
  call.tries += 1;
  if (call.turns >= MOST_TURNS) return over(call);
  if (call.tries < 2) return { call, say: [sorry, ...question(call)] };
  if (ask === "phone" || ask === "check" || ask === "change") return over(call);
  if (ask === "village" && said) call.answers.villageSaid = placeIn(said);
  if (ask) call.skipped.push(ask);
  // Two questions in a row without a sound: nobody is there.
  if (silent && call.heard.length === 0) return over(call);
  return next(call, []);
}

function next(call: Call, before: Say[]): { call: Call; say: Say[] } {
  if (call.turns >= MOST_TURNS) return over(call);
  call.tries = 0;
  call.ask = missing(call)[0] ?? "check";
  return { call, say: [...before, ...question(call)] };
}

function over(call: Call): { call: Call; say: Say[] } {
  call.ask = null;
  return { call, say: [{ clip: call.confirmed && call.skipped.length === 0 ? "saved" : "saved_part" }] };
}

/** The words for the question that is open now. The second time it says which keys to press. */
export function question(call: Call): Say[] {
  const { ask } = call;
  if (ask === null) return [];
  if (ask === "work") return [{ clip: call.farmer ? "work_known" : "work" }];
  const name = ask === "quantity" && isTool(call.answers) ? "quantity_tool" : ask;
  const clip: Clip = call.tries > 0 && `${name}_again` in CLIPS ? (`${name}_again` as Clip) : name;
  return ask === "check" && call.tries === 0 ? ["readBack", { clip }] : [{ clip }];
}

/** Everything that was understood, to read back to the farmer. */
export function readBack(call: Call, villages: Village[], now = Date.now()): string {
  const { answers, farmer } = call;
  const village = villages.find(({ id }) => id === answers.villageId);
  const days = answers.day ? Math.round((Date.parse(answers.day) - Date.parse(indiaDay(now))) / 86_400_000) : 0;
  const date = answers.day && new Intl.DateTimeFormat("hi-IN-u-nu-latn", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(answers.day));
  const parts = [
    answers.fullName ? `नाम, ${answers.fullName}` : farmer && `नाम, ${farmer.name}`,
    answers.serviceCode && `मशीन, ${answers.machines ?? 1} ${WORK_HI[answers.toolKind ?? answers.serviceCode] ?? ""}`,
    village ? `गाँव, ${village.nameHi ?? village.name}` : answers.villageSaid && `गाँव, ${answers.villageSaid}`,
    sizeFits(answers) && `${answers.quantity!.amount} ${UNIT_HI[answers.quantity!.unit]}`,
    answers.crop && !isTool(answers) && `फसल, ${CROP_HI[answers.crop]}`,
    date && `दिन, ${["आज", "कल", "परसों"][days] ? `${["आज", "कल", "परसों"][days]}, ` : ""}${date}`,
    answers.time && `समय, ${TIME_HI[answers.time]}`,
  ].filter(Boolean);
  return `मैंने यह लिखा है। ${parts.join("। ")}।`;
}

/** Whether the farmer told us anything. If not, the call is one to ring back. */
export const saidSomething = (call: Call) => call.heard.length > 0;
/** How the line waits for this answer. The open question gets a longer pause, because people think in between. */
export const waitFor = (ask: Ask) => ({
  /** Several keys and then #, or one key. */
  manyKeys: ask === "quantity" || ask === "phone",
  pauseMs: ask === "work" || ask === "change" || ask === "phone" ? 1700 : 1100,
  mostMs: ask === "work" ? 25_000 : 15_000,
});
