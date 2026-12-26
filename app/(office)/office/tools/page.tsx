import { requirePage } from "@/server/auth/session";
import { indiaDay } from "@/shared/dates";
import { OFFICE } from "@/shared/roles";
import { ToolsScreen } from "./ToolsScreen";

export default async function ToolsPage() {
  await requirePage(OFFICE);
  return <ToolsScreen today={indiaDay(new Date())} />;
}
