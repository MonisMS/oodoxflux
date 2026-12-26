import { api, readId } from "@/server/api";
import { farmerKhata } from "@/server/billing";
import { getDb } from "@/server/db";
import { OFFICE } from "@/shared/roles";

export const GET = api<RouteContext<"/api/khata/[farmerId]">>(OFFICE, async ({ context }) => farmerKhata(getDb(), await readId(context.params, "farmerId")));
