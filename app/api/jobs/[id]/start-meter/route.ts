import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { correctStart } from "@/server/jobs";
import { jobStartSchema } from "@/shared/schemas/jobs";

/** Puts a wrong start reading right while the job is still running. */
export const POST = api<RouteContext<"/api/jobs/[id]/start-meter">>(["operator"], async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, jobStartSchema);
  return withTransaction((tx) => correctStart(tx, id, input.hourMeterStart, user));
});
