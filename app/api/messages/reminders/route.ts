import { api, publicApi } from "@/server/api";
import { AppError } from "@/server/errors";
import { queueReminders } from "@/server/messages/reminders";
import { OFFICE } from "@/shared/roles";

export const POST = api(OFFICE, queueReminders);

export const GET = publicApi(async (request) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    throw new AppError(401, "SIGN_IN", "Invalid scheduler credentials.");
  }
  return queueReminders();
});
