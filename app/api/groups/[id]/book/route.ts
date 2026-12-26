import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { bookGroup } from "@/server/requests/groups";
import { OFFICE } from "@/shared/roles";
import { groupBookingSchema } from "@/shared/schemas/groups";

export const POST = api(OFFICE, async ({ request, user, context }) => {
  const groupId = await readId((context as { params: Promise<{ id: string }> }).params);
  const input = await readBody(request, groupBookingSchema);
  return withTransaction((tx) => bookGroup(tx, groupId, input, user));
});
