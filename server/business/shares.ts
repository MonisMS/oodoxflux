import "server-only";
import { rows, sql, type Db, type Tx } from "../db";
import { AppError } from "../errors";
import { appUrl } from "../farmers/link";
import { audit, type Actor } from "../scheduling/bookings";
import type { Share } from "@/shared/schemas/business";

// A link with the owner's numbers, without a login. The token is random, so it cannot be guessed, and it is checked on every view.

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const shareRow = sql`token, to_json(created_at) #>> '{}' AS "createdAt", to_json(expires_at) #>> '{}' AS "expiresAt"`;
const withUrl = (row: Omit<Share, "url">): Share => ({ ...row, url: `${appUrl()}/share/${row.token}` });

/** Links that still open. */
export const listShares = async (db: Db): Promise<Share[]> =>
  (await rows<Omit<Share, "url">>(db, sql`SELECT ${shareRow} FROM report_share WHERE report = 'owner_summary' AND expires_at > now() ORDER BY created_at DESC`)).map(withUrl);

export async function createShare(tx: Tx, days: number, actor: Actor): Promise<Share> {
  const [row] = await rows<Omit<Share, "url">>(
    tx,
    sql`INSERT INTO report_share (report, created_by, expires_at) VALUES ('owner_summary', ${actor.id}, now() + make_interval(days => ${days}::int)) RETURNING ${shareRow}`,
  );
  await audit(tx, actor, "share.created", "report_share", actor.id, { days, ends: row!.token.slice(-4) });
  return withUrl(row!);
}

/** The link stops at once. */
export async function stopShare(tx: Tx, token: string, actor: Actor): Promise<void> {
  if (!UUID.test(token)) throw new AppError(404, "NOT_FOUND", "Not found.");
  const gone = await rows(tx, sql`DELETE FROM report_share WHERE token = ${token}::uuid RETURNING 1`);
  if (gone.length > 0) await audit(tx, actor, "share.stopped", "report_share", actor.id, { ends: token.slice(-4) });
}

export async function shareIsOpen(db: Db, token: string): Promise<boolean> {
  if (!UUID.test(token)) return false;
  return (await rows(db, sql`SELECT 1 FROM report_share WHERE token = ${token}::uuid AND report = 'owner_summary' AND expires_at > now()`)).length > 0;
}
