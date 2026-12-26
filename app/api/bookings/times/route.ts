import { api, readQuery } from "@/server/api";
import { getDb } from "@/server/db";
import { listTimes } from "@/server/scheduling/suggest";
import { OFFICE } from "@/shared/roles";
import { timesSchema } from "@/shared/schemas/desk";

/** The calendar on the booking form: free days and free times for one job. It changes nothing. */
export const GET = api(OFFICE, async ({ request }) => listTimes(getDb(), readQuery(request, timesSchema)));
