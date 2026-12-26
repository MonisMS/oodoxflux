import { publicApi } from "@/server/api";
import { endSession } from "@/server/auth/session";

export const POST = publicApi(async () => {
  await endSession();
});
