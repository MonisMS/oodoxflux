import { requirePage } from "@/server/auth/session";
import { RatesScreen } from "./RatesScreen";

export default async function RatesPage() {
  await requirePage(["owner"]);
  return <RatesScreen />;
}
