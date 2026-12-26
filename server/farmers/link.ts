import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { rows, sql, type Db } from "../db";

// Farmers have no login. Every message carries a private link that opens only that farmer's bookings and bills.
// The link names the farmer and is signed, so changing the number in it does not open another farmer.
// Adding 1 to farmer.link_version stops every link sent before, for example when a phone changes hands.

function sign(farmerId: number, version: number): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET must have at least 32 characters");
  return createHmac("sha256", secret).update(`farmer-link:${farmerId}:${version}`).digest("base64url").slice(0, 22);
}

/** The app's own address, for links inside messages. */
export function appUrl(): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  // A preview has its own database and secret, so its links must open the preview.
  const vercel = process.env.VERCEL_ENV === "preview" ? process.env.VERCEL_BRANCH_URL : process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return vercel ? `https://${vercel}` : "http://localhost:3000";
}

/** The same page without the site's address, for links inside the app. */
export const farmerPath = (farmerId: number, version: number) => `/f/${farmerId}-${version}-${sign(farmerId, version)}`;
export const farmerLink = (farmerId: number, version: number) => appUrl() + farmerPath(farmerId, version);

/** The farmer a link belongs to, or null. Filter every query on that page by this id. */
export async function readFarmerLink(db: Db, token: string): Promise<{ id: number; fullName: string } | null> {
  const match = /^(\d{1,15})-(\d{1,9})-([\w-]{22})$/.exec(token);
  if (!match) return null;
  const [id, version] = [Number(match[1]), Number(match[2])];
  if (!timingSafeEqual(Buffer.from(sign(id, version)), Buffer.from(match[3]!))) return null;
  const [farmer] = await rows<{ id: number; full_name: string }>(
    db,
    sql`SELECT id, full_name FROM farmer WHERE id = ${id} AND link_version = ${version}`,
  );
  return farmer ? { id: farmer.id, fullName: farmer.full_name } : null;
}
