import { api } from "@/server/api";
import { withTransaction } from "@/server/db";
import { tellAccount } from "@/server/rates/accounts";

/** An operator asks for the pay that is due to them. */
export const POST = api(["operator"], async ({ user }) => {
  await withTransaction((tx) => tellAccount(tx, user.id, "operatorAsks", user));
});
