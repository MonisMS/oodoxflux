import { callerAddress, publicApi, readBody } from "@/server/api";
import { checkLogin } from "@/server/auth/login";
import { startSession } from "@/server/auth/session";
import { HOME } from "@/shared/roles";
import { loginSchema } from "@/shared/schemas/auth";

export const POST = publicApi(async (request) => {
  const user = await checkLogin(await readBody(request, loginSchema), callerAddress(request));
  await startSession(user.id, user.version);
  return { home: HOME[user.role] };
});
