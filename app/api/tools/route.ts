import { api, readBody } from "@/server/api";
import { getDb, withTransaction } from "@/server/db";
import { handOut, toolBoard } from "@/server/tools";
import { OFFICE } from "@/shared/roles";
import { handOutSchema } from "@/shared/schemas/tools";

export const GET = api(OFFICE, () => toolBoard(getDb()));

export const POST = api(OFFICE, async ({ request, user }) => {
  const input = await readBody(request, handOutSchema);
  return withTransaction((tx) => handOut(tx, input, user));
});
