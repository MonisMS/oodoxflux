import { api, readId } from "@/server/api";
import { getDb, rows, sql, withTransaction } from "@/server/db";
import { addPhoto, checkPhotoAllowed } from "@/server/jobs";
import { deletePhoto, storePhoto } from "@/server/jobs/photos";

/** The body is the photo itself. */
export const POST = api<RouteContext<"/api/jobs/[id]/photos">>(["operator"], async ({ request, user, context }) => {
  const id = await readId(context.params);
  await checkPhotoAllowed(getDb(), id, user);
  const path = await storePhoto(id, request);
  try {
    return await withTransaction((tx) => addPhoto(tx, id, path, user));
  } catch (error) {
    try {
      const [referenced] = await rows(getDb(), sql`SELECT 1 FROM job_card_photo WHERE photo_path = ${path} LIMIT 1`);
      if (!referenced) await deletePhoto(path).catch(() => {});
    } catch {}
    throw error;
  }
});
