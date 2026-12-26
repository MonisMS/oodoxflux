import { publicApi } from "@/server/api";
import { startOnline } from "@/server/billing/online";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { readFarmerLink } from "@/server/farmers/link";

/** The farmer starts to pay online, from their private link. */
export const POST = publicApi(async (_request, context: RouteContext<"/api/f/[token]/pay">) => {
  const farmer = await readFarmerLink(getDb(), (await context.params).token);
  if (!farmer) throw new AppError(404, "NOT_FOUND", "Not found.");
  return startOnline(getDb(), farmer.id);
});
