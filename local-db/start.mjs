// A PostgreSQL database on this laptop, on port 5436. Leave it running: Ctrl+C stops it.
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const databaseDir = fileURLToPath(new URL("./data", import.meta.url));
const server = new EmbeddedPostgres({
  databaseDir, user: "dharti", password: "dharti", port: 5436, persistent: true,
  initdbFlags: ["--encoding=UTF8", "--locale=C"], onLog: () => {}, onError: (error) => console.error(String(error)),
});
if (!existsSync(`${databaseDir}/PG_VERSION`)) await server.initialise();
await server.start();
try {
  await server.createDatabase("dharti");
} catch (error) {
  if (!/already exists/.test(String(error))) throw error;
}
console.log("Local database ready on port 5436");
const stop = async () => {
  await server.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
setInterval(() => {}, 1 << 30);
