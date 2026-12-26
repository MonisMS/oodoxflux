import { z } from "zod";
import { api, readBody, readId } from "@/server/api";
import { rows, sql, withTransaction } from "@/server/db";
import { AppError } from "@/server/errors";
import { audit } from "@/server/scheduling/bookings";
import { OFFICE } from "@/shared/roles";

const contactSchema = z.object({
  note: z.string().trim().min(2).max(200),
});

/** Log a follow-up call/contact attempt for an overdue tool checkout. */
export const POST = api<{ params: Promise<{ id: string }> }>(OFFICE, async ({ request, user, context }) => {
  const id = await readId(context.params);
  const { note } = await readBody(request, contactSchema);
  return withTransaction(async (tx) => {
    const [updated] = await rows<{ id: number }>(
      tx,
      sql`UPDATE tool_checkout
          SET last_contact_at = now(), last_contact_note = ${note}
          WHERE id = ${id} AND returned_at IS NULL
          RETURNING id`,
    );
    if (!updated) throw new AppError(404, "NOT_FOUND", "Open tool checkout not found.");
    await audit(tx, user, "tool.contacted", "tool_checkout", id, { note });
    return { ok: true };
  });
});
