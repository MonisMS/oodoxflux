import { publicApi, readBody } from "@/server/api";
import { demoUser } from "@/server/auth/demo";
import { startSession } from "@/server/auth/session";
import { HOME } from "@/shared/roles";
import { demoLoginSchema } from "@/shared/schemas/auth";

export const POST = publicApi(async (request) => {
  const { role } = await readBody(request, demoLoginSchema);
  const user = await demoUser(role);
  await startSession(user.id, user.version);
  return { home: HOME[role] };
});
