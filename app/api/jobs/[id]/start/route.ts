import { api, doneAgo, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { startJob } from "@/server/jobs";
import { jobStartSchema } from "@/shared/schemas/jobs";

export const POST = api<RouteContext<"/api/jobs/[id]/start">>(["operator"], async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, jobStartSchema);
  return withTransaction((tx) => startJob(tx, id, input.hourMeterStart, user, doneAgo(request)));
});
