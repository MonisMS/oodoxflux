export interface PgErrorInfo {
  code?: string;
  constraint?: string;
}

const MAX_CAUSE_DEPTH = 4;

/** Walks an error and up to 3 nested `.cause` wrappers to extract a PostgreSQL error code/constraint. */
export function getPgError(error: unknown): PgErrorInfo | null {
  let current: unknown = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && current && typeof current === "object"; depth++) {
    const candidate = current as { code?: unknown; constraint?: unknown; cause?: unknown };
    if (typeof candidate.code === "string") {
      return {
        code: candidate.code,
        constraint: typeof candidate.constraint === "string" ? candidate.constraint : undefined,
      };
    }
    current = candidate.cause;
  }
  return null;
}

/** Returns true when `error` (or its wrapped `.cause`) is a PostgreSQL `23505` unique violation. */
export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  const pg = getPgError(error);
  if (!pg || pg.code !== "23505") return false;
  return constraint === undefined || pg.constraint === constraint;
}
