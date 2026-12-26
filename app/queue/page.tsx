import { getDb } from "@/server/db";
import { listPublicQueue } from "@/server/requests/public-queue";
import { PublicQueueScreen } from "./PublicQueueScreen";

export const dynamic = "force-dynamic";

// Public: no login. Never show names, phones, area or money here.
export default async function QueuePage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string | string[]; find?: string | string[] }>;
}) {
  const { filter, find } = await searchParams;
  const data = await listPublicQueue(getDb(), typeof filter === "string" ? filter : undefined);
  return <PublicQueueScreen initialData={data} initialFind={typeof find === "string" ? find.slice(0, 40) : ""} />;
}
