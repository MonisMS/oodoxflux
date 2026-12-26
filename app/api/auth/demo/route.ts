import { publicApi, readBody } from "@/server/api";
import { demoFarmerPage, demoUser } from "@/server/auth/demo";
import { startSession } from "@/server/auth/session";
import { HOME } from "@/shared/roles";
import { demoLoginSchema } from "@/shared/schemas/auth";

export const POST = publicApi(async (request) => {
  const { role } = await readBody(request, demoLoginSchema);
  if (role === "farmer") return { home: await demoFarmerPage() };
  const user = await demoUser(role);
  await startSession(user.id, user.version);
  return { home: HOME[role] };
});
