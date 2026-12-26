import "server-only";
import bcrypt from "bcryptjs";
import type { z } from "zod";
import { getDb, rows, sql } from "../db";
import { AppError } from "../errors";
import { ROLES, type Role } from "@/shared/roles";
import type { loginSchema } from "@/shared/schemas/auth";

const MINUTES = 15;
const TRIES_PER_PHONE_ADDRESS = 8;
const TRIES_PER_PHONE = 24;
const TRIES_PER_ADDRESS = 40; // One village or venue can share an address.
// Compared when the phone is unknown, so an unknown phone takes as long as a wrong PIN.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-pin", 10);

async function countFailure(key: string) {
  await getDb().execute(
    sql`INSERT INTO login_attempt AS a (key, tries, first_at) VALUES (${key}, 1, now())
        ON CONFLICT (key) DO UPDATE SET
          tries    = CASE WHEN a.first_at < now() - make_interval(mins => ${MINUTES}) THEN 1 ELSE a.tries + 1 END,
          first_at = CASE WHEN a.first_at < now() - make_interval(mins => ${MINUTES}) THEN now() ELSE a.first_at END`,
  );
}

export async function checkLogin(input: z.infer<typeof loginSchema>, address: string) {
  const addressKey = `address:${address}`;
  const phoneAddressKey = `phone:${input.phone}:${address}`;
  const phoneKey = `phone:${input.phone}`;

  await getDb().execute(sql`DELETE FROM login_attempt WHERE first_at < now() - interval '1 hour'`);
  const active = await rows<{ key: string; tries: number }>(
    getDb(),
    sql`SELECT key, tries FROM login_attempt
        WHERE key IN (${addressKey}, ${phoneAddressKey}, ${phoneKey})
          AND first_at >= now() - make_interval(mins => ${MINUTES})`,
  );
  const triesFor = (key: string) => active.find((row) => row.key === key)?.tries ?? 0;
  if (
    triesFor(addressKey) >= TRIES_PER_ADDRESS ||
    triesFor(phoneAddressKey) >= TRIES_PER_PHONE_ADDRESS ||
    triesFor(phoneKey) >= TRIES_PER_PHONE
  )
    throw new AppError(429, "TOO_MANY_TRIES", `Too many tries. Wait ${MINUTES} minutes, or call the office.`);

  const [user] = await rows<{ id: number; role: string; password_hash: string; is_active: boolean; session_version: number }>(
    getDb(),
    sql`SELECT id, role, password_hash, is_active, session_version FROM app_user WHERE phone = ${input.phone}`,
  );
  const matches = await bcrypt.compare(input.pin, user?.password_hash ?? DUMMY_HASH);
  if (!user || !matches || !user.is_active || !ROLES.includes(user.role as Role)) {
    await countFailure(addressKey);
    await countFailure(phoneAddressKey);
    await countFailure(phoneKey);
    throw new AppError(401, "BAD_LOGIN", "The phone number or PIN is not right.");
  }
  await getDb().execute(sql`DELETE FROM login_attempt WHERE key = ${phoneAddressKey}`);
  return { id: user.id, role: user.role as Role, version: user.session_version };
}
