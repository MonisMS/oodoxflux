import "server-only";
import { rows, sql, withTransaction, getDb, type Tx } from "../db";
import { logRequest } from "../requests";
import { fillGaps, wordsOf } from "../requests/listen";
import { deleteVoiceNote, saveVoiceNote } from "../requests/voice-note";
import { audit } from "../scheduling/bookings";
import { mobileOf, question, readBack, readWords, saidSomething, settle, soundsLike, startCall, stillOpen, toAnswers, waitFor, type Call, type Found, type Say } from "@/shared/phone-talk";
import type { PhoneAnswers } from "@/shared/schemas/requests";
import { MAX_VOICE_NOTE_BYTES } from "@/shared/schemas/requests";
import type { Answerer, TurnIn, TurnOut } from "./line";
import { clip, speak, toWav } from "./voice";

// One step of a phone call: hear the answer, decide what comes next, and say it.
// The request is saved before the farmer hears that it is. A call that ends in the middle is saved with what was said,
// and a call without a word as a missed call, so the office always has someone to ring back.

/** ASSUMPTION: Dharti gets 70 to 80 calls on a busy day. A call costs under Rs 1 at Sarvam, and anyone can ring, so there must be an end. */
const MOST_A_DAY = 300;
const MOST_FROM_ONE = 12;

const GAP = Buffer.alloc(2 * 8000 * 0.25);
type Village = { id: number; name: string; nameHi: string | null };
const villagesOf = () => rows<Village>(getDb(), sql`SELECT id, name, name_hi AS "nameHi" FROM village ORDER BY id`);

const findFarmer = async (phone: string): Promise<Call["farmer"]> =>
  (await rows<{ name: string; villageId: number }>(getDb(), sql`SELECT full_name AS name, village_id AS "villageId" FROM farmer WHERE phone = ${phone}`))[0] ?? null;

async function say(call: Call, parts: Say[], villages: Village[]): Promise<Uint8Array> {
  const sounds = await Promise.all(parts.map((part) => (part === "readBack" ? speak(readBack(call, villages)) : clip(part.clip))));
  return Buffer.concat(sounds.flatMap((sound) => [sound, GAP]));
}

async function begin(callId: string, from: string): Promise<TurnOut<Call>> {
  const phone = mobileOf(from);
  const farmer = phone ? await findFarmer(phone) : null;
  const call = startCall(callId, phone, farmer);
  const tooMany = await withTransaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('phone-line'))`);
    const [used] = await rows<{ all: number; mine: number }>(
      tx,
      sql`SELECT count(*)::int AS all, count(*) FILTER (WHERE details ->> 'from' = ${phone ?? from})::int AS mine
          FROM audit_log WHERE action = 'phone.call' AND at > now() - interval '1 day'`,
    );
    await audit(tx, { id: null }, "phone.call", "phone_line", null, { callId, from: phone ?? from });
    return used!.all >= MOST_A_DAY || used!.mine >= MOST_FROM_ONE;
  });
  if (tooMany) return { call: { ...call, ask: null }, sound: await say(call, [{ clip: "busy" }], []), wait: null };
  return { call, sound: await say(call, [{ clip: "welcome" }, ...question(call)], []), wait: waitFor(call.ask!) };
}

/** What was said, read by our own rules first. The AI only gets what they left open, and never holds up the call. */
async function understandWords(call: Call, said: string, villages: Village[]): Promise<Found> {
  const now = Date.now();
  const found = readWords(call, said, villages, now);
  const open = stillOpen(call, said, found);
  if (open.length === 0) return found;
  try {
    const more = toAnswers(await fillGaps(said, open, villages), now);
    const village = villages.find(({ id }) => id === more.villageId);
    if (village && !soundsLike(said, village)) delete more.villageId;
    return { ...more, ...found };
  } catch (error) {
    console.error("Gemini failed on a call", error instanceof Error ? error.message : "");
    return found;
  }
}

async function turn({ callId, from, call: before, sound, keys }: TurnIn<Call>): Promise<TurnOut<Call>> {
  if (!before) return begin(callId, from);
  const villages = await villagesOf();
  let said = "";
  if (sound && sound.length > 0) {
    // Under a third of a second is a cough or a knock.
    try {
      if (sound.length > 2 * 8000 * 0.33) said = (await wordsOf(toWav(sound), villages.map((v) => v.nameHi ?? v.name))).trim();
    } catch (error) {
      // Nobody can listen now. The questions also say which key to press, so the call goes on.
      console.error("Nobody could listen to a call", error instanceof Error ? error.message : "");
    }
  }
  const found = said ? await understandWords(before, said, villages) : {};
  let { call, say: parts } = settle(before, { said, keys }, found);
  if (call.phone && !before.phone) {
    call.farmer = await findFarmer(call.phone);
    if (call.farmer) call.answers.villageId ??= call.farmer.villageId;
    parts = question(call);
  }
  if (call.ask) {
    try {
      return { call, sound: await say(call, parts, villages), wait: waitFor(call.ask) };
    } catch (error) {
      // Without a voice nothing can be read back, so a person checks it.
      console.error("The phone line could not speak", error instanceof Error ? error.message : "");
      call = { ...call, ask: null };
      parts = [{ clip: "saved_part" }];
    }
  }
  // Saved first, so "it is written down" is always true.
  if (call.phone) call.requestId = await withTransaction((tx) => saveCall(tx, call));
  return { call, sound: await say(call, call.requestId ? parts : [{ clip: "trouble" }], villages), wait: null };
}

/** One request for one call. Saving the same call again only adds to it. */
async function saveCall(tx: Tx, call: Call): Promise<number> {
  const phone = call.phone!;
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`phone-call:${call.id}`}))`);
  const [saved] = await rows<{ id: number; empty: boolean }>(
    tx,
    sql`SELECT entity_id AS id, NOT details ? 'confirmed' AS empty FROM audit_log
        WHERE action = 'request.from_phone' AND details ->> 'callId' = ${call.id} ORDER BY id DESC LIMIT 1`,
  );
  if (saved && (!saved.empty || !saidSomething(call))) return saved.id;
  if (!saidSomething(call)) {
    // Someone whose request is already waiting for a call back needs no second line in the list.
    // Exotel's own report can also get here before the call itself is saved.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`booking_request:${phone}`}))`);
    const [waiting] = await rows<{ id: number }>(tx, sql`SELECT id FROM booking_request br WHERE caller_phone = ${phone} AND channel = 'call' AND status = 'new'
      AND NOT EXISTS (SELECT 1 FROM audit_log a WHERE a.entity = 'booking_request' AND a.entity_id = br.id AND a.action = 'request.from_link') ORDER BY received_at, id LIMIT 1`);
    const { id } = waiting ?? (await logRequest(tx, { channel: "missed_call", callerPhone: phone }, { id: null }));
    await audit(tx, { id: null }, "request.from_phone", "booking_request", id, { callId: call.id });
    return id;
  }
  const { answers } = call;
  const [service] = answers.serviceCode ? await rows<{ id: number }>(tx, sql`SELECT id FROM rental_service WHERE code = ${answers.serviceCode}`) : [];
  // They rang before and nobody has called them back yet. This call answers that one, and they keep their earlier place.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`booking_request:${phone}`}))`);
  await tx.execute(sql`UPDATE booking_request SET channel = 'call'
    WHERE id = (SELECT id FROM booking_request WHERE caller_phone = ${phone} AND channel = 'missed_call' AND status = 'new' AND rental_service_id IS NULL ORDER BY received_at, id LIMIT 1)
      AND NOT EXISTS (SELECT 1 FROM booking_request o WHERE o.caller_phone = ${phone} AND o.channel = 'call' AND o.status = 'new')`);
  const note = call.heard.filter((words) => !/^\[.\]$/.test(words)).join(" / ").slice(0, 500);
  const { id } = await logRequest(tx, { channel: "call", callerPhone: phone, rentalServiceId: service?.id, note: note || undefined }, { id: null });
  const details: PhoneAnswers & { callId: string } = { callId: call.id, confirmed: call.confirmed, ...answers };
  await audit(tx, { id: null }, "request.from_phone", "booking_request", id, details);
  return id;
}

/** After the call: whatever was not saved yet, and the recording. */
async function end({ callId, from, call, sound }: Parameters<Answerer<Call>["end"]>[0]): Promise<void> {
  const known = call ?? startCall(callId, mobileOf(from), null);
  if (!known.phone) return;
  const id = known.requestId ?? (await withTransaction((tx) => saveCall(tx, known)));
  if (sound.length < 8000 || !saidSomething(known)) return;
  try {
    const wav = toWav(sound.subarray(0, MAX_VOICE_NOTE_BYTES - 44));
    const path = await saveVoiceNote(id, new File([wav], "call.wav", { type: "audio/wav" }));
    const old = await withTransaction(async (tx) => {
      const [row] = await rows<{ path: string | null }>(tx, sql`SELECT voice_note_path AS path FROM booking_request WHERE id = ${id} FOR UPDATE`);
      await tx.execute(sql`UPDATE booking_request SET voice_note_path = ${path} WHERE id = ${id}`);
      await audit(tx, { id: null }, "request.voice_note_attached", "booking_request", id, { size: wav.length, type: "audio/wav" });
      return row?.path;
    });
    if (old) await deleteVoiceNote(old);
  } catch (error) {
    // The request itself is safe.
    console.error("The recording of a call was not saved", error instanceof Error ? error.message : "");
  }
}

/** Exotel's own report after a call. When our line never answered, this is the only trace of the farmer. */
export async function callEnded(callId: string, from: string): Promise<void> {
  const phone = mobileOf(from);
  if (phone) await withTransaction((tx) => saveCall(tx, startCall(callId, phone, null)));
}

export const answerer: Answerer<Call> = {
  end,
  turn: async (input) => {
    try {
      return await turn(input);
    } catch (error) {
      console.error("A step of a call failed", error);
      const call = input.call ?? startCall(input.callId, mobileOf(input.from), null);
      return { call: { ...call, ask: null }, sound: await clip("trouble"), wait: null };
    }
  },
};
