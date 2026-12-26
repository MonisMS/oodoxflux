import { api } from "@/server/api";
import { getDb } from "@/server/db";
import { operatorAccounts } from "@/server/rates/accounts";

export const GET = api(["owner"], () => operatorAccounts(getDb()));
