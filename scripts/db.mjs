// Loads the database: node scripts/db.mjs migrate | seed | reset
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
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
    console.log("applied", file);
  }
}

const migrate = (client) => run(client, "db/migrations", "schema_migration");

async function seed(client) {
  const pin = process.env.DEMO_PIN;
  if (!isLocal && (!pin || pin === "1234")) {
    throw new Error("Set DEMO_PIN to something other than 1234 before seeding an online database");
  }
  await run(client, "db/seeds", "seed_applied");
  if (pin) await client.query("UPDATE app_user SET password_hash = $1", [await bcrypt.hash(pin, 10)]);
}

async function reset(client) {
  if (!isLocal && process.env.ALLOW_RESET_OF !== host) {
    throw new Error(`Refusing to erase ${host}. To do it on purpose, set ALLOW_RESET_OF=${host}`);
  }
  await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await migrate(client);
  await seed(client);
}

async function demo(client) {
  if (!isLocal && !new URL(url).pathname.startsWith("/check_")) {
    throw new Error("Demo reset requires a disposable check_ database on your test branch.");
  }
  if (!isLocal && (!process.env.DEMO_PIN || process.env.DEMO_PIN === "1234")) {
    throw new Error("Set a private DEMO_PIN before resetting the demo.");
  }
  await reset(client);
  await client.query(readFileSync("db/demo.sql", "utf8"));
}

const command = { migrate, seed, reset, demo }[process.argv[2]];
if (!command) throw new Error("Use: migrate, seed, reset or demo");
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
