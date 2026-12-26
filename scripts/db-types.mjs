// Reads the database and writes server/db/schema.ts. Run after every migration: npm run db:types
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";

const out = "server/db/generated";
rmSync(out, { recursive: true, force: true });
execFileSync(process.execPath, ["node_modules/drizzle-kit/bin.cjs", "pull"], { stdio: ["ignore", "ignore", "inherit"] });
const pulled = readFileSync(`${out}/schema.ts`, "utf8");
// Tables that point at each other break TypeScript. The database still enforces every link.
const links = /\n\t*foreignKey\(\{[\s\S]*?\}\)(?:\.\w+\([^)]*\))*,/g;
const header = "// Written by `npm run db:types`. Do not edit. The master copy is db/migrations.\n/* eslint-disable @typescript-eslint/no-unused-vars */\n";
const cleaned = pulled
  .replace(links, "")
  .replace(/\bforeignKey, /, "")
  // Repair two known drizzle-kit pull truncations so server/db/schema.ts remains valid TypeScript.
  .replace(/regexp_replace\(reference, '\\s'::text, ''::text, 'g'::text\\`/, "regexp_replace(reference, '\\\\s'::text, ''::text, 'g'::text))\\`")
  .replace(/check\("app_settings_id_check", sql\`CHECK \(id\)\`\)/, 'check("app_settings_id_check", sql`id`)');
writeFileSync("server/db/schema.ts", header + cleaned);
rmSync(out, { recursive: true, force: true });
console.log("Wrote server/db/schema.ts");
