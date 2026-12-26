import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { updateBooking } from "@/server/scheduling/bookings";
import { OFFICE } from "@/shared/roles";
import { bookingUpdateSchema } from "@/shared/schemas/bookings";

export const PATCH = api<RouteContext<"/api/bookings/[id]">>(OFFICE, async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, bookingUpdateSchema);
  return withTransaction((tx) => updateBooking(tx, id, input, user));
});
