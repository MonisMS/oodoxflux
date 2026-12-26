import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { jumpQueue } from "@/server/scheduling/queue";
import { OFFICE } from "@/shared/roles";
import { queueJumpSchema } from "@/shared/schemas/bookings";

export const POST = api<RouteContext<"/api/bookings/[id]/move-up">>(OFFICE, async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, queueJumpSchema);
  return withTransaction((tx) => jumpQueue(tx, id, input, user));
});
