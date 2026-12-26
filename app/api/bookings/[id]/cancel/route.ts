import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { cancelBooking } from "@/server/scheduling/bookings";
import { OFFICE } from "@/shared/roles";
import { cancelSchema } from "@/shared/schemas/bookings";

export const POST = api<RouteContext<"/api/bookings/[id]/cancel">>(OFFICE, async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, cancelSchema);
  return withTransaction((tx) => cancelBooking(tx, id, input.reason, user));
});
