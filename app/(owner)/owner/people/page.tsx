import { requirePage } from "@/server/auth/session";
import { PeopleScreen } from "./PeopleScreen";

export default async function PeoplePage() {
  await requirePage(["owner"]);
  return <PeopleScreen />;
}
