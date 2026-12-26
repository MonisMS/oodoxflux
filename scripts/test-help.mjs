// Shared by the booking and re-plan tests: login, demo farmers and booking a job through the API.
import pg from "pg";

export const base = process.argv[2] ?? "http://localhost:3000";
const url = new URL(process.env.DATABASE_URL);
// Online, only a throwaway copy whose name starts with "check_".
if (!["localhost", "127.0.0.1"].includes(url.hostname) && !url.pathname.startsWith("/check_")) throw new Error("This test changes data: use a local database");
export const db = new pg.Client({ connectionString: url.href });
await db.connect();
export const q = async (text, values) => (await db.query(text, values)).rows;
export const one = async (text, values) => (await q(text, values))[0];
let failed = 0;
export const check = (name, ok, detail) => {
  if (!ok) failed += 1;
  console.log(ok ? "PASS" : "FAIL", name, ok ? "" : JSON.stringify(detail));
};
let cookie = "";
export const send = async (method, path, body, as = cookie) => {
  const response = await fetch(base + path, { method, headers: { cookie: as, "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  return { status: response.status, headers: response.headers, data: await response.json().catch(() => null) };
};
const login = async (phone) => (await send("POST", "/api/auth/login", { phone, pin: process.env.DEMO_PIN || "1234" })).headers.getSetCookie()[0].split(";")[0];
cookie = await login("9000000021");
export const operatorCookie = await login("9000000030");
export const code = (r) => r.data?.error?.code;

// Each test uses its own day, so tests do not get in each other's way.
let days = Number(process.env.TEST_FIRST_DAY ?? 14);
export const nextDay = () => new Date(Date.now() + 5.5 * 3_600_000 + days++ * 86_400_000).toISOString().slice(0, 10);
export const time = (day, hour) => `${day}T${String(Math.floor(hour)).padStart(2, "0")}:${String((hour % 1) * 60).padStart(2, "0")}:00+05:30`;
export const services = Object.fromEntries((await q("SELECT id, code FROM rental_service")).map((r) => [r.code, r.id]));
export const machine = async (name) => (await one("SELECT id FROM machine WHERE code = $1", [name])).id;
export const operators = (await q("SELECT id FROM app_user WHERE role = 'operator' AND is_active ORDER BY id")).map((r) => Number(r.id));
const used = [];
/** A farmer with a field in a village: a new one each time, until every one has been used. */
export const farmerIn = async (village) => {
  const row = await one(
    `SELECT f.id AS "farmerId", fi.id AS "fieldId", fi.area_acres::float8 AS acres, v.id AS village FROM farmer f JOIN field fi ON fi.farmer_id = f.id
     JOIN village v ON v.id = fi.village_id WHERE v.name = $1 AND f.farmer_group_id IS NULL AND fi.area_acres <= 8
     ORDER BY coalesce(array_length(array_positions($2::bigint[], f.id), 1), 0),
       EXISTS (SELECT 1 FROM booking b WHERE b.farmer_id = f.id AND b.status IN ('queued', 'scheduled')), f.id LIMIT 1`,
    [village, used],
  );
  used.push(row.farmerId);
  return { ...row, farmerId: Number(row.farmerId), fieldId: Number(row.fieldId) };
};
export const book = async (day, village, extra = {}, who) => {
  const farmer = who ?? (await farmerIn(village));
  return send("POST", "/api/bookings", {
    farmerId: farmer.farmerId, fieldId: farmer.fieldId, serviceId: services.tractor_rotavator, crop: "wheat", preferredDate: day, estimatedQuantity: 2, ...extra,
  });
};
export const slot = (day, hour, hours, more = {}) => ({ slot: { startsAt: time(day, hour), hours, ...more } });

/** Prints the result. Call it last. */
export const finish = async () => {
  console.log(failed ? `\n${failed} FAILED` : "\nAll passed");
  process.exitCode = failed ? 1 : 0;
  await db.end();
};
