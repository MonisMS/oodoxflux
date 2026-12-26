import { api, readBody } from "@/server/api";
import { withTransaction } from "@/server/db";
import { createBooking } from "@/server/scheduling/bookings";
import { OFFICE } from "@/shared/roles";
import { bookingCreateSchema } from "@/shared/schemas/bookings";

export const POST = api(OFFICE, async ({ request, user }) => {
  const input = await readBody(request, bookingCreateSchema);
  return withTransaction((tx) => createBooking(tx, input, user));
});
