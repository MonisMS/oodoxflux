import { publicApi } from "@/server/api";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { readFarmerLink } from "@/server/farmers/link";
import { countListening, listen, readAudio } from "@/server/requests/listen";

export const maxDuration = 60;

/** The farmer speaks on their own page and gets the form filled in. Nothing is sent to the office yet. */
export const POST = publicApi(async (request, context: RouteContext<"/api/f/[token]/listen">) => {
  const db = getDb();
  const farmer = await readFarmerLink(db, (await context.params).token);
  if (!farmer) throw new AppError(404, "NOT_FOUND", "Not found.");
  const audio = await readAudio(request);
  await countListening("farmer", farmer.id, audio.byteLength);
  return listen(db, audio, farmer.id);
});
