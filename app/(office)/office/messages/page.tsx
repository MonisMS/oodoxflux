import { MessageList } from "./MessageList";
import { requirePage } from "@/server/auth/session";
import { OFFICE } from "@/shared/roles";

export default async function MessagesPage() {
  await requirePage(OFFICE);
  return <MessageList />;
}
