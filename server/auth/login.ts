import "server-only";
import bcrypt from "bcryptjs";
import type { z } from "zod";
import { getDb, rows, sql, withTransaction } from "../db";
import { AppError } from "../errors";
import { ROLES, type Role } from "@/shared/roles";
import type { loginSchema, signUpSchema } from "@/shared/schemas/auth";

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

/** A new farmer picks a PIN and is in. A number we already know is refused: we cannot check who is holding the phone. */
export async function signUpFarmer(input: z.infer<typeof signUpSchema>, address: string) {
  await countTry(`signup:${address}`, TRIES_PER_ADDRESS);
  const hash = await bcrypt.hash(input.pin, 10);
  return withTransaction(async (tx) => {
    const known = await rows(
      tx,
      sql`SELECT 1 FROM farmer WHERE phone = ${input.phone} UNION ALL SELECT 1 FROM app_user WHERE phone = ${input.phone}`,
    );
    if (known.length > 0)
      throw new AppError(409, "KNOWN_PHONE", "We already have this number. Call the office for your PIN.", { phone: "errors.knownPhone" });
    const [village] = await rows(tx, sql`SELECT id FROM village WHERE id = ${input.villageId}`);
    if (!village) throw new AppError(400, "BAD_VILLAGE", "Choose your village.", { villageId: "errors.village" });
    const [farmer] = await rows<{ id: number }>(
      tx,
      sql`INSERT INTO farmer (full_name, phone, village_id, preferred_language)
          VALUES (${input.fullName}, ${input.phone}, ${input.villageId}, ${input.language}) RETURNING id`,
    );
    const [user] = await rows<{ id: number; session_version: number }>(
      tx,
      sql`INSERT INTO app_user (full_name, phone, role, password_hash)
          VALUES (${input.fullName}, ${input.phone}, 'farmer', ${hash}) RETURNING id, session_version`,
    );
    await tx.execute(sql`INSERT INTO farmer_account (user_id, farmer_id) VALUES (${user!.id}, ${farmer!.id})`);
    return { id: user!.id, role: "farmer" as Role, version: user!.session_version };
  });
}

/** The office gives a farmer a login, or a new PIN after calling them. Old sessions end at once. */
export async function giveFarmerLogin(farmerId: number, pin: string, officeUserId: number) {
  const hash = await bcrypt.hash(pin, 10);
  await withTransaction(async (tx) => {
    const [farmer] = await rows<{ full_name: string; phone: string }>(
      tx,
      sql`SELECT full_name, phone FROM farmer WHERE id = ${farmerId} FOR UPDATE`,
    );
    if (!farmer) throw new AppError(404, "NOT_FOUND", "Farmer not found.");
    const [login] = await rows<{ user_id: number }>(tx, sql`SELECT user_id FROM farmer_account WHERE farmer_id = ${farmerId}`);
    if (login) {
      await tx.execute(sql`UPDATE app_user SET password_hash = ${hash}, is_active = true,
        session_version = session_version + 1 WHERE id = ${login.user_id}`);
      await tx.execute(sql`UPDATE farmer_account SET granted_by = ${officeUserId} WHERE farmer_id = ${farmerId}`);
    } else {
      const [user] = await rows<{ id: number }>(
        tx,
        sql`INSERT INTO app_user (full_name, phone, role, password_hash)
            VALUES (${farmer.full_name}, ${farmer.phone}, 'farmer', ${hash}) RETURNING id`,
      );
      await tx.execute(
        sql`INSERT INTO farmer_account (user_id, farmer_id, granted_by) VALUES (${user!.id}, ${farmerId}, ${officeUserId})`,
      );
    }
    await tx.execute(sql`INSERT INTO audit_log (actor_id, action, entity, entity_id)
      VALUES (${officeUserId}, 'farmer.login_given', 'farmer', ${farmerId})`);
    await tx.execute(sql`DELETE FROM login_attempt WHERE key = ${`phone:${farmer.phone}`}`);
  });
}
