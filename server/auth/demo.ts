import "server-only";
import { getDb, rows, sql } from "../db";
import { AppError } from "../errors";
import { farmerPath } from "../farmers/link";
import type { Role } from "@/shared/roles";

// One-tap logins for showing the app to judges. They are on only when DEMO_LOGIN=on, so a real office never has them.
const PHONES: Record<Role, string> = { owner: "9000000020", staff: "9000000021", operator: "9000000032" };

export const demoLoginOn = () => process.env.DEMO_LOGIN === "on";

export async function demoUser(role: Role) {
  if (!demoLoginOn()) throw new AppError(404, "NOT_FOUND", "Not found.");
  if (role === "operator") {
    // The operator with something to show: a job that is running, or else the nearest one.
    const [busy] = await rows<{ id: number; version: number }>(
      getDb(),
      sql`SELECT u.id, u.session_version AS version
          FROM operator_schedule s JOIN booking b ON b.id = s.booking_id JOIN app_user u ON u.id = s.operator_id
          LEFT JOIN job_card jc ON jc.booking_id = b.id
          WHERE u.role = 'operator' AND u.is_active AND NOT s.is_cancelled AND s.kind = 'job'
            AND ((jc.id IS NOT NULL AND jc.ended_at IS NULL) OR (b.status = 'scheduled' AND jc.id IS NULL))
          ORDER BY jc.id IS NULL, abs(extract(epoch FROM s.starts_at - now())), s.id LIMIT 1`,
    );
    if (busy) return busy;
  }
  const [user] = await rows<{ id: number; version: number }>(
    getDb(),
    sql`SELECT id, session_version AS version FROM app_user WHERE phone = ${PHONES[role]} AND role = ${role}::user_role AND is_active`,
  );
  if (!user) throw new AppError(404, "NOT_FOUND", "Not found.");
  return user;
}

/** A farmer of the demo data, best with a coming job and bills. Never a real farmer: anybody can press the demo button. */
export async function demoFarmerPage(): Promise<string> {
  if (!demoLoginOn()) throw new AppError(404, "NOT_FOUND", "Not found.");
  const [farmer] = await rows<{ id: number; version: number }>(
    getDb(),
    sql`SELECT f.id, f.link_version AS version
        FROM farmer f
        WHERE f.phone LIKE '70000%'
        ORDER BY
          EXISTS (SELECT 1 FROM booking b WHERE b.farmer_id = f.id AND b.status IN ('in_progress', 'scheduled', 'queued')) DESC,
          EXISTS (SELECT 1 FROM invoice i WHERE i.farmer_id = f.id AND NOT i.is_void) DESC,
          EXISTS (SELECT 1 FROM booking b WHERE b.farmer_id = f.id AND b.status <> 'cancelled') DESC,
          f.id ASC
        LIMIT 1`,
  );
  if (!farmer) throw new AppError(404, "NOT_FOUND", "Not found.");
  return farmerPath(farmer.id, farmer.version);
}
