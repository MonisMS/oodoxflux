import { api, readBody } from "@/server/api";
import { withTransaction } from "@/server/db";
import { applyPlan } from "@/server/scheduling/plan";
import { OFFICE } from "@/shared/roles";
import { planApplySchema } from "@/shared/schemas/plan";

export const POST = api(OFFICE, async ({ request, user }) => {
  const input = await readBody(request, planApplySchema);
  return withTransaction((tx) => applyPlan(tx, input, user));
});
