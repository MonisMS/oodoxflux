import { api, readBody, readId } from "@/server/api";
import { getDb, withTransaction } from "@/server/db";
import { declineRequest, getRequestById } from "@/server/requests";
import { OFFICE } from "@/shared/roles";
import { declineRequestSchema } from "@/shared/schemas/requests";

export const POST = api(OFFICE, async ({ request, user, context }) => {
  const id = await readId((context as { params: Promise<{ id: string }> }).params);
  const input = await readBody(request, declineRequestSchema);
  const { logId } = await withTransaction((tx) => declineRequest(tx, id, input, user));
  return { ...(await getRequestById(getDb(), id)), logId };
});
