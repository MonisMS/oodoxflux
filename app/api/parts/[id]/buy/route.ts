import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { buyPart } from "@/server/machines";
import { OFFICE } from "@/shared/roles";
import { buyPartSchema } from "@/shared/schemas/machines";

export const POST = api<{ params: Promise<{ id: string }> }>(OFFICE, async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, buyPartSchema);
  await withTransaction((tx) => buyPart(tx, id, input, user));
});
