import { api, doneAgo, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { finishJob } from "@/server/jobs";
import { jobFinishSchema } from "@/shared/schemas/jobs";

export const POST = api<RouteContext<"/api/jobs/[id]/finish">>(["operator"], async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, jobFinishSchema);
  return withTransaction((tx) => finishJob(tx, id, input, user, doneAgo(request)));
});
