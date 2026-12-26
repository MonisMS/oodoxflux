import { api, readBody, readId } from "@/server/api";
import { getDb, withTransaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { getFarmerProfile, updateFarmer } from "@/server/farmers";
import { OFFICE } from "@/shared/roles";
import { farmerUpdateSchema } from "@/shared/schemas/farmers";

export const GET = api(OFFICE, async ({ context }) => {
  const id = await readId((context as { params: Promise<{ id: string }> }).params);
  const profile = await getFarmerProfile(getDb(), id);
  if (!profile) throw new AppError(404, "NOT_FOUND", "Farmer not found.");
  return profile;
});

export const PATCH = api(OFFICE, async ({ request, user, context }) => {
  const id = await readId((context as { params: Promise<{ id: string }> }).params);
  const input = await readBody(request, farmerUpdateSchema);
  await withTransaction((tx) => updateFarmer(tx, id, input, user));
  return getFarmerProfile(getDb(), id);
});
