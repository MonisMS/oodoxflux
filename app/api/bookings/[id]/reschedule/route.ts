import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { rescheduleBooking } from "@/server/scheduling/bookings";
import { OFFICE } from "@/shared/roles";
import { rescheduleSchema } from "@/shared/schemas/bookings";

export const POST = api<RouteContext<"/api/bookings/[id]/reschedule">>(OFFICE, async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, rescheduleSchema);
  return withTransaction((tx) => rescheduleBooking(tx, id, input.slot, user, input.reason));
});
