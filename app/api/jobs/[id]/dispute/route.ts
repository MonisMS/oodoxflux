import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { disputeJob } from "@/server/jobs";
import { jobDisputeSchema } from "@/shared/schemas/jobs";

export const POST = api<RouteContext<"/api/jobs/[id]/dispute">>(["operator"], async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, jobDisputeSchema);
  return withTransaction((tx) => disputeJob(tx, id, input, user));
});
