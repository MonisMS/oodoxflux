import "server-only";
import { rows, sql, type Db, type Tx } from "../db";
import { AppError } from "../errors";
import { getJob } from "../jobs";
import { audit } from "../scheduling/bookings";
import type { User } from "../auth/session";
import type { FieldCash, FieldCashInput } from "@/shared/schemas/billing";
import { recordPayment } from "./index";

// Cash a farmer gives the operator in the field. The farmer has paid, so it counts in their account at once.
// The office still sees it as "with the operator" until the operator hands it over.

export async function listFieldCash(db: Db, bookingId: number, user: User): Promise<FieldCash[]> {
  const { cardId } = await getJob(db, bookingId, user);
  return rows<FieldCash>(
    db,
    sql`SELECT id, amount::text, to_json(collected_at) #>> '{}' AS "collectedAt", handed_over_at IS NOT NULL AS "handedOver"
        FROM field_cash WHERE job_card_id = ${cardId} ORDER BY id`,
  );
}

export async function takeFieldCash(tx: Tx, bookingId: number, input: FieldCashInput, user: User): Promise<FieldCash[]> {
  // Two taps run one after the other.
  const [booking] = await rows<{ farmer_id: number }>(tx, sql`SELECT farmer_id FROM booking WHERE id = ${bookingId} FOR UPDATE`);
  const job = await getJob(tx, bookingId, user);
  if (job.stage === "scheduled" || job.stage === "started") throw new AppError(409, "JOB_NOT_FINISHED", "Finish the job first.");
  const [before] = await rows(tx, sql`SELECT 1 FROM audit_log WHERE action = 'payment.recorded' AND entity = 'payment' AND details->>'key' = ${input.key}`);
  if (!before) {
    const [cash] = await rows<{ id: number }>(
      tx,
      sql`INSERT INTO field_cash (job_card_id, amount, collected_by) VALUES (${job.cardId}, ${input.amount}::numeric, ${user.id}) RETURNING id`,
    );
    await recordPayment(tx, { farmerId: booking!.farmer_id, amount: input.amount, method: "cash", reference: `FIELD CASH ${cash!.id}`, key: input.key }, user);
  }
  return listFieldCash(tx, bookingId, user);
}

/** The operator gave the cash to the office. */
export async function handOverCash(tx: Tx, id: number, user: User): Promise<void> {
  const [cash] = await rows<{ handed_over_at: string | null }>(tx, sql`SELECT handed_over_at FROM field_cash WHERE id = ${id} FOR UPDATE`);
  if (!cash) throw new AppError(404, "NOT_FOUND", "Not found.");
  if (cash.handed_over_at) return;
  await tx.execute(sql`UPDATE field_cash SET handed_over_at = now(), handed_over_to = ${user.id} WHERE id = ${id}`);
  await audit(tx, user, "field_cash.handed_over", "field_cash", id, {});
}
