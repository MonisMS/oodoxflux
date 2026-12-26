import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { agreeForFarmer } from "@/server/jobs/review";
import { OFFICE } from "@/shared/roles";
import { reviewReasonSchema } from "@/shared/schemas/review";

export const POST = api<RouteContext<"/api/review/[id]/agree">>(OFFICE, async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, reviewReasonSchema);
  return withTransaction((tx) => agreeForFarmer(tx, id, input.reason, user));
});
