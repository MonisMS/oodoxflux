import { api, doneAgo, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { stopJob } from "@/server/scheduling/stop-job";
import { OFFICE } from "@/shared/roles";
import { stopJobSchema } from "@/shared/schemas/jobs";

/** The operator on this job, or staff when the operator phones because there is no signal. */
export const POST = api<RouteContext<"/api/jobs/[id]/breakdown">>(["operator", ...OFFICE], async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, stopJobSchema);
  return withTransaction((tx) => stopJob(tx, id, input, user, doneAgo(request)));
});
