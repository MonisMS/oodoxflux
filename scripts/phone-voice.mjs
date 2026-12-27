// Records the sentences of the phone line that never change, with Sarvam's voice. About Rs 5 for all of them.
//   npm run phone:voice           after changing CLIPS in shared/phone-talk.ts. Only new or changed sentences are recorded.
//   npm run phone:voice -- all    records every one again.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";

registerHooks({
  resolve: (name, context, next) => next(name.startsWith(".") && !context.parentURL?.includes("node_modules") && !/\.\w+$/.test(name) ? `${name}.ts` : name, context),
});
const { CLIPS } = await import("../shared/phone-talk.ts");
const folder = new URL("../server/phone/voice/", import.meta.url);
const list = new URL("texts.json", folder);
const done = existsSync(list) ? JSON.parse(readFileSync(list, "utf8")) : {};
const all = process.argv[2] === "all";
if (!process.env.SARVAM_API_KEY) throw new Error("Set SARVAM_API_KEY in .env.local first");

for (const [name, text] of Object.entries(CLIPS)) {
  const file = new URL(`${name}.wav`, folder);
  if (!all && done[name] === text && existsSync(file)) continue;
  const response = await fetch("https://api.sarvam.ai/text-to-speech", {
    method: "POST",
    headers: { "Content-Type": "application/json", "api-subscription-key": process.env.SARVAM_API_KEY },
    body: JSON.stringify({ text, language_code: "hi-IN", model: "bulbul:v3", speaker: "priya", speech_sample_rate: 8000, enable_preprocessing: true }),
  });
  if (!response.ok) throw new Error(`${name}: ${response.status} ${(await response.text()).slice(0, 300)}`);
  const wav = Buffer.from((await response.json()).audios[0], "base64");
  writeFileSync(file, wav);
  done[name] = text;
  writeFileSync(list, JSON.stringify(Object.fromEntries(Object.keys(CLIPS).filter((key) => done[key]).map((key) => [key, done[key]])), null, 2) + "\n");
  console.log(name, `${(wav.length / 16_000).toFixed(1)} s`);
}
console.log("All sentences are recorded.");
