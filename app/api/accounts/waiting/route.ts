import { api } from "@/server/api";
import { getDb } from "@/server/db";
import { accountsWaiting } from "@/server/rates/accounts";

/** The number in the menu: what the other side asked for and nobody has answered. */
export const GET = api(["owner", "operator"], async ({ user }) => ({ count: await accountsWaiting(getDb(), user) }));
