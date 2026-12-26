import { api, readBody } from "@/server/api";
import { withTransaction } from "@/server/db";
import { bookAtDesk } from "@/server/requests/desk";
import { OFFICE } from "@/shared/roles";
import { deskBookingSchema } from "@/shared/schemas/desk";

/** The "New booking" form: a new farmer or field, the request and the booking in one step. */
export const POST = api(OFFICE, async ({ request, user }) => {
  const input = await readBody(request, deskBookingSchema);
  return withTransaction((tx) => bookAtDesk(tx, input, user));
});
