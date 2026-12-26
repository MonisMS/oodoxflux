import { getDb } from "@/server/db";
import { listPublicQueue } from "@/server/requests/public-queue";
import { PublicQueueScreen } from "./PublicQueueScreen";

export const dynamic = "force-dynamic";

// Public: no login. Never show names, phones, area or money here.
export default async function QueuePage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string }>;
}) {
  const { filter } = await searchParams;
  const data = await listPublicQueue(getDb(), filter);
  return <PublicQueueScreen initialData={data} />;
}
