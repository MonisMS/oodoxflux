import { api, readBody } from "@/server/api";
import { previewReplan } from "@/server/scheduling/replan";
import { OFFICE } from "@/shared/roles";
import { replanPreviewSchema } from "@/shared/schemas/replan";

export const POST = api(OFFICE, async ({ request, user }) => previewReplan(await readBody(request, replanPreviewSchema), user));
