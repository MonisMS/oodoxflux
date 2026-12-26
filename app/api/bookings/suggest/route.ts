import { api, readBody } from "@/server/api";
import { getDb } from "@/server/db";
import { suggestTime } from "@/server/scheduling/suggest";
import { OFFICE } from "@/shared/roles";
import { suggestSchema } from "@/shared/schemas/desk";

/** The best free time, machine and operator for a booking that is not saved yet. It changes nothing. */
export const POST = api(OFFICE, async ({ request }) => suggestTime(getDb(), await readBody(request, suggestSchema)));
