import "server-only";
import { rows, sql, type Db, type Tx } from "../db";
import { AppError } from "../errors";
import { getJob } from "../jobs";
import { audit } from "../scheduling/bookings";
import type { User } from "../auth/session";
import { toPaise } from "@/shared/money";
import type { FieldCash, FieldCashInput } from "@/shared/schemas/billing";
import { countedCash, recordPayment } from "./index";

// Cash a farmer gives the operator in the field. The farmer has paid, so it counts in their account at once.
// The office still sees it as "with the operator" until the operator hands it over.

export async function listFieldCash(db: Db, bookingId: number, user: User): Promise<FieldCash[]> {
  const { cardId } = await getJob(db, bookingId, user);
  return rows<FieldCash>(
    db,
    sql`SELECT id, amount::text, to_json(collected_at) #>> '{}' AS "collectedAt", handed_over_at IS NOT NULL AS "handedOver"
        FROM field_cash fc WHERE job_card_id = ${cardId} AND ${countedCash} ORDER BY id`,
  );
}

export async function takeFieldCash(tx: Tx, bookingId: number, input: FieldCashInput, user: User, ago = 0): Promise<FieldCash[]> {
  // Two taps run one after the other.
  const [booking] = await rows<{ farmer_id: number }>(tx, sql`SELECT farmer_id FROM booking WHERE id = ${bookingId} FOR UPDATE`);
  const job = await getJob(tx, bookingId, user);
  if (job.stage === "scheduled" || job.stage === "started") throw new AppError(409, "JOB_NOT_FINISHED", "Finish the job first.");
  const [before] = await rows<{ farmerId: number; amount: string; method: string; jobCardId: number | null }>(
    tx,
    sql`SELECT p.farmer_id AS "farmerId", p.amount::text AS amount, p.method::text AS method, fc.job_card_id AS "jobCardId"
        FROM audit_log a
        JOIN payment p ON p.id = a.entity_id
        LEFT JOIN field_cash fc ON p.reference = 'FIELD CASH ' || fc.id::text
        WHERE a.action = 'payment.recorded' AND a.entity = 'payment' AND a.details->>'key' = ${input.key}`,
  );
  if (before) {
    if (
      Number(before.farmerId) !== Number(booking!.farmer_id) ||
      toPaise(before.amount) !== toPaise(input.amount) ||
      before.method !== "cash" ||
      before.jobCardId === null ||
      Number(before.jobCardId) !== Number(job.cardId)
    )
      throw new AppError(409, "IDEMPOTENCY_KEY_REUSED", "That payment key was already used for a different payment.");
    return listFieldCash(tx, bookingId, user);
  }
  const [cash] = await rows<{ id: number }>(
    tx,
    sql`INSERT INTO field_cash (job_card_id, amount, collected_by, collected_at) VALUES (${job.cardId}, ${input.amount}::numeric, ${user.id}, now() - make_interval(secs => ${ago})) RETURNING id`,
  );
  await recordPayment(tx, { farmerId: booking!.farmer_id, amount: input.amount, method: "cash", reference: `FIELD CASH ${cash!.id}`, key: input.key }, user, ago);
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
