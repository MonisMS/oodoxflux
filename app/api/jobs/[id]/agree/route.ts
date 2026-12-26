import { api, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { agreeJob } from "@/server/jobs";

export const POST = api<RouteContext<"/api/jobs/[id]/agree">>(["operator"], async ({ user, context }) => {
  const id = await readId(context.params);
  return withTransaction((tx) => agreeJob(tx, id, user));
});
