import { publicApi, readId } from "@/server/api";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { readFarmerLink } from "@/server/farmers/link";
import { photoPath } from "@/server/jobs";
import { photoResponse } from "@/server/jobs/photos";

/** A photo of the farmer's own finished field. */
export const GET = publicApi(async (_request, context: RouteContext<"/api/f/[token]/jobs/[id]/photos/[photoId]">) => {
  const farmer = await readFarmerLink(getDb(), (await context.params).token);
  if (!farmer) throw new AppError(404, "NOT_FOUND", "Not found.");
  const [id, photoId] = [await readId(context.params), await readId(context.params, "photoId")];
  return photoResponse(await photoPath(getDb(), id, photoId, { farmerId: farmer.id }));
});
