// Checks what an operator's phone does without signal: the real lib/offline/store.ts, with the phone's storage and
// the server played by this script. It needs no app and no database.
//   npm run test:offline
import { registerHooks } from "node:module";

const root = new URL("../", import.meta.url).href;
const phone = `
  export const box = new Map(), store = new Map();
  let seq = 0;
  const copy = (value) => structuredClone(value);
  export const outbox = {
    all: async () => [...box.values()].map(copy), add: async (entry) => (box.set(++seq, { ...copy(entry), seq }), seq),
    put: async (entry) => box.set(entry.seq, copy(entry)), remove: async (n) => box.delete(n),
  };
  export const kept = {
    get: async (key) => copy(store.get(key)), put: async (key, value) => store.set(key, copy(value)),
    remove: async (key) => store.delete(key), clear: async () => store.clear(),
  };`;
const STUB = "data:text/javascript," + encodeURIComponent(phone);
registerHooks({
  resolve(name, context, next) {
    if (name === "./db" && context.parentURL?.includes("/lib/offline/")) return { url: STUB, shortCircuit: true };
    if (name.startsWith("@/")) name = root + name.slice(2);
    if ((name.startsWith(root) || (name.startsWith(".") && context.parentURL?.startsWith(root))) && !/\.(ts|mjs|js|json)$/.test(name)) {
      try {
        return next(name + ".ts", context);
      } catch {}
    }
    return next(name, context);
  },
});

let failed = 0;
const check = (name, ok, detail) => {
  if (!ok) failed += 1;
  console.log(ok ? "PASS" : "FAIL", name, ok ? "" : JSON.stringify(detail));
};

let online = true;
let sent = [];
const down = new Set();
Object.defineProperty(globalThis, "navigator", { value: { get onLine() { return online; } }, configurable: true });
globalThis.window = {};
globalThis.document = { visibilityState: "visible" };

const job = (id, stage, more = {}) => ({
  id, stage, farmerName: `Farmer ${id}`, machineCode: "TR-01", machineMeter: "100.0", hourMeterStart: stage === "scheduled" ? null : "100", hourMeterEnd: null,
  photos: [{ id: 1, url: "" }], fuel: [], stop: null, cardId: id * 10, ...more,
});
/** The office's own rules, as far as these checks need them. */
let server = {};
function answer(method, path) {
  if (path.startsWith("/api/jobs?")) return [200, { jobs: Object.values(server) }];
  const [, , , id, action] = path.split("/");
  if (method === "POST" && down.has(`${id}/${action}`)) return [500, "SERVER_ERROR"];
  if (!server[id]) return [404, "NOT_FOUND"];
  if (action === "start") {
    if (Object.values(server).some((one) => one.id !== Number(id) && one.stage === "started")) return [409, "FINISH_OTHER_JOB"];
    server[id] = job(Number(id), "started");
  }
  if (action === "finish") {
    if (server[id].badMeter) return [400, "METER_TOO_HIGH"];
    server[id] = job(Number(id), "finished", { hourMeterEnd: "104" });
  }
  return [200, action === "cash" ? [] : server[id]];
}
globalThis.fetch = async (path, { method = "GET" } = {}) => {
  if (!online) throw new TypeError("offline");
  if (method === "POST") sent.push(path.replace("/api/jobs/", ""));
  const [status, data] = answer(method, path);
  return new Response(JSON.stringify(status < 400 ? data : { error: { code: data, message: data, fields: {} } }), { status });
};

const phoneWork = await import("../lib/offline/store.ts");
const { box, store } = await import(STUB);
const { perform, flush, loadJobs, loadJob, stageOf, resend } = phoneWork;
const settle = async () => {
  await flush();
  await new Promise((resolve) => setTimeout(resolve, 30));
  await flush();
};
const clean = async (jobs) => {
  box.clear();
  store.clear();
  down.clear();
  server = Object.fromEntries(jobs.map((one) => [one.id, one]));
  online = true;
  await phoneWork.connect(7, { setQueryData() {}, invalidateQueries() {} });
  await loadJobs("2026-12-26");
  for (const { id } of jobs) await loadJob(id);
  sent = [];
};
const start = (id) => perform({ job: job(id, "scheduled"), action: "start", body: { hourMeterStart: "100" } });
const end = (id) => perform({ job: job(id, "started"), action: "finish", body: { hourMeterEnd: "104", acres: "3", stuckMinutes: 0 } });
const cash = (id) => perform({ job: job(id, "finished"), action: "cash", body: { amount: "500", key: `k${id}` } });
const waiting = () => [...box.values()].map((entry) => `${entry.jobId}/${entry.action}${entry.refused ? "!" : ""}`);

await clean([job(1, "scheduled"), job(2, "scheduled")]);
online = false;
await start(1); await end(1); await start(2); await end(2);
check("work without signal waits on the phone", sent.length === 0 && box.size === 4, waiting());
online = true;
await settle();
check("it is sent in the order it was done", sent.join() === "1/start,1/finish,2/start,2/finish" && box.size === 0, [sent, waiting()]);

await clean([job(3, "scheduled"), job(4, "scheduled"), job(5, "scheduled")]);
online = false;
for (const id of [3, 4]) { await start(id); await end(id); await cash(id); }
online = true;
delete server[3];
await settle();
check("a job the office cancelled does not hold back the next farmer's work", sent.join() === "3/start,4/start,4/finish,4/cash", sent);
check("its own work stays on the phone until the operator decides", waiting().join() === "3/start!,3/finish,3/cash", waiting());
sent = [];
await start(5);
check("new work still goes straight to the office", sent.join() === "5/start" && box.size === 3, [sent, waiting()]);

await clean([job(1, "scheduled"), job(2, "scheduled")]);
server[1].badMeter = true;
online = false;
await start(1); await end(1); await start(2); await end(2);
online = true;
const strict = globalThis.fetch;
globalThis.fetch = async (path, options) => {
  if (path === "/api/jobs/1/finish" && !globalThis.fixed) { sent.push("1/finish"); return new Response(JSON.stringify({ error: { code: "METER_TOO_HIGH", message: "", fields: {} } }), { status: 400 }); }
  return strict(path, options);
};
await settle();
check("a wrong meter is refused, and the next job only waits for it", waiting().join() === "1/finish!,2/start,2/finish", waiting());
globalThis.fixed = true;
await resend([...box.values()][0], { hourMeterEnd: "104", acres: "3", stuckMinutes: 0 });
await settle();
check("once it is put right, everything goes", box.size === 0, waiting());
globalThis.fetch = strict;

await clean([job(1, "started"), job(2, "scheduled")]);
await end(1);
online = false;
const list = (await loadJobs("2026-12-26")).value.jobs;
const began = await start(2).then(() => true, (error) => error.code);
check("a job finished with signal does not block the next one without it", began === true, [began, list.map((one) => stageOf(one))]);

await clean([job(1, "started"), job(2, "scheduled")]);
online = false;
const second = await start(2).then(() => "saved", (error) => error.code);
check("two jobs at once are still refused", second === "FINISH_OTHER_JOB", second);

await clean([job(1, "started", { stage: "finished" }), job(2, "scheduled")]);
online = false;
await cash(1); await start(2);
online = true;
down.add("1/cash");
await settle();
check("a server error on one job does not stop another", sent.includes("2/start") && waiting().join() === "1/cash", [sent, waiting()]);
down.clear();
await settle();
check("and it goes on the next try", box.size === 0, waiting());

console.log(failed ? `\n${failed} FAILED` : "\nAll passed");
process.exit(failed ? 1 : 0);
