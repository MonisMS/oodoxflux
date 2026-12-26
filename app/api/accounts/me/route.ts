import { api } from "@/server/api";
import { getDb } from "@/server/db";
import { accountPage } from "@/server/rates/accounts";

/** An operator sees their own account only. */
export const GET = api(["operator"], ({ user }) => accountPage(getDb(), user.id));
