import { publicApi, readBody, readId } from "@/server/api";
import { getDb, withTransaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { readFarmerLink } from "@/server/farmers/link";
import { answerNewTime } from "@/server/scheduling/replan";
import { answerSchema } from "@/shared/schemas/replan";

/** The farmer answers from their private link. The link is the check: it says which farmer this is. */
export const POST = publicApi(async (request, context: RouteContext<"/api/f/[token]/new-times/[id]">) => {
  const farmer = await readFarmerLink(getDb(), (await context.params).token);
  if (!farmer) throw new AppError(404, "NOT_FOUND", "Not found.");
  const id = await readId(context.params);
  const { answer } = await readBody(request, answerSchema);
  return withTransaction((tx) => answerNewTime(tx, id, answer, farmer.id));
});
