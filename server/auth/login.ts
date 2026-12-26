import "server-only";
import bcrypt from "bcryptjs";
import type { z } from "zod";
import { getDb, rows, sql } from "../db";
import { AppError } from "../errors";
import { ROLES, type Role } from "@/shared/roles";
import type { loginSchema } from "@/shared/schemas/auth";

const MINUTES = 15;
const TRIES_PER_PHONE = 8;
const TRIES_PER_ADDRESS = 40; // One village or venue can share an address.
// Compared when the phone is unknown, so an unknown phone takes as long as a wrong PIN.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-pin", 10);

/** Counts a try before the slow PIN check, so many tries sent at once are all counted. */
async function countTry(key: string, limit: number) {
  const [row] = await rows<{ tries: number }>(
    getDb(),
    sql`INSERT INTO login_attempt AS a (key, tries, first_at) VALUES (${key}, 1, now())
        ON CONFLICT (key) DO UPDATE SET
          tries    = CASE WHEN a.first_at < now() - make_interval(mins => ${MINUTES}) THEN 1 ELSE a.tries + 1 END,
          first_at = CASE WHEN a.first_at < now() - make_interval(mins => ${MINUTES}) THEN now() ELSE a.first_at END
        RETURNING tries`,
  );
  if (row!.tries > limit)
    throw new AppError(429, "TOO_MANY_TRIES", `Too many tries. Wait ${MINUTES} minutes, or call the office.`);
}

export async function checkLogin(input: z.infer<typeof loginSchema>, address: string) {
  await countTry(`address:${address}`, TRIES_PER_ADDRESS);
  await countTry(`phone:${input.phone}`, TRIES_PER_PHONE);
  const [user] = await rows<{ id: number; role: string; password_hash: string; is_active: boolean; session_version: number }>(
    getDb(),
    sql`SELECT id, role, password_hash, is_active, session_version FROM app_user WHERE phone = ${input.phone}`,
  );
  const matches = await bcrypt.compare(input.pin, user?.password_hash ?? DUMMY_HASH);
  if (!user || !matches || !user.is_active || !ROLES.includes(user.role as Role))
    throw new AppError(401, "BAD_LOGIN", "The phone number or PIN is not right.");
  await getDb().execute(sql`DELETE FROM login_attempt WHERE key = ${`phone:${input.phone}`}`);
  return { id: user.id, role: user.role as Role, version: user.session_version };
}
