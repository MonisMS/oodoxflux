import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { undoRequest } from "@/server/requests";
import { OFFICE } from "@/shared/roles";
import { undoRequestSchema } from "@/shared/schemas/requests";

export const POST = api(OFFICE, async ({ request, user, context }) => {
  const id = await readId((context as { params: Promise<{ id: string }> }).params);
  const input = await readBody(request, undoRequestSchema);
  await withTransaction((tx) => undoRequest(tx, id, input.logId, user));
  return { ok: true };
});
