import { api, readBody, readQuery } from "@/server/api";
import { getDb, withTransaction } from "@/server/db";
import { createFarmer, getFarmerProfile, listFarmers } from "@/server/farmers";
import { OFFICE } from "@/shared/roles";
import { farmerCreateSchema, farmerListQuerySchema } from "@/shared/schemas/farmers";

export const GET = api(OFFICE, async ({ request }) => listFarmers(getDb(), readQuery(request, farmerListQuerySchema)));

export const POST = api(OFFICE, async ({ request, user }) => {
  const input = await readBody(request, farmerCreateSchema);
  const { id } = await withTransaction((tx) => createFarmer(tx, input, user));
  return Response.json(await getFarmerProfile(getDb(), id), { status: 201 });
});
