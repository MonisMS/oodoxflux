import { api, readId } from "@/server/api";
import { rows, sql, withTransaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { OFFICE } from "@/shared/roles";
import { pendingMessages } from "@/server/messages/pending";

export const POST = api<RouteContext<"/api/messages/[id]/sent">>(OFFICE, async ({ context }) => {
  const id = await readId(context.params);
  return withTransaction(async (tx) => {
    const [message] = await rows<{ status: string }>(tx,
      sql`SELECT status FROM notification_outbox WHERE id = ${id} AND channel IN ('sms', 'whatsapp') FOR UPDATE`);
    if (!message) throw new AppError(404, "NOT_FOUND", "Message not found.");
    if (message.status === "sent") return { ok: true };
    const [pending] = await pendingMessages(tx, id);
    if (!pending) throw new AppError(409, "MESSAGE_NOT_QUEUED", "Refresh the message list.");
    await tx.execute(sql`UPDATE notification_outbox SET status = 'sent', sent_at = now(),
      body = ${pending.body}, channel = 'whatsapp' WHERE id = ${id}`);
    return { ok: true };
  });
});
