import { requirePage } from "@/server/auth/session";
import { indiaDay } from "@/shared/dates";
import { OFFICE } from "@/shared/roles";
import { BoardScreen } from "./BoardScreen";

export default async function BoardPage({searchParams}: {searchParams: Promise<{view?: string}>}) {
  await requirePage(OFFICE);
  return <BoardScreen initialQueue={(await searchParams).view==="queue"} today={indiaDay(new Date())} />;
}
