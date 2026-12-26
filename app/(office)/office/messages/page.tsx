import { requirePage } from "@/server/auth/session";
import { OFFICE } from "@/shared/roles";
import { getDb, rows, sql } from "@/server/db";
import { Delivery } from "./Delivery";

export default async function MessagesPage() {
  await requirePage(OFFICE);
  const [summary] = await rows<{ sent: number; queued: number; failed: number; latest: string | null }>(
    getDb(),
    sql`
    SELECT count(*) FILTER (WHERE status='sent') AS sent,
      count(*) FILTER (WHERE status='queued') AS queued,
      count(*) FILTER (WHERE status='failed') AS failed,
      to_json(max(sent_at)) #>> '{}' AS latest FROM notification_outbox`,
  );
  return <Delivery summary={summary} />;
}
