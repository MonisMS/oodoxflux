import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { addLeave } from "@/server/scheduling/leave";
import { OFFICE } from "@/shared/roles";
import { leaveSchema } from "@/shared/schemas/bookings";

export const POST = api<RouteContext<"/api/operators/[id]/leave">>(OFFICE, async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, leaveSchema);
  return withTransaction((tx) => addLeave(tx, id, input, user));
});
