import { createHash, timingSafeEqual } from "node:crypto";
import { publicApi } from "@/server/api";
import { AppError } from "@/server/errors";
import { sendReminders } from "@/server/reminders";

export const maxDuration = 60;

const hash = (text: string) => createHash("sha256").update(text).digest();

/** Vercel calls this every morning (vercel.json) with CRON_SECRET. Without that secret set, nobody can run it. */
export const GET = publicApi(async (request) => {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization") ?? "";
  if (!secret || secret.length < 16 || !timingSafeEqual(hash(given), hash(`Bearer ${secret}`))) throw new AppError(401, "SIGN_IN", "Please sign in.");
  return sendReminders();
});
