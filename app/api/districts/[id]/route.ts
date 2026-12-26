import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { setBigha } from "@/server/rates";
import { bighaSchema } from "@/shared/schemas/rates";

export const PUT = api<{ params: Promise<{ id: string }> }>(["owner"], async ({ request, user, context }) => {
  const id = await readId(context.params);
  const { acres } = await readBody(request, bighaSchema);
  await withTransaction((tx) => setBigha(tx, id, acres, user));
});
