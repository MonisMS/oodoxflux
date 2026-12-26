import { api } from "@/server/api";
import { getDb } from "@/server/db";
import { listen, readAudio } from "@/server/requests/listen";
import { OFFICE } from "@/shared/roles";

export const maxDuration = 60;

/** Staff speak, or choose a voice note, and get the form filled in. */
export const POST = api(OFFICE, async ({ request }) => listen(getDb(), await readAudio(request), null));
