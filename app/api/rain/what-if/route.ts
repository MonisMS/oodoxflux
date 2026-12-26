import { api, readBody } from "@/server/api";
import { getDb } from "@/server/db";
import { rainWhatIf } from "@/server/scheduling/what-if";
import { OFFICE } from "@/shared/roles";
import { whatIfSchema } from "@/shared/schemas/rain";

export const POST = api(OFFICE, async ({ request }) => rainWhatIf(getDb(), await readBody(request, whatIfSchema)));
