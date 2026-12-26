import { requirePage } from "@/server/auth/session";
import { OFFICE } from "@/shared/roles";
import { KhataList } from "./KhataList";

export default async function KhataPage() {
  await requirePage(OFFICE);
  return <KhataList />;
}
