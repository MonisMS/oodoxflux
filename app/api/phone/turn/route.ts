import { z } from "zod";
import { publicApi, readBody } from "@/server/api";
import { checkPhoneSecret } from "@/server/phone/secret";
import { answerer } from "@/server/phone/turn";
import type { Call } from "@/shared/phone-talk";

export const maxDuration = 60;

const body = z.object({
  callId: z.string().min(1).max(100),
  from: z.string().max(30),
  // Our own answer from the step before, sent back by a program that knows the secret.
  call: z.custom<Call>((value) => value === null || (typeof value === "object" && "answers" in value)).nullable(),
  /** Raw 8 kHz sound, as base64. */
  sound: z.string().max(6_000_000).optional(),
  keys: z.string().max(20).optional(),
  ended: z.boolean().optional(),
});

/** One step of a call, for scripts/phone.mjs, which holds the line when the app runs on a laptop. */
export const POST = publicApi(async (request) => {
  checkPhoneSecret(request);
  const { sound, ended, ...input } = await readBody(request, body);
  const bytes = sound === undefined ? undefined : Buffer.from(sound, "base64");
  if (ended) return answerer.end({ ...input, sound: bytes ?? Buffer.alloc(0) });
  const result = await answerer.turn({ ...input, sound: bytes });
  return { ...result, sound: Buffer.from(result.sound).toString("base64") };
});
