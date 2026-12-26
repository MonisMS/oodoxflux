import { requirePage } from "@/server/auth/session";
import { indiaDay } from "@/shared/dates";
import { OFFICE } from "@/shared/roles";
import { BoardScreen } from "./BoardScreen";

export default async function BoardPage({ searchParams }: PageProps<"/office/board">) {
  await requirePage(OFFICE);
  return <BoardScreen today={indiaDay(new Date())} first={(await searchParams).tab === "queue" ? "queue" : "board"} />;
}
