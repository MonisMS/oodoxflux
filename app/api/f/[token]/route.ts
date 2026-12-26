import { publicApi } from "@/server/api";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { readFarmerLink } from "@/server/farmers/link";
import { getFarmerPortalData } from "@/server/farmers/portal";

// Private token-protected farmer view: only returns rows where farmer_id = farmer.id.
export const GET = publicApi(async (_request, context: { params: Promise<{ token: string }> }) => {
  const { token } = await context.params;
  const farmer = await readFarmerLink(getDb(), token);
  if (!farmer) throw new AppError(404, "NOT_FOUND", "Not found.");
  const data = await getFarmerPortalData(getDb(), farmer.id);
  return Response.json(
    { farmer: { fullName: farmer.fullName }, ...data },
    { headers: { "Cache-Control": "private, no-store" } },
  );
});
