import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

// Ids and counts are far below 2^53, so plain numbers are safe. Money stays a string (numeric).
pg.types.setTypeParser(pg.types.builtins.INT8, Number);

function connect() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  const pool = new pg.Pool({ connectionString, max: 5, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 15_000 });
  // The database may close a connection that is not in use. Without this, that stops the whole server.
  pool.on("error", (error) => console.error("An idle database connection was lost:", error.message));
  return drizzle(pool, { schema });
}

// Made on first use, so a build needs no database. Kept on globalThis, so hot reload does not open new pools.
const store = globalThis as unknown as { dhartiDb?: ReturnType<typeof connect> };
export const getDb = () => (store.dhartiDb ??= connect());

type Database = ReturnType<typeof connect>;
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
/** Anything that can run a query: the database itself, or a transaction. */
export type Db = Database | Tx;

/** Runs steps together: all succeed or none do. */
export const withTransaction = <T>(work: (tx: Tx) => Promise<T>): Promise<T> => getDb().transaction(work);

/** Rows of a plain SQL query. Dates and times come back as text: use new Date(value) for a time. */
export async function rows<T extends Record<string, unknown>>(db: Db, query: SQL): Promise<T[]> {
  return (await db.execute(query)).rows as T[];
}

export { schema, sql };
