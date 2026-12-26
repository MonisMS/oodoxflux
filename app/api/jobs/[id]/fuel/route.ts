import { api, doneAgo, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { addFuel } from "@/server/jobs";
import { jobFuelSchema } from "@/shared/schemas/jobs";

export const POST = api<RouteContext<"/api/jobs/[id]/fuel">>(["operator"], async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, jobFuelSchema);
  return withTransaction((tx) => addFuel(tx, id, input, user, doneAgo(request)));
});
