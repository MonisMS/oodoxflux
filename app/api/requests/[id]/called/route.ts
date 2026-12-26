import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { logCall } from "@/server/requests";
import { OFFICE } from "@/shared/roles";
import { callOutcomeSchema } from "@/shared/schemas/requests";

export const POST = api(OFFICE, async ({ request, user, context }) => {
  const id = await readId((context as { params: Promise<{ id: string }> }).params);
  const input = await readBody(request, callOutcomeSchema);
  return withTransaction((tx) => logCall(tx, id, input, user));
});
