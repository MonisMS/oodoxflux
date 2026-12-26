import { api, readBody } from "@/server/api";
import { withTransaction } from "@/server/db";
import { applyReplan } from "@/server/scheduling/replan";
import { OFFICE } from "@/shared/roles";
import { replanApplySchema } from "@/shared/schemas/replan";

export const POST = api(OFFICE, async ({ request, user }) => {
  const input = await readBody(request, replanApplySchema);
  return withTransaction((tx) => applyReplan(tx, input, user));
});
