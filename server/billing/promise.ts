import "server-only";
import { rows, sql, type Tx } from "../db";
import { AppError } from "../errors";
import { dropBillReminder } from "../reminders";
import { audit, type Actor } from "../scheduling/bookings";
import { indiaDay } from "@/shared/dates";
import type { PromiseInput } from "@/shared/schemas/billing";
import { PROMISED, UNPROMISED } from "./promised-day";

/** Keeps the day a farmer said they will pay what they owe now, or takes it back. Nothing is asked of them before that day. */
export async function savePromise(tx: Tx, farmerId: number, input: PromiseInput, user: Actor): Promise<void> {
  // A payment being saved now finishes first, and is then counted.
  const [found] = await rows<{ id: number }>(tx, sql`SELECT id FROM farmer WHERE id = ${farmerId} FOR UPDATE`);
  if (!found) throw new AppError(404, "NOT_FOUND", "Not found.");
  if (input.day === null) return audit(tx, user, UNPROMISED, "farmer", farmerId, {});
  const today = indiaDay(new Date());
  if (input.day < today || input.day > indiaDay(Date.parse(today) + 366 * 86_400_000))
    throw new AppError(400, "BAD_PROMISE_DAY", "Choose a day from today, up to one year ahead.", { day: "khata.promise.badDay" });
  const [owes] = await rows<{ billed: string }>(tx, sql`SELECT total_billed::text AS billed FROM farmer_balance WHERE farmer_id = ${farmerId} AND balance_due > 0`);
  if (!owes) throw new AppError(409, "NOTHING_DUE", "There is nothing to pay.");
  await audit(tx, user, PROMISED, "farmer", farmerId, { day: input.day, billed: owes.billed });
  await dropBillReminder(tx, farmerId);
}
