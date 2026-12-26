import { api } from "@/server/api";
import { sendReminders } from "@/server/reminders";
import { OFFICE } from "@/shared/roles";

export const maxDuration = 60;

/** The "Send reminders now" button. */
export const POST = api(OFFICE, () => sendReminders());
