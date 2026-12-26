import { api, readQuery } from "@/server/api";
import { getDb } from "@/server/db";
import { machinesNearby } from "@/server/scheduling/plan";
import { OFFICE } from "@/shared/roles";
import { nearbySchema } from "@/shared/schemas/plan";

export const GET = api(OFFICE, async ({ request }) => machinesNearby(getDb(), readQuery(request, nearbySchema)));
