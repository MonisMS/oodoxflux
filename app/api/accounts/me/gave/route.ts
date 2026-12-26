import { api } from "@/server/api";
import { withTransaction } from "@/server/db";
import { tellAccount } from "@/server/rates/accounts";

/** An operator says they gave the money. The account changes only when the owner has received it. */
export const POST = api(["operator"], async ({ user }) => {
  await withTransaction((tx) => tellAccount(tx, user.id, "operatorGave", user));
});
