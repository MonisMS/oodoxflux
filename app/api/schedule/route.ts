import { api, readQuery } from "@/server/api";
import { getDb } from "@/server/db";
import { daySchedule } from "@/server/scheduling/queue";
import { OFFICE } from "@/shared/roles";
import { dayQuerySchema } from "@/shared/schemas/bookings";

export const GET = api(OFFICE, async ({ request }) => {
  const query = readQuery(request, dayQuerySchema);
  return daySchedule(getDb(), query.date);
});
