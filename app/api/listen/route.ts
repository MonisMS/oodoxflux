import { api } from "@/server/api";
import { getDb } from "@/server/db";
import { countListening, listen, readAudio } from "@/server/requests/listen";
import { OFFICE } from "@/shared/roles";

export const maxDuration = 60;

/** Staff speak, or choose a voice note, and get the form filled in. */
export const POST = api(OFFICE, async ({ request, user }) => {
  const audio = await readAudio(request);
  await countListening("app_user", user.id, audio.byteLength);
  return listen(getDb(), audio, null);
});
