// Loads the database: node scripts/db.mjs migrate | seed | reset | demo | add
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import bcrypt from "bcryptjs";
import pg from "pg";

// Neon: migrations need the direct link, not the pooled one.
const url = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL in .env.local first (see .env.example)");
const host = new URL(url).hostname;
const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(host);

/** Splits SQL into statements. One query would be one transaction, and 0011 must add a role before using it. */
export function splitSql(text) {
  const statements = [];
  let current = "";
  let i = 0;
  const take = (end) => {
    current += text.slice(i, end);
    i = end;
  };
  const endOf = (mark, from) => {
    const at = text.indexOf(mark, from);
    if (at === -1) throw new Error(`Unclosed ${mark} in SQL`);
    return at + mark.length;
  };
  while (i < text.length) {
    const rest = text.slice(i, i + 64);
    const dollar = /^\$[A-Za-z_]*\$/.exec(rest);
    if (rest.startsWith("--")) {
      const end = text.indexOf("\n", i);
      i = end === -1 ? text.length : end;
    } else if (rest.startsWith("/*")) i = endOf("*/", i + 2);
    else if (dollar) take(endOf(dollar[0], i + dollar[0].length));
    else if (text[i] === "'" || text[i] === '"') take(endOf(text[i], i + 1));
    else if (text[i] === ";") {
      if (current.trim()) statements.push(current.trim());
      current = "";
      i += 1;
    } else take(i + 1);
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}

async function run(client, dir, table) {
  await client.query(
    `CREATE TABLE IF NOT EXISTS ${table} (file text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`,
  );
  const done = new Set((await client.query(`SELECT file FROM ${table}`)).rows.map((row) => row.file));
  const files = readdirSync(dir).filter((file) => file.endsWith(".sql")).sort();
  const applied = [];
  for (const file of files) {
    if (done.has(file)) continue;
    for (const statement of splitSql(readFileSync(join(dir, file), "utf8"))) {
      try {
        await client.query(statement);
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw new Error(`${file}: ${error.message}\n  in: ${statement.slice(0, 200)}`);
      }
    }
    await client.query(`INSERT INTO ${table} (file) VALUES ($1)`, [file]);
    applied.push(file);
    console.log("applied", file);
  }
  return applied;
}

const migrate = (client) => run(client, "db/migrations", "schema_migration");

/** Online, 1234 is refused. Checked before anything is erased. */
function demoPin() {
  const pin = process.env.DEMO_PIN;
  if (!isLocal && (!pin || pin === "1234")) {
    throw new Error("Set DEMO_PIN to something other than 1234 before seeding an online database");
  }
  return pin;
}

const DEMO_USER_PHONES = [
  "9000000020", "9000000021", "9000000022", "9000000023", "9000000024",
  "9000000030", "9000000031", "9000000032", "9000000033", "9000000034",
  "9000000035", "9000000036", "9000000037", "9000000038", "9000000039",
];

async function seed(client) {
  const pin = demoPin();
  const applied = await run(client, "db/seeds", "seed_applied");
  if (pin && applied.includes("0004_demo_data.sql")) {
    await client.query("UPDATE app_user SET password_hash = $1 WHERE phone = ANY($2::text[])", [
      await bcrypt.hash(pin, 10),
      DEMO_USER_PHONES,
    ]);
  }
}

async function reset(client) {
  if (!isLocal && process.env.ALLOW_RESET_OF !== host) {
    throw new Error(`Refusing to erase ${host}. To do it on purpose, set ALLOW_RESET_OF=${host}`);
  }
  demoPin();
  await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await migrate(client);
  await seed(client);
}

/** Everything back to the start of the live demo. The same guard as reset protects an online database. */
async function demo(client) {
  await reset(client);
  await run(client, "db/demo", "seed_applied");
  await demoPhotos(client);
}

/** Adds the demo files this database does not have yet. It erases nothing, and each file is saved whole or not at all. */
async function add(client) {
  if (!isLocal && process.env.ALLOW_ADD_TO !== host) {
    throw new Error(`Refusing to add demo data to ${host}. To do it on purpose, set ALLOW_ADD_TO=${host}`);
  }
  // The demo files use the helpers of the seed, which end with the connection that made them.
  for (const statement of splitSql(readFileSync("db/seeds/0004_demo_data.sql", "utf8"))) {
    if (statement.startsWith("CREATE OR REPLACE FUNCTION pg_temp.")) await client.query(statement);
  }
  const { rows } = await client.query("SELECT coalesce(max(id), 0) AS last FROM job_card_photo");
  await run(client, "db/demo", "seed_applied");
  await demoPhotos(client, rows[0].last);
}

/** A sample picture of the same kind of work, for the jobs people open in the demo: this fortnight's, and any still waiting for the farmer. */
async function demoPhotos(client, after = 0) {
  const { rows } = await client.query(
    `SELECT p.photo_path, rs.code AS service, b.id::int AS booking FROM job_card_photo p JOIN job_card jc ON jc.id = p.job_card_id
     JOIN booking b ON b.id = jc.booking_id JOIN rental_service rs ON rs.id = b.rental_service_id
     WHERE p.id > $1 AND p.photo_path LIKE 'uploads/job-cards/%' AND (jc.farmer_confirmed_at IS NULL OR jc.ended_at > now() - interval '14 days') ORDER BY p.id`,
    [after],
  );
  const online = Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
  if (!isLocal && !online) return console.log("No photos added: set BLOB_READ_WRITE_TOKEN to add them to Vercel Blob");
  // Named after the service they show. Free to use, from Pexels: see db/demo/PHOTOS.md.
  const files = readdirSync("db/demo").filter((file) => file.endsWith(".jpg")).sort();
  const samples = (service) => files.filter((file) => file.startsWith(`${service}-`)).map((file) => readFileSync(join("db/demo", file)));
  const byService = Object.fromEntries([...new Set(rows.map((row) => row.service))].map((service) => [service, samples(service)]));
  const { put } = online ? await import("@vercel/blob") : {};
  const save = async ({ photo_path: name, service, booking }) => {
    const pictures = byService[service];
    if (pictures.length === 0) throw new Error(`No sample photo for ${service} in db/demo`);
    const bytes = pictures[booking % pictures.length];
    if (online) {
      await put(name, bytes, { access: "private", contentType: "image/jpeg", addRandomSuffix: false, allowOverwrite: true });
    } else {
      mkdirSync(dirname(join("uploads", name)), { recursive: true });
      writeFileSync(join("uploads", name), bytes);
    }
  };
  for (let i = 0; i < rows.length; i += 8) await Promise.all(rows.slice(i, i + 8).map(save));
  console.log(`added ${rows.length} sample photos`);
}

const command = { migrate, seed, reset, demo, add }[process.argv[2]];
if (!command) throw new Error("Use: migrate, seed, reset, demo or add");
// The link in .env.local may be the live one. Its name must be typed, so that is never changed by accident.
if (!isLocal && !process.argv.includes(`--host=${host}`)) throw new Error(`This would change ${host}, which is not on this computer. To do it on purpose, add --host=${host}`);
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await command(client);
  console.log("Done");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
