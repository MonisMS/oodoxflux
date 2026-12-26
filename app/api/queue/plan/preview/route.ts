import { api, readBody } from "@/server/api";
import { previewPlan } from "@/server/scheduling/plan";
import { OFFICE } from "@/shared/roles";
import { planPreviewSchema } from "@/shared/schemas/plan";

export const POST = api(OFFICE, async ({ request }) => previewPlan((await readBody(request, planPreviewSchema)).skip));
