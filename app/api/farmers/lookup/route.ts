import { api, readQuery } from "@/server/api";
import { getDb } from "@/server/db";
import { lookupFarmerByPhone } from "@/server/farmers";
import { OFFICE } from "@/shared/roles";
import { farmerLookupQuerySchema } from "@/shared/schemas/farmers";

export const GET = api(OFFICE, async ({ request }) => {
  const { phone } = readQuery(request, farmerLookupQuerySchema);
  return lookupFarmerByPhone(getDb(), phone);
});
