import { publicApi, readBody } from "@/server/api";
import { finishOnline } from "@/server/billing/online";
import { getDb, withTransaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { readFarmerLink } from "@/server/farmers/link";
import { onlinePaidSchema } from "@/shared/schemas/billing";

/** The farmer has paid online. It is checked with Razorpay before it counts. */
export const POST = publicApi(async (request, context: RouteContext<"/api/f/[token]/pay/done">) => {
  const farmer = await readFarmerLink(getDb(), (await context.params).token);
  if (!farmer) throw new AppError(404, "NOT_FOUND", "Not found.");
  return finishOnline(farmer.id, await readBody(request, onlinePaidSchema), withTransaction);
});
