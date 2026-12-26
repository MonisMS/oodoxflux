import { api, readQuery } from "@/server/api";
import { khataList } from "@/server/billing";
import { getDb } from "@/server/db";
import { OFFICE } from "@/shared/roles";
import { khataSearchSchema } from "@/shared/schemas/billing";

export const GET = api(OFFICE, async ({ request }) => khataList(getDb(), readQuery(request, khataSearchSchema).search));
