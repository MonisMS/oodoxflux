import { requirePage } from "@/server/auth/session";
import { AccountsScreen } from "./AccountsScreen";

export default async function AccountsPage() {
  await requirePage(["owner"]);
  return <AccountsScreen />;
}
