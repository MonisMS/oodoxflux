import { z } from "zod";
import { api, readId, readQuery } from "@/server/api";
import { rows, sql, withTransaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { OFFICE } from "@/shared/roles";
import { pendingMessages } from "@/server/messages/pending";

const sentSchema = z.object({ by: z.enum(["whatsapp", "sms"]).default("whatsapp") });

export const POST = api<RouteContext<"/api/messages/[id]/sent">>(OFFICE, async ({ context, request }) => {
  const { by } = readQuery(request, sentSchema);
  const id = await readId(context.params);
  return withTransaction(async (tx) => {
    const [message] = await rows<{ status: string }>(tx,
      sql`SELECT status FROM notification_outbox WHERE id = ${id} AND channel IN ('sms', 'whatsapp') FOR UPDATE`);
    if (!message) throw new AppError(404, "NOT_FOUND", "Message not found.");
    if (message.status === "sent") return { ok: true };
    const [pending] = await pendingMessages(tx, id);
    if (!pending) throw new AppError(409, "MESSAGE_NOT_QUEUED", "Refresh the message list.");
    await tx.execute(sql`UPDATE notification_outbox SET status = 'sent', sent_at = now(),
      body = ${by === "sms" ? pending.sms : pending.body}, channel = ${by}::outbox_channel WHERE id = ${id}`);
    return { ok: true };
  });
});
