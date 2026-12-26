import { createHash, timingSafeEqual } from "node:crypto";
import { publicApi } from "@/server/api";
import { AppError } from "@/server/errors";
import { fetchRain } from "@/server/rain/auto";
import { sendReminders } from "@/server/reminders";

export const maxDuration = 60;

const hash = (text: string) => createHash("sha256").update(text).digest();

/** Reminders, and yesterday's rain. Vercel calls this every morning (vercel.json) with CRON_SECRET. Without that secret set, nobody can run it. */
export const GET = publicApi(async (request) => {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization") ?? "";
  if (!secret || secret.length < 16 || !timingSafeEqual(hash(given), hash(`Bearer ${secret}`))) throw new AppError(401, "SIGN_IN", "Please sign in.");
  // Two separate jobs: a weather service that is down must not stop the reminders.
  const [reminders, rain] = await Promise.allSettled([sendReminders(), fetchRain()]);
  if (rain.status === "rejected" && !(rain.reason instanceof AppError)) console.error(rain.reason);
  if (reminders.status === "rejected") throw reminders.reason;
  return reminders.value;
});
