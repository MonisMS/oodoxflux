import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { settleJob } from "@/server/jobs/review";
import { OFFICE } from "@/shared/roles";
import { settleSchema } from "@/shared/schemas/review";

export const POST = api<RouteContext<"/api/review/[id]/settle">>(OFFICE, async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, settleSchema);
  return withTransaction((tx) => settleJob(tx, id, input, user));
});
