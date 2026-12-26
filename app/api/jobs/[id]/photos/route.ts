import { api, readId } from "@/server/api";
import { getDb, withTransaction } from "@/server/db";
import { addPhoto, checkPhotoAllowed } from "@/server/jobs";
import { storePhoto } from "@/server/jobs/photos";

/** The body is the photo itself. Deterministic content-addressed blobs are never deleted on rollback to avoid racing concurrent identical uploads. */
export const POST = api<RouteContext<"/api/jobs/[id]/photos">>(["operator"], async ({ request, user, context }) => {
  const id = await readId(context.params);
  await checkPhotoAllowed(getDb(), id, user);
  const path = await storePhoto(id, request);
  return withTransaction((tx) => addPhoto(tx, id, path, user));
});
