import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { countPart } from "@/server/machines";
import { OFFICE } from "@/shared/roles";
import { countPartSchema } from "@/shared/schemas/machines";

export const POST = api<{ params: Promise<{ id: string }> }>(OFFICE, async ({ request, user, context }) => {
  const id = await readId(context.params);
  const { onHand } = await readBody(request, countPartSchema);
  await withTransaction((tx) => countPart(tx, id, onHand, user));
});
