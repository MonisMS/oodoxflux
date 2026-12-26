import { api, readBody, readId } from "@/server/api";
import { getDb, withTransaction } from "@/server/db";
import { getRequestById, markCalledBack } from "@/server/requests";
import { OFFICE } from "@/shared/roles";
import { callBackSchema } from "@/shared/schemas/requests";

export const POST = api(OFFICE, async ({ request, user, context }) => {
  const id = await readId((context as { params: Promise<{ id: string }> }).params);
  const input = await readBody(request, callBackSchema);
  await withTransaction((tx) => markCalledBack(tx, id, input, user));
  return getRequestById(getDb(), id);
});
