import "server-only";
import type { z } from "zod";
import { AppError, toAppError } from "./errors";
import { requireUser, type User } from "./auth/session";
import type { Role } from "@/shared/roles";

function failure(error: unknown): Response {
  const known = toAppError(error);
  if (!known) console.error(error);
  const { status, code, message, fields, reasons } =
    known ?? { status: 500, code: "SERVER_ERROR", message: "Something went wrong. Try again.", fields: {}, reasons: [] };
  return Response.json({ error: { code, message, fields, ...(reasons.length > 0 && { reasons }) } }, { status });
}

async function respond(work: () => Promise<unknown>): Promise<Response> {
  try {
    const result = await work();
    return result instanceof Response
      ? result
      : Response.json(result ?? { ok: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return failure(error);
  }
}

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** Same-origin Origin / Sec-Fetch-Site check on mutating API calls (defense-in-depth over SameSite=Lax). */
function checkSameOrigin(request: Request): void {
  if (!MUTATING.has(request.method.toUpperCase())) return;
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "same-site" && fetchSite !== "none") {
    throw new AppError(403, "NOT_ALLOWED", "Cross-site request blocked.");
  }
  const origin = request.headers.get("origin");
  if (!origin) return;
  const trustForwarded = Boolean(process.env.VERCEL || process.env.TRUST_PROXY === "1");
  const rawExpectedHost = (
    (trustForwarded ? request.headers.get("x-forwarded-host") : null)
    ?? request.headers.get("host")
    ?? new URL(request.url).host
  ).split(",")[0]!.trim();
  try {
    const originUrl = new URL(origin);
    const expectedHost = new URL(`${originUrl.protocol}//${rawExpectedHost}`).host;
    if (originUrl.host !== expectedHost) {
      throw new AppError(403, "NOT_ALLOWED", "Cross-site request blocked.");
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(403, "NOT_ALLOWED", "Invalid request origin.");
  }
}

/** An API anyone may call: login, the public queue and a farmer's private link only. */
export const publicApi =
  <C>(work: (request: Request, context: C) => Promise<unknown>) =>
  (request: Request, context: C) =>
    respond(async () => {
      checkSameOrigin(request);
      return work(request, context);
    });

/**
 * An API for some logins. Return plain data; throw AppError for a message.
 * This checks the role. Check yourself that the record belongs to this operator.
 */
export const api =
  <C>(allowed: readonly Role[], work: (args: { request: Request; user: User; context: C }) => Promise<unknown>) =>
  (request: Request, context: C) =>
    respond(async () => {
      checkSameOrigin(request);
      return work({ request, context, user: await requireUser(allowed) });
    });

function check<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) fields[issue.path.join(".")] ??= issue.message;
  throw new AppError(400, "CHECK_FORM", "Check the form and try again.", fields);
}

/** Reads and checks a JSON body. */
export const readBody = async <S extends z.ZodType>(request: Request, schema: S): Promise<z.infer<S>> =>
  check(schema, await request.json().catch(() => null));

/** Reads and checks what follows the ? in the address. */
export const readQuery = <S extends z.ZodType>(request: Request, schema: S): z.infer<S> =>
  check(schema, Object.fromEntries(new URL(request.url).searchParams));

/** The id in the address, such as /api/jobs/12. */
export async function readId(params: Promise<Record<string, string | string[] | undefined>>, name = "id"): Promise<number> {
  const id = Number((await params)[name]);
  if (!Number.isSafeInteger(id) || id <= 0) throw new AppError(404, "NOT_FOUND", "Not found.");
  return id;
}

const LONGEST_WAIT = 14 * 24 * 3600;

/**
 * Seconds since the operator really did this. A phone without signal keeps the work and sends it later, and operators
 * are paid by the clock, so the job needs the time of the tap. It counts seconds, so a phone with a wrong clock is fine.
 */
export function doneAgo(request: Request): number {
  const seconds = Math.floor(Number(request.headers.get("x-done-ago")));
  return seconds > 0 ? Math.min(seconds, LONGEST_WAIT) : 0;
}

/** Where the request came from, for counting wrong PINs. Vercel sets these headers; opt in via TRUST_PROXY=1 elsewhere. */
export function callerAddress(request: Request): string {
  if (process.env.VERCEL) {
    const vercelForwarded = request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
    if (vercelForwarded) return vercelForwarded;
  }
  if (process.env.VERCEL || process.env.TRUST_PROXY === "1") {
    const realIp = request.headers.get("x-real-ip")?.trim();
    if (realIp) return realIp;
    const forwarded = request.headers
      .get("x-forwarded-for")
      ?.split(",")
      .map((part) => part.trim())
      .filter(Boolean)
      .pop();
    if (forwarded) return forwarded;
  }
  return "local";
}
