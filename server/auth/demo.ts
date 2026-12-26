import "server-only";
import { getDb, rows, sql } from "../db";
import { AppError } from "../errors";
import type { Role } from "@/shared/roles";

// One-tap logins for showing the app to judges. They are on only when DEMO_LOGIN=on, so a real office never has them.
const PHONES: Record<Role, string> = { owner: "9000000020", staff: "9000000021", operator: "9000000032" };

export const demoLoginOn = () => process.env.DEMO_LOGIN === "on";

export async function demoUser(role: Role) {
  if (!demoLoginOn()) throw new AppError(404, "NOT_FOUND", "Not found.");
  const [user] = await rows<{ id: number; version: number }>(
    getDb(),
    sql`SELECT id, session_version AS version FROM app_user WHERE phone = ${PHONES[role]} AND role = ${role}::user_role AND is_active`,
  );
  if (!user) throw new AppError(404, "NOT_FOUND", "Not found.");
  return user;
}
