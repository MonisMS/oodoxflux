import { api, readBody, readId } from "@/server/api";
import { giveFarmerLogin } from "@/server/auth/login";
import { OFFICE } from "@/shared/roles";
import { giveLoginSchema } from "@/shared/schemas/auth";

export const POST = api<RouteContext<"/api/farmers/[id]/login">>(OFFICE, async ({ request, user, context }) => {
  const { pin } = await readBody(request, giveLoginSchema);
  await giveFarmerLogin(await readId(context.params), pin, user.id);
});
