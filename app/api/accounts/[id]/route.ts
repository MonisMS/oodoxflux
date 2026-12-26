import { api, readId } from "@/server/api";
import { getDb } from "@/server/db";
import { accountPage } from "@/server/rates/accounts";

export const GET = api<RouteContext<"/api/accounts/[id]">>(["owner"], async ({ context }) => accountPage(getDb(), await readId(context.params)));
