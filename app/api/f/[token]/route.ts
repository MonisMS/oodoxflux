import { publicApi, readBody } from "@/server/api";
import { getDb, withTransaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { updateFarmer } from "@/server/farmers";
import { readFarmerLink } from "@/server/farmers/link";
import { getFarmerPortalData } from "@/server/farmers/portal";
import { farmerNameSchema } from "@/shared/schemas/farmers";

// Private token-protected farmer view: only returns rows where farmer_id = farmer.id.
export const GET = publicApi(async (_request, context: { params: Promise<{ token: string }> }) => {
  const { token } = await context.params;
  const farmer = await readFarmerLink(getDb(), token);
  if (!farmer) throw new AppError(404, "NOT_FOUND", "Not found.");
  const data = await getFarmerPortalData(getDb(), farmer.id);
  return Response.json(
    data,
    { headers: { "Cache-Control": "private, no-store" } },
  );
});

/** The farmer corrects their own name. The phone number and village stay with the office. */
export const PATCH = publicApi(async (request, context: { params: Promise<{ token: string }> }) => {
  const farmer = await readFarmerLink(getDb(), (await context.params).token);
  if (!farmer) throw new AppError(404, "NOT_FOUND", "Not found.");
  const input = await readBody(request, farmerNameSchema);
  await withTransaction((tx) => updateFarmer(tx, farmer.id, input, { id: null }));
  return input;
});
