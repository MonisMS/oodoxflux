import { api, readQuery } from "@/server/api";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { readFlow, readFlowList } from "@/server/flow";
import { OFFICE } from "@/shared/roles";
import { FLOWS, flowFilterSchema } from "@/shared/schemas/flow";

/** One chart of the Flow page, or with ?part= the list behind one part of it. Costs and profit are for the owner only. */
export const GET = api(OFFICE, async ({ request, user, context }: { request: Request; user: { role: string }; context: RouteContext<"/api/flow/[tab]"> }) => {
  const asked = (await context.params).tab;
  const tab = FLOWS.find((each) => each === asked);
  if (!tab) throw new AppError(404, "NOT_FOUND", "Not found.");
  if (tab === "money" && user.role !== "owner") throw new AppError(403, "NOT_ALLOWED", "Only the owner can see this.");
  const filter = readQuery(request, flowFilterSchema);
  return filter.part ? readFlowList(getDb(), tab, filter, filter.part) : readFlow(getDb(), tab, filter);
});
