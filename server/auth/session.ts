import "server-only";
import { jwtVerify, SignJWT } from "jose";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { AppError } from "../errors";
import { getDb, rows, sql } from "../db";
import { HOME, ROLES, type Role } from "@/shared/roles";

const COOKIE = "dharti_session";
const HOURS = 12;

export interface User {
  id: number;
  fullName: string;
  role: Role;
  /** Set for a farmer: every query for a farmer must filter by this. */
  farmerId: number | null;
}

function secret() {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) throw new Error("SESSION_SECRET must have at least 32 characters");
  return new TextEncoder().encode(value);
}

export async function startSession(userId: number, version: number) {
  const token = await new SignJWT({ v: version })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(userId))
    .setIssuedAt()
    .setExpirationTime(`${HOURS}h`)
    .sign(secret());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: HOURS * 3600,
  });
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
}

/** The signed-in user, or null. Reads the database each time, so a closed login stops working at once. */
export const getUser = cache(async (): Promise<User | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const key = secret();
  const payload = await jwtVerify(token, key, { algorithms: ["HS256"] }).then((r) => r.payload, () => null);
  if (!payload?.sub) return null;
  const [row] = await rows<{ id: number; full_name: string; role: string; farmer_id: number | null }>(
    getDb(),
    sql`SELECT u.id, u.full_name, u.role, fa.farmer_id
        FROM app_user u LEFT JOIN farmer_account fa ON fa.user_id = u.id
        WHERE u.id = ${Number(payload.sub)} AND u.is_active AND u.session_version = ${Number(payload.v)}`,
  );
  // The old schema also has a "partner" role. This app has no screens for it.
  if (!row || !ROLES.includes(row.role as Role)) return null;
  return { id: row.id, fullName: row.full_name, role: row.role as Role, farmerId: row.farmer_id };
});

/** For APIs and server functions: the user, or an error. */
export async function requireUser(allowed: readonly Role[]): Promise<User> {
  const user = await getUser();
  if (!user) throw new AppError(401, "SIGN_IN", "Sign in first.");
  if (!allowed.includes(user.role)) throw new AppError(403, "NOT_ALLOWED", "Your login cannot do this.");
  return user;
}

/** For pages: call it at the top of EVERY page, because a layout does not run again when moving between pages. */
export async function requirePage(allowed: readonly Role[]): Promise<User> {
  const user = await getUser();
  if (!user) redirect("/login");
  if (!allowed.includes(user.role)) redirect(HOME[user.role]);
  return user;
}
