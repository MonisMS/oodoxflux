import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { AppError } from "../errors";

const hash = (text: string) => createHash("sha256").update(text).digest();

/** Exotel cannot log in, so its addresses end with ?token=. Without PHONE_LINE_SECRET set, the phone line is off. */
export function isPhoneSecret(given: string) {
  const secret = process.env.PHONE_LINE_SECRET;
  return secret !== undefined && secret.length >= 16 && timingSafeEqual(hash(given), hash(secret));
}
export function checkPhoneSecret(request: Request) {
  const given = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? new URL(request.url).searchParams.get("token") ?? "";
  if (!isPhoneSecret(given)) throw new AppError(401, "SIGN_IN", "Please sign in.");
}
