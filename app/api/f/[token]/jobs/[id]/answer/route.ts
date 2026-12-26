import { publicApi, readBody, readId } from "@/server/api";
import { getDb, withTransaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { readFarmerLink } from "@/server/farmers/link";
import { agreeJob, disputeJob } from "@/server/jobs";
import { jobAnswerSchema } from "@/shared/schemas/jobs";

/** The farmer says yes or no to a finished job on their own phone. The same rules as on the operator's phone. */
export const POST = publicApi(async (request, context: RouteContext<"/api/f/[token]/jobs/[id]/answer">) => {
  const farmer = await readFarmerLink(getDb(), (await context.params).token);
  if (!farmer) throw new AppError(404, "NOT_FOUND", "Not found.");
  const id = await readId(context.params);
  const { dispute } = await readBody(request, jobAnswerSchema);
  const who = { farmerId: farmer.id };
  const job = await withTransaction((tx) => (dispute ? disputeJob(tx, id, dispute, who) : agreeJob(tx, id, who)));
  return { stage: job.stage };
});
