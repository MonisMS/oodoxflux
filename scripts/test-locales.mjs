import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const en = JSON.parse(readFileSync("locales/en.json", "utf8"));
const hi = JSON.parse(readFileSync("locales/hi.json", "utf8"));

function flatten(obj, prefix = "", out = new Map()) {
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value)) flatten(value, path, out);
    else out.set(path, String(value));
  }
  return out;
}

const enMap = flatten(en);
const hiMap = flatten(hi);

const missingInHi = [...enMap.keys()].filter((k) => !hiMap.has(k));
const missingInEn = [...hiMap.keys()].filter((k) => !enMap.has(k));
assert.deepEqual(missingInHi, [], `Missing keys in locales/hi.json: ${missingInHi.join(", ")}`);
assert.deepEqual(missingInEn, [], `Missing keys in locales/en.json: ${missingInEn.join(", ")}`);

const placeholders = (text) => [...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();
const placeholderMismatches = [];
for (const [key, enText] of enMap) {
  const hiText = hiMap.get(key);
  const a = placeholders(enText);
  const b = placeholders(hiText);
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    placeholderMismatches.push(`${key}: en=${JSON.stringify(a)} hi=${JSON.stringify(b)}`);
  }
}
assert.deepEqual(placeholderMismatches, [], `Placeholder mismatches:\n${placeholderMismatches.join("\n")}`);

// Check Hindi values don't contain unexpected Latin prose or identical untranslated strings.
// The last ones are only a name, or a message to the farmer that is Hindi on both screens.
const allowedSame = new Set(["khata.method.upi", "portal.paymentMethods.upi", "rain.whatIf.about.leave", "tell.coming.message", "tell.check.message", "flow.nodes.upi"]);
const allowedLatinKeys = new Set([
  "app.otherLanguage",
  "api.AUDIO_TOO_LARGE",
  "api.BAD_AUDIO_TYPE",
  "requests.voiceNoteHint",
  "requests.audioTooLarge",
  // Names of a website and a program.
  "rain.auto.credit",
  "excel.download",
]);
const allowedTokens = /\b(UPI|EMI|GST|SMS|WhatsApp|PDF|QR|GPS|PIN|OTP|ID|TR|RV|SD|SR|CH|PMP|SP|mm|MB|ha|km|kg|hr|hrs|L)\b/g;

const identical = [];
const latinLeaks = [];
for (const [key, hiText] of hiMap) {
  if (!allowedSame.has(key) && /[^\s{}]/.test(hiText.replace(/\{\{[^}]+\}\}/g, "")) && enMap.get(key) === hiText) identical.push(`${key}: ${hiText}`);
  if (allowedLatinKeys.has(key)) continue;
  const cleaned = hiText.replace(/\{\{[^}]+\}\}/g, "").replace(allowedTokens, "");
  if (/[A-Za-z]/.test(cleaned)) latinLeaks.push(`${key}: ${hiText}`);
}
assert.deepEqual(identical, [], `Untranslated identical EN/HI values:\n${identical.join("\n")}`);
assert.deepEqual(latinLeaks, [], `Unexpected Latin text in locales/hi.json:\n${latinLeaks.join("\n")}`);

// Standard Hindi terminology checks (Phase 5).
const bannedHiTerms = [
  ["यूपीआई", "UPI"],
  ["पानी का पंप", "वॉटर पंप"],
  ["पार्ट्स", "पुर्ज़े"],
  ["मैसेज", "संदेश"],
  ["दरें", "रेट"],
  ["मिमी", "mm"],
];
const termHits = [];
for (const [key, hiText] of hiMap) {
  for (const [bad, preferred] of bannedHiTerms) {
    if (hiText.includes(bad)) termHits.push(`${key}: found "${bad}", use "${preferred}"`);
  }
}
assert.deepEqual(termHits, [], `Inconsistent Hindi terms:\n${termHits.join("\n")}`);

console.log(`PASS test-locales: ${enMap.size} EN / ${hiMap.size} HI keys, 0 missing, 0 placeholder mismatches, 0 Latin leaks, 0 term drifts.`);
