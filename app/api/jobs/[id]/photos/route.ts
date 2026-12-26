import { api, readId } from "@/server/api";
import { getDb, withTransaction } from "@/server/db";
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
    await deletePhoto(path).catch(() => {});
    throw error;
  }
});
