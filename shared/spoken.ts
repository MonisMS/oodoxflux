// Turns spoken words into form fields. It only fills in what it is sure of: anything unclear stays empty for staff.
// Works on Hindi and English text, because phones write Hindi speech in either script.

import { formatAcres, toAcres } from "./format";

type Place = { id: number; name: string; nameHi: string | null };
export type Spoken = {
  phone?: string;
  serviceCode?: "tractor_rotavator" | "seed_drill" | "combine_harvester" | "straw_reaper" | "small_tools";
  toolKind?: "battery_sprayer" | "water_pump";
  crop?: "soybean" | "wheat" | "other";
  villageId?: number;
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
const UNITS: [RegExp, NonNullable<Spoken["quantity"]>["unit"]][] = [
  [/^(एकड|acres?$)/, "acre"], [/^(बीघ|bighas?$)/, "bigha"], [/^(घंट|hours?$|hrs?$)/, "hour"], [/^(दिन|days?$)/, "day"],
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

/** One spelling for sounds that are written in several ways, and 0-9 for Hindi digits. */
export const plain = (text: string) =>
  text.normalize("NFD").replace(/[\u093C\u200B-\u200D]/g, "").normalize("NFC").toLowerCase()
    .replace(/ँ/g, "ं").replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x0966)).replace(/[।,.!?;:()"'-]+(?!\d)/g, " ").replace(/\s+/g, " ").trim();

/** The one match, or nothing when two different answers were said. */
function only<T>(text: string, list: [RegExp, T][]): T | undefined {
  const found = [...new Set(list.filter(([pattern]) => pattern.test(text)).map(([, value]) => value))];
  return found.length === 1 ? found[0] : undefined;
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

export function understand(said: string, villages: Place[]): Spoken {
  const text = plain(said);
  const words = text.split(" ");
  const result: Spoken = {};
  const phones = [...new Set(text.replace(/(\d)[ -]+(?=\d)/g, "$1").match(/(?<!\d)(?:91)?[6-9]\d{9}(?!\d)/g) ?? [])].map((phone) => phone.slice(-10));
  if (phones.length === 1) result.phone = phones[0]!;

  const tool = only(text, TOOLS);
  if (tool) Object.assign(result, { toolKind: tool, serviceCode: "small_tools" });
  else {
    // A tractor also pulls the drill, so the word alone decides only when no other work is named.
    const named = SERVICES.some(([pattern]) => pattern.test(text)) || TOOLS.some(([pattern]) => pattern.test(text));
    const service = named ? (TOOLS.some(([pattern]) => pattern.test(text)) ? undefined : only(text, SERVICES)) : /ट्रैक्टर|ट्रेक्टर|tractor/.test(text) ? "tractor_rotavator" : undefined;
    if (service) result.serviceCode = service;
  }
  const crop = only<"soybean" | "wheat">(text, [[/सोयाबीन|soya ?bean|soybean/, "soybean"], [/गेहूं|गेंहू|गेहू|wheat/, "wheat"]]);
  if (crop) result.crop = crop;
  const village = findVillage(text, villages);
  if (village !== undefined) result.villageId = village;

  // "कल" is also yesterday, but nobody asks for a machine for yesterday.
  const day = only(text, [[/(^| )(परसों|परसो)( |$)|day after tomorrow/, 2], [/(^| )(कल)( |$)|(?<!day after )tomorrow/, 1], [/(^| )(आज)( |$)|\btoday\b/, 0]]);
  if (day !== undefined) result.inDays = day;

  const amounts = words.flatMap((word, i) => {
    const unit = UNITS.find(([pattern]) => pattern.test(word))?.[1];
    const before = words[i - 1];
    if (!unit || before === undefined) return [];
    let amount = /^\d+(\.\d+)?$/.test(before) ? Number(before) : NUMBERS[before];
    // साढ़े तीन = 3.5, सवा दो = 2.25, पौने चार = 3.75
    const part = ({ साढे: 0.5, सवा: 0.25, पौने: -0.25 } as Record<string, number>)[words[i - 2] ?? ""];
    if (amount !== undefined && part !== undefined) amount += part;
    return amount !== undefined && amount > 0 && amount <= 500 ? [{ amount, unit }] : [];
  });
  if (amounts.length === 1) result.quantity = amounts[0]!;
  return result;
}
