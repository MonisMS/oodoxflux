import { publicApi, readBody, readId } from "@/server/api";
import { getDb, withTransaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { readFarmerLink } from "@/server/farmers/link";
import { updateFarmerBookingDate } from "@/server/farmers/portal";
import { farmerBookingDateSchema } from "@/shared/schemas/portal";

/** Lets a farmer update the preferred date of their own queued booking via their signed link. */
export const PATCH = publicApi(async (request, context: RouteContext<"/api/f/[token]/bookings/[id]">) => {
  const farmer = await readFarmerLink(getDb(), (await context.params).token);
  if (!farmer) throw new AppError(404, "NOT_FOUND", "Not found.");
  const id = await readId(context.params);
  const { preferredDate } = await readBody(request, farmerBookingDateSchema);
  return withTransaction((tx) => updateFarmerBookingDate(tx, farmer.id, id, preferredDate));
});
