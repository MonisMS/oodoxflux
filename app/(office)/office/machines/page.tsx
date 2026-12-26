import { requirePage } from "@/server/auth/session";
import { OFFICE } from "@/shared/roles";
import { MachinesScreen } from "./MachinesScreen";

export default async function MachinesPage() {
  await requirePage(OFFICE);
  return <MachinesScreen />;
}
