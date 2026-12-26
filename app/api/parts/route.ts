import { api, readBody } from "@/server/api";
import { withTransaction } from "@/server/db";
import { addPart } from "@/server/machines";
import { OFFICE } from "@/shared/roles";
import { partSchema } from "@/shared/schemas/machines";

export const POST = api(OFFICE, async ({ request, user }) => {
  const input = await readBody(request, partSchema);
  return withTransaction((tx) => addPart(tx, input, user));
});
