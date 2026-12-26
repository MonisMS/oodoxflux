import { callerAddress, publicApi, readBody } from "@/server/api";
import { signUpFarmer } from "@/server/auth/login";
import { startSession } from "@/server/auth/session";
import { HOME } from "@/shared/roles";
import { signUpSchema } from "@/shared/schemas/auth";

export const POST = publicApi(async (request) => {
  const user = await signUpFarmer(await readBody(request, signUpSchema), callerAddress(request));
  await startSession(user.id, user.version);
  return { home: HOME[user.role] };
});
