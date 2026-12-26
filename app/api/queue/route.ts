import { api, readQuery } from "@/server/api";
import { getDb } from "@/server/db";
import { listQueue } from "@/server/scheduling/queue";
import { OFFICE } from "@/shared/roles";
import { queueQuerySchema } from "@/shared/schemas/bookings";

export const GET = api(OFFICE, async ({ request }) => {
  const query = readQuery(request, queueQuerySchema);
  return listQueue(getDb(), query.serviceId);
});
