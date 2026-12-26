import { publicApi, readBody } from "@/server/api";
import { getDb, withTransaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { readFarmerLink } from "@/server/farmers/link";
import { askFromLink } from "@/server/requests/from-link";
import { linkAskSchema } from "@/shared/schemas/requests";

/** The farmer asks for one or more machines from their private link. Staff check it before anything is booked. */
export const POST = publicApi(async (request, context: RouteContext<"/api/f/[token]/requests">) => {
  const farmer = await readFarmerLink(getDb(), (await context.params).token);
  if (!farmer) throw new AppError(404, "NOT_FOUND", "Not found.");
  const input = await readBody(request, linkAskSchema);
  return withTransaction((tx) => askFromLink(tx, farmer.id, input));
});
