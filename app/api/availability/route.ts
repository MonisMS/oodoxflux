import { api, readQuery } from "@/server/api";
import { getDb } from "@/server/db";
import { findAvailability } from "@/server/scheduling/calendar";
import { OFFICE } from "@/shared/roles";
import { availabilitySchema } from "@/shared/schemas/bookings";

export const GET = api(OFFICE, async ({ request }) => {
  const query = readQuery(request, availabilitySchema);
  return findAvailability(getDb(), { ...query, startsAt: new Date(query.startsAt) });
});
