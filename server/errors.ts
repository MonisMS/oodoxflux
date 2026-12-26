import type { MachineReason } from "@/shared/schemas/board";

/** An error the user should see. Throw it anywhere in the server code. */
export class AppError extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 429 | 502 | 503,
    public code: string,
    message: string,
    public fields: Record<string, string> = {},
    public reasons: MachineReason[] = [],
  ) {
    super(message);
  }
}

interface PgError {
  code?: string;
  constraint?: string;
}

/** The database's own error, which Drizzle wraps. */
export function pgError(error: unknown): PgError | null {
  for (let e = error as { cause?: unknown; code?: unknown; severity?: unknown } | undefined; e; e = e.cause as typeof e) {
    if (typeof e.code === "string" && "severity" in e) return e as PgError;
  }
  return null;
}

/** Turns a broken database rule into a message, so a clash is never shown as a crash. */
export function toAppError(error: unknown): AppError | null {
  if (error instanceof AppError) return error;
  const pg = pgError(error);
  if (!pg) return null;
  if (pg.constraint === "machine_no_double_booking")
    return new AppError(409, "SLOT_NOT_FREE", "That machine was just booked. Choose another time or machine.");
  if (pg.constraint === "operator_no_double_booking")
    return new AppError(409, "OPERATOR_NOT_FREE", "That operator is busy or on leave at this time.");
  if (pg.constraint === "machine_within_service_hours")
    return new AppError(409, "SERVICE_DUE", "That machine needs its service first. Choose another machine.");
  if (pg.constraint === "meter_within_elapsed_time")
    return new AppError(400, "METER_TOO_HIGH", "That reading is too high for the time worked. Check the meter.", { meterEnd: "Check the reading" });
  if (pg.constraint === "payment_upi_reference_key")
    return new AppError(409, "UPI_ALREADY_SAVED", "A payment with this UPI reference is already saved.");
  if (pg.code === "23505" || pg.code === "23P01")
    return new AppError(409, "ALREADY_EXISTS", "This is already saved. Refresh and check.");
  if (pg.code === "40001" || pg.code === "40P01")
    return new AppError(409, "TRY_AGAIN", "Someone else changed this at the same moment. Try again.");
  if (pg.code === "23514" || pg.code === "23502" || pg.code === "23503")
    return new AppError(400, "RULE_BROKEN", "That is not allowed. Check the details and try again.");
  return null;
}
