import { api, readQuery } from "@/server/api";
import { getDb } from "@/server/db";
import { priceFor } from "@/server/scheduling/bookings";
import { OFFICE } from "@/shared/roles";
import { priceSchema } from "@/shared/schemas/desk";

/** The price a booking would get, for the summary on the booking form. It changes nothing. */
export const GET = api(OFFICE, async ({ request }) => priceFor(getDb(), readQuery(request, priceSchema)));
