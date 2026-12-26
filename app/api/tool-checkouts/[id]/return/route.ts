import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { takeBack } from "@/server/tools";
import { OFFICE } from "@/shared/roles";
import { takeBackSchema } from "@/shared/schemas/tools";

export const POST = api<{ params: Promise<{ id: string }> }>(OFFICE, async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, takeBackSchema);
  return withTransaction((tx) => takeBack(tx, id, input, user));
});
