// Turns spoken words into form fields. It only fills in what it is sure of: anything unclear stays empty for staff.
// Works on Hindi and English text, because phones write Hindi speech in either script.

import { indiaDay } from "./dates";
import { formatAcres, toAcres } from "./format";

type Place = { id: number; name: string; nameHi: string | null };
export type Spoken = {
  phone?: string;
  serviceCode?: "tractor_rotavator" | "seed_drill" | "combine_harvester" | "straw_reaper" | "small_tools";
  toolKind?: "battery_sprayer" | "water_pump";
  crop?: "soybean" | "wheat" | "other";
  villageId?: number;
  fieldId?: number;
  /** Days from the day it was said: 0 today, 1 tomorrow. */
  inDays?: number;
  quantity?: { amount: number; unit: "hour" | "acre" | "day" | "bigha" };
};

/** The size in the unit a service is billed in, or nothing when it cannot be worked out. */
export function amountIn(quantity: Spoken["quantity"], unit: "hour" | "acre" | "day", acresPerBigha?: string | null): string | undefined {
  if (!quantity) return undefined;
  if (quantity.unit === unit) return String(quantity.amount);
  return quantity.unit === "bigha" && unit === "acre" && acresPerBigha ? formatAcres(toAcres(quantity.amount.toFixed(2), "bigha", acresPerBigha)) : undefined;
}

const NUMBERS: Record<string, number> = {
  एक: 1, दो: 2, तीन: 3, चार: 4, पांच: 5, छह: 6, छः: 6, छे: 6, सात: 7, आठ: 8, नौ: 9, दस: 10, ग्यारह: 11, बारह: 12, पंद्रह: 15, बीस: 20, पच्चीस: 25, तीस: 30,
  आधा: 0.5, डेढ: 1.5, ढाई: 2.5,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, half: 0.5,
};
/** Digits as people say them in a phone number. */
const DIGITS: Record<string, string> = {
  zero: "0", oh: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9",
  शून्य: "0", जीरो: "0", ज़ीरो: "0", एक: "1", दो: "2", तीन: "3", चार: "4", पांच: "5", पाँच: "5", छह: "6", छः: "6", छे: "6", सात: "7", आठ: "8", नौ: "9",
};
const ONE_DIGIT = `(?:(?:double|triple|डबल|ट्रिपल)\\s+)?(?:${Object.keys(DIGITS).join("|")}|\\d)(?![\\p{L}\\p{M}])`;
const SPOKEN_NUMBER = new RegExp(`(?<![\\p{L}\\p{M}\\d])${ONE_DIGIT}(?:[\\s,.-]*${ONE_DIGIT}){5,}`, "giu");
const digitsOf = (run: string) =>
  [...run.toLowerCase().matchAll(/(?:(double|triple|डबल|ट्रिपल)\s+)?([\p{L}\p{M}]+|\d)/gu)]
    .map(([, times, digit]) => (DIGITS[digit!] ?? digit!).repeat(!times ? 1 : /^(double|डबल)$/.test(times) ? 2 : 3)).join("");
const IS_PHONE = /^(?:91)?[6-9]\d{9}$/;
/** The text without a phone number that was said as words, such as "nine eight seven…". */
export const hideSpokenPhone = (said: string) => said.normalize("NFC").replace(SPOKEN_NUMBER, (run) => (IS_PHONE.test(digitsOf(run)) ? "(phone) " : run));

const UNITS: [RegExp, NonNullable<Spoken["quantity"]>["unit"]][] = [
  [/^(एकड|acres?$)/, "acre"], [/^(बीघ|bighas?$)/, "bigha"], [/^(घंट|hours?$|hrs?$)/, "hour"], [/^(दिन|days?$)/, "day"],
];
const CROPS: [RegExp, NonNullable<Spoken["crop"]>][] = [
  [/सोयाबीन|soya ?bean|soybean/, "soybean"], [/गेहूं|गेंहू|गेहू|wheat/, "wheat"],
  [/(^| )(चना|चने|सरसों|मक्का|मक्के|लहसुन|प्याज|आलू|मटर|मसूर|उड़द|उडद|मूंग|धान|कपास|बाजरा|ज्वार)( |$)|\b(gram|chana|mustard|maize|corn|garlic|onions?|potato(es)?|peas|paddy|rice|cotton)\b/, "other"],
];
/** Monday is 1, as in JavaScript. */
const WEEKDAYS: [RegExp, number][] = [
  [/(^| )(रविवार|इतवार|संडे)( |$)|\bsunday\b/, 0], [/(^| )(सोमवार|मंडे)( |$)|\bmonday\b/, 1], [/(^| )(मंगलवार|मंगल|ट्यूसडे)( |$)|\btuesday\b/, 2],
  [/(^| )(बुधवार|बुध|वेडनसडे)( |$)|\bwednesday\b/, 3], [/(^| )(गुरुवार|गुरूवार|बृहस्पतिवार|थर्सडे)( |$)|\bthursday\b/, 4],
  [/(^| )(शुक्रवार|फ्राइडे)( |$)|\bfriday\b/, 5], [/(^| )(शनिवार|शनिचर|सैटरडे)( |$)|\bsaturday\b/, 6],
];
const TOOLS: [RegExp, NonNullable<Spoken["toolKind"]>][] = [
  [/स्प्रे|छिडकाव|sprayer|spray/, "battery_sprayer"], [/पंप|पम्प|\bpump/, "water_pump"],
];
const SERVICES: [RegExp, NonNullable<Spoken["serviceCode"]>][] = [
  [/रीपर|भूसा|भूसे|reaper|\bstraw/, "straw_reaper"],
  [/हार्वेस्टर|हारवेस्टर|कटाई|कंबाइन|harvest|combine/, "combine_harvester"],
  [/सीड ?ड्रिल|बुवाई|बुआई|बोवनी|बोनी|seed ?drill|sowing/, "seed_drill"],
  [/रोटावेटर|रोटावेटर|जुताई|rotavator|plough/, "tractor_rotavator"],
];

const DAY_WORDS = /(^| )(आज|कल|परसों|परसो|तारीख|अगले|हफ्ते|सप्ताह|महीने|बाद|नरसों)( |$)|\b(today|tomorrow|next|week|after|date|january|february|march|april|june|july|august|september|october|november|december)\b/;

/** The parts of a form that were spoken about but that the rules could not read. */
export type Open = "service" | "machines" | "crop" | "day" | "time" | "quantity" | "field" | "village" | "name";
/**
 * What is worth paying an AI for. Something that was simply not said is not in here: no AI can know it either.
 */
export function leftOpen(said: string, found: Spoken, from: { staff: false; fields: number } | { staff: true; isKnown: boolean }): Open[] {
  const text = plain(said);
  const open: Open[] = [];
  if (!found.serviceCode) open.push("service");
  if (!found.crop && found.serviceCode !== "small_tools" && (CROPS.some(([pattern]) => pattern.test(text)) || /फसल|\bcrop\b/.test(text))) open.push("crop");
  if (found.inDays === undefined && (DAY_WORDS.test(text) || WEEKDAYS.some(([pattern]) => pattern.test(text)))) open.push("day");
  if (!found.quantity && text.split(" ").some((word) => UNITS.some(([pattern, unit]) => (unit !== "day" || found.serviceCode === "small_tools") && pattern.test(word)))) open.push("quantity");
  if (!from.staff && from.fields > 1 && !found.fieldId && /(^| )(वाला|वाले|वाली|पास|पीछे|आगे|किनारे|सामने|ऊपर|नीचे)( |$)|\b(near|behind|beside|field|by the)\b/.test(text)) open.push("field");
  if (from.staff && !from.isKnown) {
    if (!found.villageId && /गांव|\bvillage\b|\bfrom\b|(^| )से( |$)/.test(text)) open.push("village");
    // A new caller's name. The rules cannot tell a name from any other word.
    if (found.phone || /(^| )नाम( |$)|\bname\b/.test(text)) open.push("name");
  }
  return open;
}

/** One spelling for sounds that are written in several ways, and 0-9 for Hindi digits. */
export const plain = (text: string) =>
  text.normalize("NFD").replace(/[\u093C\u200B-\u200D]/g, "").normalize("NFC").toLowerCase()
    .replace(/ँ/g, "ं").replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x0966)).replace(/[।,.!?;:()"'-]+(?!\d)/g, " ").replace(/\s+/g, " ").trim();

/** The one match, or nothing when two different answers were said. */
function only<T>(text: string, list: [RegExp, T][]): T | undefined {
  const found = [...new Set(list.filter(([pattern]) => pattern.test(text)).map(([, value]) => value))];
  return found.length === 1 ? found[0] : undefined;
}

/** Every kind of work that was named, with how many machines: "2 tractors and a harvester". The farmer checks it before it is sent. */
export function worksIn(said: string): { serviceCode: NonNullable<Spoken["serviceCode"]>; toolKind?: Spoken["toolKind"]; machines: number }[] {
  const text = plain(said);
  // The number right before the name. "5 एकड़ कटाई" has none.
  const count = (pattern: RegExp) => {
    const at = pattern.exec(text)?.index;
    const word = at ? text.slice(0, at).trim().split(" ").at(-1)! : "";
    const number = /^\d+$/.test(word) ? Number(word) : NUMBERS[word];
    return number && Number.isInteger(number) && number < 10 ? number : undefined;
  };
  const tractors = /ट्रैक्टर|ट्रेक्टर|tractor/;
  const works = SERVICES.filter(([pattern]) => pattern.test(text));
  // A tractor also pulls the drill and the reaper, so with those it is not a second kind of work.
  const pulled = works.some(([, code]) => code === "seed_drill" || code === "straw_reaper");
  if (tractors.test(text) && !pulled && !works.some(([, code]) => code === "tractor_rotavator")) works.unshift([tractors, "tractor_rotavator"]);
  return [
    ...works.map(([pattern, serviceCode]) => ({ serviceCode, machines: count(pattern) ?? (serviceCode === "combine_harvester" ? undefined : count(tractors)) ?? 1 })),
    ...TOOLS.filter(([pattern]) => pattern.test(text)).map(([pattern, toolKind]) => ({ serviceCode: "small_tools" as const, toolKind, machines: count(pattern) ?? 1 })),
  ];
}

/** The part of the day that suits the farmer. Not an hour: the office sets that when it plans the day. */
export const DAY_PARTS = ["morning", "afternoon", "evening", "any"] as const;
export type DayPart = (typeof DAY_PARTS)[number];
const PARTS: [string, DayPart][] = [["सुबह|सवेरे|सबेरे|सवेरा|morning", "morning"], ["दोपहर|दुपहर|दोपहरी|दुपहरी|afternoon|noon", "afternoon"], ["शाम|सांझ|सायंकाल|evening", "evening"]];
const CLOCK = new RegExp(`(?<!\\S)(\\d{1,2}|${Object.keys(NUMBERS).join("|")})(?:[:.]\\d\\d)? ?(बजे|बजकर|बजके|o ?clock|am|pm)(?!\\S)`, "g");

/** "9 in the morning" is the morning. A bare 6 or 7 could be either end of the day, so it stays open. */
export function dayPartIn(said: string): DayPart | undefined {
  // "Not in the morning, in the evening" names two and means one.
  const text = PARTS.reduce((left, [words]) => left.replace(new RegExp(`(?<!\\S)(?:not (?:in the )?(?:${words})|(?:${words})(?: को| में| का| के)?(?: समय| टाइम)? (?:नहीं?|ना|मत))(?!\\S)`, "g"), " "), plain(said));
  if (/(?<!\S)(कभी भी|(किसी|कोई|कौनसे|कौन से) भी (समय|टाइम|वक्त)|(पूरे|पूरा|सारा) दिन|दिन ?भर|any ?time)(?!\S)/.test(text)) return "any";
  const named = PARTS.filter(([words]) => new RegExp(`(?<!\\S)(?:${words})(?!\\S)`).test(text)).map(([, part]) => part);
  if (named.length > 0) return named.length === 1 ? named[0] : "any";
  if (/(?<!\S)(रात|रात्रि|night)(?!\S)/.test(text)) return undefined;
  const clock = [...text.matchAll(CLOCK)].map(([, number, kind]): DayPart | undefined => {
    const hour = NUMBERS[number!] ?? Number(number);
    if (kind === "am") return "morning";
    if (hour === 12 || (hour >= 1 && hour <= 3)) return "afternoon";
    if (hour >= 4 && hour <= (kind === "pm" ? 11 : 5)) return "evening";
    return hour >= 8 && hour <= 11 ? "morning" : undefined;
  });
  const parts = new Set(clock);
  return parts.size === 1 ? clock[0] : undefined;
}

const TRACTOR = "ट्रैक्टर\\S*|ट्रेक्टर\\S*|tractors?";
/** What each kind of machine is called when it is counted. The first name that has a number decides. */
const COUNTED: Record<string, string[]> = {
  tractor_rotavator: [TRACTOR, "रोटावेटर\\S*|rotavators?"], seed_drill: ["सीड ?ड्रिल|seed ?drills?", TRACTOR], straw_reaper: ["रीपर|reapers?", TRACTOR],
  combine_harvester: ["हार्वेस्टर\\S*|हारवेस्टर\\S*|कंबाइन|harvesters?|combines?"], battery_sprayer: ["स्प्रेयर|स्प्रे|sprayers?"], water_pump: ["पंप|पम्प|pumps?"],
};
/**
 * How many machines were asked for: "दो ट्रैक्टर", "हार्वेस्टर दो चाहिए". `kind` is the service, or the kind of tool.
 * "पाँच बीघा" and "नौ बजे" are other numbers, so only a number right next to the machine counts.
 */
export function machinesIn(said: string, kind: string | undefined): number | undefined {
  const text = plain(said);
  const number = `(\\d{1,2}|${Object.keys(NUMBERS).join("|")})`;
  for (const name of [...(kind ? (COUNTED[kind] ?? []) : Object.values(COUNTED).flat()), "मशीन\\S*|machines?"]) {
    const before = new RegExp(`(?<!\\S)${number} (?:(?:बडे|बडा|बडी|छोटे|छोटा|छोटी|नए|ठो|नग|पीस|बैटरी|वाले|पानी|के|का|स्ट्रॉ|battery|water|straw|big|small) )*(?:${name})(?!\\S)(?! (?:नहीं?|ना|मत)(?!\\S))`, "g");
    const after = new RegExp(`(?<!\\S)(?:${name}) ${number}(?= (?:चाहिए|चाहिये|चाहिएं|नग|पीस|ठो|भेज\\S*|लगेंगे|लगेगे|दे|दीजिए|दो)(?!\\S)|$)`, "g");
    const counts = new Set([...text.matchAll(before), ...text.matchAll(after)].map(([, count]) => NUMBERS[count!] ?? Number(count)).filter((count) => Number.isInteger(count) && count >= 1 && count <= 50));
    if (counts.size > 0) return counts.size === 1 ? [...counts][0] : undefined;
  }
  return undefined;
}

/** Letters to change to turn one word into the other, up to 2. */
function apart(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 1) return 2;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return Math.min(row[b.length]!, 2);
}

function findVillage(text: string, villages: Place[]): number | undefined {
  const words = text.split(" ");
  const names = villages.flatMap((village) => [village.name, village.nameHi].flatMap((name) => (name ? [{ id: village.id, name: plain(name) }] : [])));
  const said = (size: number) => words.map((_, i) => words.slice(i, i + size).join(" "));
  const pick = (near: number) => {
    const ids = new Set(names.filter(({ name }) => (near === 0 || name.length >= 5) && said(name.split(" ").length).some((part) => apart(part, name) <= near)).map(({ id }) => id));
    return ids.size === 1 ? [...ids][0] : ids.size > 1 ? null : undefined;
  };
  // Two villages named, or two that sound alike: staff choose.
  const exact = pick(0);
  return (exact === undefined ? pick(1) : exact) ?? undefined;
}

export function understand(said: string, villages: Place[], fields: { id: number; label: string }[] = [], now = Date.now()): Spoken {
  const text = plain(said);
  const words = text.split(" ");
  const result: Spoken = {};
  const phones = [...new Set(text.replace(/(\d)[ -]+(?=\d)/g, "$1").match(/(?<!\d)(?:91)?[6-9]\d{9}(?!\d)/g) ?? [])].map((phone) => phone.slice(-10));
  // Some callers' numbers are written down as words: "nine eight seven…". Anything but ten digits is left for staff.
  if (phones.length === 0) phones.push(...new Set((said.normalize("NFC").match(SPOKEN_NUMBER) ?? []).map(digitsOf).filter((run) => IS_PHONE.test(run)).map((run) => run.slice(-10))));
  if (phones.length === 1) result.phone = phones[0]!;

  const tool = only(text, TOOLS);
  if (tool) Object.assign(result, { toolKind: tool, serviceCode: "small_tools" });
  else {
    // A tractor also pulls the drill, so the word alone decides only when no other work is named.
    const named = SERVICES.some(([pattern]) => pattern.test(text)) || TOOLS.some(([pattern]) => pattern.test(text));
    const service = named ? (TOOLS.some(([pattern]) => pattern.test(text)) ? undefined : only(text, SERVICES)) : /ट्रैक्टर|ट्रेक्टर|tractor/.test(text) ? "tractor_rotavator" : undefined;
    if (service) result.serviceCode = service;
  }
  const crop = only(text, CROPS);
  if (crop) result.crop = crop;
  const village = findVillage(text, villages);
  if (village !== undefined) result.villageId = village;
  const field = fields.filter(({ label }) => ` ${text} `.includes(` ${plain(label)} `));
  if (field.length === 1) result.fieldId = field[0]!.id;

  // "कल" is also yesterday, but nobody asks for a machine for yesterday.
  const day = only(text, [[/(^| )(परसों|परसो)( |$)|day after tomorrow/, 2], [/(^| )(कल)( |$)|(?<!day after )tomorrow/, 1], [/(^| )(आज)( |$)|\btoday\b/, 0]]);
  const weekday = only(text, WEEKDAYS);
  // "Monday" said on a Monday means the next one. A day and a weekday together may be two people: nothing is guessed.
  if (day !== undefined && weekday === undefined) result.inDays = day;
  else if (weekday !== undefined && !DAY_WORDS.test(text)) result.inDays = (weekday - new Date(indiaDay(now)).getUTCDay() + 6) % 7 + 1;

  const amounts = words.flatMap((word, i) => {
    const unit = UNITS.find(([pattern]) => pattern.test(word))?.[1];
    const before = words[i - 1];
    if (!unit || before === undefined) return [];
    let amount = /^\d+(\.\d+)?$/.test(before) ? Number(before) : NUMBERS[before];
    // साढ़े तीन = 3.5, सवा दो = 2.25, पौने चार = 3.75
    const part = ({ साढे: 0.5, सवा: 0.25, पौने: -0.25 } as Record<string, number>)[words[i - 2] ?? ""];
    if (amount !== undefined && part !== undefined) amount += part;
    // "दो दिन बाद" is a date and not a length.
    if (unit === "day" && amount !== undefined && Number.isInteger(amount) && amount <= 60 && /^(बाद|later)$/.test(words[i + 1] ?? "")) {
      if (day === undefined) result.inDays = amount;
      return [];
    }
    return amount !== undefined && amount > 0 && amount <= 500 ? [{ amount, unit }] : [];
  });
  // The same size said twice is still one size.
  if (new Set(amounts.map(({ amount, unit }) => `${amount} ${unit}`)).size === 1) result.quantity = amounts[0]!;
  return result;
}
