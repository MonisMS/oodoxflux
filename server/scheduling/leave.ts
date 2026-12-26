import "server-only";
import { rows, sql, type Tx } from "../db";
import { AppError } from "../errors";
import type { Leave } from "@/shared/schemas/bookings";
import { audit, freeSlot, lockOpenBooking, placeInSlot, tellScheduled, type Actor } from "./bookings";
import { lockSchedule } from "./calendar";

/**
 * Saves an operator's leave. It refuses when they have jobs then, unless `reassign` is set: each job then keeps its
 * time and machines and goes to another free operator. If one job has nobody, nothing is saved.
 */
export async function addLeave(tx: Tx, operatorId: number, input: Leave, actor: Actor) {
  await lockSchedule(tx);
  const [operator] = await rows<{ full_name: string }>(
    tx,
    sql`SELECT full_name FROM app_user WHERE id = ${operatorId} AND role = 'operator' AND is_active`,
  );
  if (!operator) throw new AppError(404, "NOT_FOUND", "That operator does not exist.");
  const jobs = await rows<{ booking_id: number; starts_at: string; hours: number; machine_ids: number[] }>(
    tx,
    sql`SELECT os.booking_id, min(ms.starts_at + make_interval(mins => ms.travel_minutes::int)) AS starts_at,
               min(schedule_work_hours(ms.starts_at, ms.ends_at, ms.travel_minutes))::float8 AS hours,
               array_agg(ms.machine_id) AS machine_ids
        FROM operator_schedule os
        JOIN booking b ON b.id = os.booking_id
        JOIN machine_schedule ms ON ms.booking_id = os.booking_id AND NOT ms.is_cancelled
        WHERE os.operator_id = ${operatorId} AND os.kind = 'job' AND NOT os.is_cancelled
          AND b.status = 'scheduled' AND NOT EXISTS (SELECT 1 FROM job_card jc WHERE jc.booking_id = b.id)
          AND os.starts_at < ${input.to}::timestamptz AND os.ends_at > ${input.from}::timestamptz
        GROUP BY os.booking_id ORDER BY 2`,
  );
  if (jobs.length > 0 && !input.reassign)
    throw new AppError(
      409,
      "OPERATOR_HAS_JOBS",
      `${operator.full_name} has ${jobs.length} job(s) then (${jobs.map((j) => `#${j.booking_id}`).join(", ")}). Give them to other operators, or re-plan first.`,
    );

  // Free the jobs and save the leave first, so the search below cannot pick this operator again.
  const bookings = [];
  for (const job of jobs) {
    bookings.push({ ...job, booking: await lockOpenBooking(tx, job.booking_id) });
    await freeSlot(tx, job.booking_id);
  }
  // A job already done or running today stays on the calendar, so the leave starts after it.
  let from = new Date(input.from).toISOString();
  const untilMs = Date.parse(input.to);
  const left = await rows<{ kind: string; status: string | null; booking_id: number | null; ends_at: string }>(
    tx,
    sql`SELECT s.kind, b.status, s.booking_id, s.ends_at
        FROM operator_schedule s LEFT JOIN booking b ON b.id = s.booking_id
        WHERE s.operator_id = ${operatorId} AND NOT s.is_cancelled
          AND s.starts_at < ${input.to}::timestamptz AND s.ends_at > ${input.from}::timestamptz
        ORDER BY s.ends_at`,
  );
  for (const block of left) {
    if (block.status === "completed") {
      if (Date.parse(block.ends_at) > Date.parse(from)) from = new Date(block.ends_at).toISOString();
    } else if (block.status === "in_progress" || block.booking_id !== null) {
      throw new AppError(409, "JOB_IN_PROGRESS", `Job #${block.booking_id} is running then. Finish that job first.`);
    } else {
      throw new AppError(409, "ALREADY_BLOCKED", "This operator already has leave then.");
    }
  }
  if (Date.parse(from) >= untilMs)
    throw new AppError(409, "ALREADY_BLOCKED", "There is nothing left to block in that time.");
  const [leave] = await rows<{ id: number }>(
    tx,
    sql`INSERT INTO operator_schedule (operator_id, kind, starts_at, ends_at, note)
        VALUES (${operatorId}, 'leave', ${from}, ${input.to}, ${input.note ?? null}) RETURNING id`,
  );
  const reassigned: { bookingId: number; operatorId: number }[] = [];
  for (const { booking, starts_at, hours, machine_ids } of bookings) {
    const placed = await placeInSlot(
      tx,
      { bookingId: booking.id, serviceId: booking.service_id, serviceCode: booking.service_code, villageId: booking.village_id, crop: booking.crop },
      { startsAt: new Date(starts_at).toISOString(), hours, machineIds: machine_ids },
    ).catch((error: unknown) => {
      if (error instanceof AppError && (error.code === "SLOT_NOT_FREE" || error.code === "OPERATOR_NOT_FREE"))
        throw new AppError(409, "NO_OTHER_OPERATOR", `Nobody else can take booking #${booking.id}, so the leave was not saved. Re-plan that job first.`);
      throw error;
    });
    reassigned.push({ bookingId: booking.id, operatorId: placed.operatorId! });
    // The farmer's message names the operator, so they hear about the new one.
    await tellScheduled(tx, booking.id);
  }
  await audit(tx, actor, "operator.leave", "app_user", operatorId, { ...input, reassigned });
  return { leaveId: leave!.id, reassigned };
}
