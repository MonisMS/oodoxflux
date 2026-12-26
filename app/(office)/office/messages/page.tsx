import { requirePage } from "@/server/auth/session";
import { OFFICE } from "@/shared/roles";
import { getDb, rows, sql } from "@/server/db";
import { pendingMessages } from "@/server/messages/pending";
import { Delivery } from "./Delivery";
import { MessageList } from "./MessageList";

export default async function MessagesPage() {
  await requirePage(OFFICE);
  const db = getDb();
  // "Waiting" counts what the list shows, so messages that are out of date are left out of both.
  const [[counts], waiting] = await Promise.all([
    rows<{ sent: number; failed: number; latest: string | null }>(
      db,
      sql`SELECT count(*) FILTER (WHERE status = 'sent')::int AS sent,
                 count(*) FILTER (WHERE status = 'failed')::int AS failed,
                 to_json(max(sent_at)) #>> '{}' AS latest FROM notification_outbox`,
    ),
    pendingMessages(db),
  ]);
  return (
    <div className="grid gap-8">
      <Delivery summary={{ ...counts!, queued: waiting.length }} />
      <MessageList />
    </div>
  );
}
