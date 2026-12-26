// Tests the Flow page's API: every chart adds up, its lists agree with it, filters work, and only the office can open it.
//   npm run test:flow        with the app running on a LOCAL database, just after npm run db:reset.
import { base, check, finish, one, operatorCookie, q, send } from "./test-help.mjs";

async function login(role) {
  const response = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: (await one("SELECT phone FROM app_user WHERE role = $1 AND is_active ORDER BY id LIMIT 1", [role])).phone, pin: process.env.DEMO_PIN || "1234" }) });
  return response.headers.getSetCookie()[0].split(";")[0];
}
const owner = await login("owner");
const TABS = ["requests", "money", "payments", "machines"];
const read = async (tab, query = "") => (await send("GET", `/api/flow/${tab}?${query}`, undefined, owner)).data;
const list = async (tab, part, query = "") => read(tab, `${query}&part=${encodeURIComponent(part)}`);
const node = (flow, id) => flow.nodes.find((each) => each.id === id)?.value ?? 0;
const sum = (rows) => rows.reduce((total, { value }) => total + value, 0);
const column = (flow, at) => sum(flow.nodes.filter((each) => each.column === at));
const paise = (amount) => Math.round(Number(amount) * 100);

/** What goes into a box comes out of it, unless it ends there. */
const balanced = (flow) => flow.nodes.every(({ id, value }) => {
  const [into, out] = [flow.links.filter((link) => link.to === id), flow.links.filter((link) => link.from === id)];
  return (into.length === 0 || sum(into) === value) && (out.length === 0 || sum(out) === value);
});
const YEAR = "from=2026-01-01&to=2026-12-31";
// Today is still going on, so machine hours grow between two calls: compare finished days.
const yesterday = new Date(Date.now() - 18.5 * 3_600_000).toISOString().slice(0, 10);
const DAYS = `from=2026-10-01&to=${yesterday}`;
const RANGES = ["period=today", "period=week", DAYS, YEAR, "from=2020-01-01&to=2020-01-02"];
for (const tab of TABS) {
  const flows = await Promise.all(RANGES.map((range) => read(tab, range)));
  check(`${tab}: every box gives out what it takes in, for every range of days`, flows.every(balanced), flows.map((flow) => flow.nodes));
  check(`${tab}: the first two columns hold the total`, flows.every((flow) => column(flow, 0) === flow.total && column(flow, 1) === flow.total), flows.map((flow) => flow.total));
  check(`${tab}: days with no work give an empty chart, not an error`, flows.at(-1).nodes.length === 0 && flows.at(-1).total === 0, flows.at(-1));
  const chart = flows[2];
  const lists = await Promise.all([...chart.nodes.map(({ id }) => id), ...chart.links.map(({ from, to }) => `${from}>${to}`)].map(async (part) => ({ part, list: await list(tab, part, DAYS) })));
  const same = lists.filter(({ part, list }) => {
    const box = part.includes(">") ? chart.links.find(({ from, to }) => `${from}>${to}` === part) : chart.nodes.find(({ id }) => id === part);
    return list.count !== box.count || list.items.length !== list.count || sum(list.items) !== box.value;
  });
  check(`${tab}: the list behind every box and band agrees with the chart`, same.length === 0, same);
}

const all = await read("requests", "from=2024-01-01&to=2026-12-31");
const asked = await one("SELECT count(*)::int AS n FROM booking_request");
check("Requests: each request is in the chart exactly once", all.total - node(all, "direct") === asked.n, { chart: all.total, asked });
const open = await one("SELECT count(*)::int AS n FROM booking_request WHERE status IN ('new', 'called_back')");
check("Requests: the ones without a booking are the ones on the Requests screen", node(all, "open") === open.n, { chart: node(all, "open"), open });
const queue = await one("SELECT count(*)::int AS n FROM booking WHERE status = 'queued'");
check("Requests: the queue matches the board", node(all, "queued") === queue.n, { chart: node(all, "queued"), queue });

const waits = await list("requests", "queued", "from=2024-01-01&to=2026-12-31");
check("Requests: the list of those who wait starts with the longest wait, and each can be called", waits.items.every(({ day, phone }, i) => phone && (i === 0 || day >= waits.items[i - 1].day)), waits.items.slice(0, 5));
check("Requests: someone in the queue does not count as booked", !all.links.some(({ from, to }) => from === "booked" && to === "queued"));
const given = (await list("requests", "scheduled", "from=2024-01-01&to=2026-12-31")).items.find(({ href }) => href.includes("&day="));
const [, bookingId, workDay] = given?.href.match(/booking=(\d+)&day=([\d-]+)/) ?? [];
check("Requests: a job's link opens the board on its own day", (await one("SELECT count(*)::int AS n FROM machine_schedule WHERE booking_id = $1 AND NOT is_cancelled AND (starts_at AT TIME ZONE 'Asia/Kolkata')::date = $2", [bookingId, workDay])).n > 0, given);

const services = await q("SELECT id FROM rental_service");
const villages = await q("SELECT id FROM village");
for (const tab of ["requests", "payments"]) {
  const whole = await read(tab, YEAR);
  const parts = await Promise.all(villages.map(({ id }) => read(tab, `${YEAR}&village=${id}`)));
  check(`${tab}: the villages add up to the whole`, Math.abs(sum(parts.map((flow) => ({ value: flow.total }))) - whole.total) <= (tab === "requests" ? node(whole, "open") : 0), { whole: whole.total, parts: parts.map((flow) => flow.total) });
}
const paid = await Promise.all(services.map(({ id }) => read("payments", `${YEAR}&service=${id}`)));
check("Payments: the services add up to the whole", sum(paid.map((flow) => ({ value: flow.total }))) === (await read("payments", YEAR)).total, paid.map((flow) => flow.total));

const report = (await (await fetch(`${base}/api/business/export?period=season`, { headers: { cookie: owner } })).text()).trim().split("\n").at(-1);
const season = await read("money");
const rupee = (value) => (value / 100).toFixed(2).replace(/\.?0+$/, "");
check("Money: billed, costs and what is left are the same as on the Business page", report.includes(rupee(node(season, "billed"))) && report.includes(rupee(node(season, "left") || -node(season, "short"))), { report, billed: node(season, "billed"), left: node(season, "left") });
const types = await q("SELECT id FROM machine_type");
const byType = await Promise.all(types.map(({ id }) => read("money", `type=${id}`)));
check("Money: a machine type's chart still balances, with a loss or a profit", byType.every(balanced) && byType.some((flow) => node(flow, "short") > 0 || node(flow, "left") > 0), byType.map((flow) => flow.nodes.map(({ id, value }) => [id, value])));

const bills = await one(`SELECT coalesce(sum(greatest(fb.balance_due, 0)), 0)::text AS due FROM farmer_balance fb`);
const ever = await read("payments", "from=2024-01-01&to=2026-12-31");
check("Payments: what is still owed is what the bills screen says", node(ever, "owed") === paise(bills.due), { chart: node(ever, "owed"), bills });
const late = await one(`SELECT coalesce(sum(greatest(0, least(so_far - paid, total))), 0)::text AS late FROM (
  SELECT i.due_on, sum(il.amount) AS total, sum(sum(il.amount)) OVER (PARTITION BY i.farmer_id ORDER BY i.issued_on, i.id) AS so_far, (SELECT total_paid FROM farmer_balance WHERE farmer_id = i.farmer_id) AS paid
  FROM invoice i JOIN invoice_line il ON il.invoice_id = i.id WHERE NOT i.is_void GROUP BY i.id) b WHERE due_on < (now() AT TIME ZONE 'Asia/Kolkata')::date`);
check("Payments: late money is the bills past their date", node(ever, "late") === paise(late.late), { chart: node(ever, "late"), late });

const thisSeason = await read("payments");
check("Payments: late money on older bills is told, not hidden", node(thisSeason, "late") + (thisSeason.older?.value ?? 0) === paise(late.late), { late, inChart: node(thisSeason, "late"), older: thisSeason.older });

const machines = await read("machines", "period=week");
const busy = new Set((await list("machines", "worked", "period=week")).items.map(({ title }) => title));
check("Machines: the ones named as unused did no work", machines.unused.length + busy.size === (await one("SELECT count(*)::int AS n FROM machine WHERE status <> 'retired'")).n && machines.unused.every((code) => !busy.has(code)), machines.unused);
const inUse = await one("SELECT count(*)::int AS n FROM machine WHERE status <> 'retired'");
check("Machines: every machine's time is counted", (await Promise.all(machines.nodes.filter(({ column }) => column === 0).map(({ count }) => count))).reduce((a, b) => a + b, 0) === inUse.n, machines.nodes);
const oneType = await Promise.all(types.map(({ id }) => read("machines", `period=week&type=${id}`)));
check("Machines: the types add up to the whole", Math.abs(sum(oneType.map((flow) => ({ value: flow.total }))) - machines.total) <= inUse.n, { whole: machines.total });

const staff = await login("staff");
const as = async (tab, who) => (await send("GET", `/api/flow/${tab}`, undefined, who)).status;
check("Staff can open every chart except money", JSON.stringify(await Promise.all(TABS.map((tab) => as(tab, staff)))) === "[200,403,200,200]", await Promise.all(TABS.map((tab) => as(tab, staff))));
check("Staff cannot read the list behind the money either", (await send("GET", "/api/flow/money?part=billed", undefined, staff)).status === 403);
check("An operator cannot open any chart", (await Promise.all(TABS.map((tab) => as(tab, operatorCookie)))).every((status) => status === 403));
check("Nobody can open one without signing in", (await Promise.all(TABS.map((tab) => as(tab, "")))).every((status) => status === 401));
check("A wrong address is not found", (await send("GET", "/api/flow/nothing")).status === 404);
const odd = await send("GET", "/api/flow/requests?village=x&from=yesterday&to=1&period=never&service=-1", undefined, owner);
check("Odd filters are left out", odd.status === 200 && odd.data.total === (await read("requests")).total, odd.data);

// The farmer's own page
const pages = await q(`SELECT DISTINCT ON (b.status) b.status, b.farmer_id AS id, f.link_version AS v FROM booking b JOIN farmer f ON f.id = b.farmer_id WHERE b.status IN ('queued', 'scheduled', 'completed') ORDER BY b.status, b.id DESC`);
const { createHmac } = await import("node:crypto");
const done = async ({ id, v }) => {
  const token = `${id}-${v}-${createHmac("sha256", process.env.SESSION_SECRET).update(`farmer-link:${id}:${v}`).digest("base64url").slice(0, 22)}`;
  const html = await (await fetch(`${base}/f/${token}`)).text();
  return [...html.matchAll(/<ol class="progress">(.*?)<\/ol>/g)].map(([, steps]) => steps.split('data-state="done"').length - 1);
};
for (const page of pages) {
  const steps = await done(page);
  const wanted = { queued: [2], scheduled: [3], completed: [4, 5, 6] }[page.status];
  check(`The farmer's page shows how far a ${page.status} booking has come`, steps.some((count) => wanted.includes(count)), steps);
}
await finish();
