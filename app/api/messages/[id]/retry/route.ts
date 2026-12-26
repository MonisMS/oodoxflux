import { api, readId } from "@/server/api";
import { rows, sql, withTransaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { OFFICE } from "@/shared/roles";

/** Moves a failed message back to queued so staff can resend it. */
export const POST = api<{ params: Promise<{ id: string }> }>(OFFICE, async ({ context }) => {
  const id = await readId(context.params);
  return withTransaction(async (tx) => {
    const [updated] = await rows<{ id: number }>(
      tx,
      sql`UPDATE notification_outbox SET status = 'queued', sent_at = NULL WHERE id = ${id} AND status = 'failed' RETURNING id`,
    );
    if (!updated) throw new AppError(404, "NOT_FOUND", "Failed message not found.");
    return { ok: true };
  });
});
