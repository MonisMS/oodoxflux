import { defineConfig } from "drizzle-kit";

// Only for `npm run db:types`, which reads the database and writes the types.
// Never run `drizzle-kit push`: db/migrations is the master copy of the database.
export default defineConfig({
  dialect: "postgresql",
  out: "./server/db/generated",
  dbCredentials: { url: process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL! },
});
