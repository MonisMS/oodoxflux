import { requirePage } from "@/server/auth/session";
import { MyAccount } from "./MyAccount";

export default async function MyAccountPage() {
  await requirePage(["operator"]);
  return <MyAccount />;
}
