import { api, readId } from "@/server/api";
import { getDb } from "@/server/db";
import { photoPath } from "@/server/jobs";
import { photoResponse } from "@/server/jobs/photos";
import { ROLES } from "@/shared/roles";

export const GET = api<RouteContext<"/api/jobs/[id]/photos/[photoId]">>(ROLES, async ({ user, context }) => {
  const [id, photoId] = [await readId(context.params), await readId(context.params, "photoId")];
  return photoResponse(await photoPath(getDb(), id, photoId, user));
});
