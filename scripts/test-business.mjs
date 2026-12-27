// Checks that the owner's numbers match the bills, and that a shared link is safe.
//   npm run test:business        with the app running on a LOCAL database. It adds rows: run npm run db:reset after it.
import { base, check, finish, one, operatorCookie, q, send } from "./test-help.mjs";

const pin = process.env.DEMO_PIN || "1234";
const owner = (await send("POST", "/api/auth/login", { phone: "9000000020", pin })).headers.getSetCookie()[0].split(";")[0];
const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const page = async (path, cookie = "") => {
  const response = await fetch(base + path, { headers: { cookie }, redirect: "manual" });
  return { status: response.status, text: await response.text() };
};
/** The numbers the page was given, as the browser gets them. */
const report = async (period, cookie = owner, path = "/owner") => {
  const { text } = await page(`${path}?period=${period}`, cookie);
  const json = text.replaceAll('\\"', '"');
  const at = json.indexOf('"report":{') + 9;
  for (let i = at, depth = 0; i < json.length; i++) {
    if (json[i] === "{") depth++;
    if (json[i] === "}" && --depth === 0) return JSON.parse(json.slice(at, i + 1));
  }
};
const cents = (value) => Math.round(Number(value) * 100);

for (const period of ["season", "week", "today"]) {
  const r = await report(period);
  const sum = (pick) => r.machines.reduce((total, m) => total + cents(pick(m)), 0);
  const billed = await one(
    `SELECT coalesce(sum(il.amount), 0) AS total FROM invoice_line il JOIN invoice i ON i.id = il.invoice_id AND NOT i.is_void LEFT JOIN job_card jc ON jc.id = il.job_card_id
     LEFT JOIN tool_checkout tc ON tc.id = il.tool_checkout_id WHERE coalesce((coalesce(jc.ended_at, tc.returned_at) AT TIME ZONE 'Asia/Kolkata')::date, i.issued_on) BETWEEN $1 AND $2`, [r.from, r.to]);
  check(`${period}: total income is the sum of the bills`, cents(r.income) === cents(billed.total), [r.income, billed.total]);
  check(`${period}: machines and tools add up to it, nothing twice`, sum((m) => m.income) + cents(r.toolIncome) + cents(r.otherIncome) === cents(r.income));
  const partners = await one(`SELECT coalesce(sum(w.partner_amount), 0) AS total FROM partner_wallet_line w JOIN invoice_line il ON il.id = w.invoice_line_id JOIN job_card jc ON jc.id = il.job_card_id
    WHERE (coalesce(jc.ended_at, jc.started_at) AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1 AND $2`, [r.from, r.to]);
  const spent = await one(
    `SELECT (SELECT coalesce(sum(amount), 0) FROM fuel_log WHERE (filled_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1 AND $2) + (SELECT coalesce(sum(amount), 0) FROM expense WHERE category <> 'loan_emi' AND spent_on BETWEEN $1 AND $2)
      + (SELECT coalesce(sum(amount), 0) FROM operator_payout WHERE (paid_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1 AND $2)
      + (SELECT coalesce(sum(labour_cost), 0) FROM maintenance_event WHERE (reported_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1 AND $2)
      + (SELECT coalesce(sum(-p.quantity * p.unit_cost), 0) FROM spare_part_movement p JOIN maintenance_event e ON e.id = p.maintenance_event_id WHERE p.kind = 'used' AND (e.reported_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1 AND $2) AS total`, [r.from, r.to]);
  check(`${period}: every cost is counted once`, cents(r.cost) === cents(spent.total) + cents(partners.total) && cents(r.left) === cents(r.income) - cents(r.cost), [r.cost, spent.total]);
  check(`${period}: ends today, busy days fit the period`, r.to === today && r.machines.every((m) => m.daysWorked <= r.days), [r.from, r.to]);
}
const season = await report("season");
const now = await report("today");
const open = await q("SELECT DISTINCT m.code FROM job_card jc JOIN machine m ON m.id = jc.machine_id WHERE jc.ended_at IS NULL AND (jc.started_at AT TIME ZONE 'Asia/Kolkata')::date = $1", [today]);
check("a machine on a job right now is not called idle", now.machines.filter((m) => m.working).map((m) => m.code).sort().join() === open.map((m) => m.code).sort().join(), [now.machines.filter((m) => m.working).length, open.length]);
const owed = await one("SELECT sum(balance_due) FILTER (WHERE balance_due > 0) AS total, count(*) FILTER (WHERE balance_due > 0)::int AS farmers FROM farmer_balance");
check("money owed by village matches the khata", cents(season.owed.total) === cents(owed.total) && season.owed.farmers === owed.farmers, [season.owed.total, owed]);
check("a seed drill has no income of its own", season.machines.filter((m) => m.code.startsWith("SD")).every((m) => m.pulled && cents(m.income) === 0));

// ---------- A partner's machine ----------
// The same jobs, first on our own machines and then with a tractor, and after it a drill, that a partner lends for 70% of the bill.
const lend = async (type) => {
  const partner = await one("SELECT user_id AS id FROM partner LIMIT 1");
  return (await one(`INSERT INTO partner_equipment (partner_id, machine_type_id, make_model, quantity, condition, status, partner_share_percent, reviewed_by, reviewed_at)
    SELECT $1, id, 'Test', 1, 'good', 'approved', 70, (SELECT id FROM app_user WHERE role = 'owner' LIMIT 1), now() FROM machine_type WHERE name = $2 RETURNING id`, [partner.id, type])).id;
};
const jobsOf = (code) => q(`SELECT il.amount, jc.machine_id = m.id AS main, (SELECT count(DISTINCT machine_id)::int FROM machine_schedule x WHERE x.booking_id = jc.booking_id AND x.kind = 'job' AND NOT x.is_cancelled) AS machines
  FROM machine m JOIN machine_schedule ms ON ms.machine_id = m.id AND ms.kind = 'job' AND NOT ms.is_cancelled JOIN job_card jc ON jc.booking_id = ms.booking_id
  JOIN invoice_line il ON il.job_card_id = jc.id JOIN invoice i ON i.id = il.invoice_id AND NOT i.is_void
  WHERE m.code = $1 AND (jc.ended_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2 AND $3`, [code, season.from, season.to]);
const row = (r, code) => r.machines.find((m) => m.code === code);
const flowPartners = async () => {
  const { data } = await send("GET", "/api/flow/money?period=season", undefined, owner);
  return data.nodes.find((node) => node.id === "partners")?.value ?? 0;
};
const [busyTractor, busyDrill] = await Promise.all(["Tractor", "Seed drill"].map((type) => one(`SELECT m.code FROM machine m JOIN machine_type mt ON mt.id = m.machine_type_id AND mt.name = $1
  JOIN machine_schedule ms ON ms.machine_id = m.id AND NOT ms.is_cancelled JOIN job_card jc ON jc.booking_id = ms.booking_id JOIN invoice_line il ON il.job_card_id = jc.id
  JOIN invoice i ON i.id = il.invoice_id AND NOT i.is_void WHERE m.partner_equipment_id IS NULL AND (jc.ended_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2 AND $3
  GROUP BY m.id ORDER BY count(*) DESC LIMIT 1`, [type, season.from, season.to])));
const shareOf = (jobs) => jobs.reduce((sum, job) => sum + Math.round((cents(job.amount) / job.machines) * 0.7), 0);
const flowBefore = await flowPartners();
await q("UPDATE machine SET partner_equipment_id = $1 WHERE code = $2", [await lend("Tractor"), busyTractor.code]);
const lent = await report("season");
const share70 = shareOf(await jobsOf(busyTractor.code));
check("a partner's tractor: 70% of its part of each bill is a cost, and less is left", share70 > 0 && row(lent, busyTractor.code).ofPartner && cents(row(lent, busyTractor.code).partner) === share70
  && cents(row(season, busyTractor.code).left) - cents(row(lent, busyTractor.code).left) === share70 && cents(season.left) - cents(lent.left) === share70 && lent.income === season.income,
  { code: busyTractor.code, share70, before: row(season, busyTractor.code), after: row(lent, busyTractor.code) });
check("the money chart takes out the same share", (await flowPartners()) - flowBefore === share70, [await flowPartners(), flowBefore, share70]);
await q("UPDATE machine SET partner_equipment_id = $1 WHERE code = $2", [await lend("Seed drill"), busyDrill.code]);
const both = await report("season");
const drillShare = shareOf(await jobsOf(busyDrill.code));
check("a partner's drill: its half counts on the tractor that pulled it, not on the drill", drillShare > 0 && cents(row(both, busyDrill.code).partner) === 0 && cents(lent.left) - cents(both.left) === drillShare
  && (await flowPartners()) - flowBefore === share70 + drillShare, { code: busyDrill.code, drillShare, left: [lent.left, both.left] });
await q("UPDATE machine SET partner_equipment_id = NULL WHERE code = ANY($1)", [[busyTractor.code, busyDrill.code]]);
check("our own machines again: nothing is taken out", (await report("season")).left === season.left);

const paid = await one("SELECT id FROM farmer LIMIT 1");
const before = await report("today");
await send("POST", "/api/payments", { farmerId: Number(paid.id), amount: 500, method: "cash", key: crypto.randomUUID() });
const after = await report("today");
check("a payment changes received, not billed", cents(after.received) - cents(before.received) === 50000 && after.income === before.income);

// ---------- Sharing ----------
const staff = await send("GET", "/api/shares");
check("only the owner can share", staff.status === 403 && (await send("POST", "/api/shares", { days: 7 }, operatorCookie)).status === 403 && (await send("POST", "/api/shares", { days: 7 }, "")).status === 401);
const share = (await send("POST", "/api/shares", { days: 7 }, owner)).data;
const path = `/share/${share.token}`;
const shared = await page(path);
check("the link opens without a login", shared.status === 200 && (await report("season", "", path)).income === season.income);
const people = await q("SELECT full_name AS name, phone FROM farmer UNION SELECT full_name, phone FROM app_user");
const texts = (await Promise.all(["season", "week", "today"].map((p) => page(`${path}?period=${p}`)))).map((r) => r.text).join();
const leaked = people.filter((p) => texts.includes(p.name) || texts.includes(p.phone));
check("it names no farmer, operator or phone number", leaked.length === 0, leaked.slice(0, 3));
check("search engines are told to stay away", /noindex/.test(shared.text));
check("a wrong link is not found", (await page(`/share/${crypto.randomUUID()}`)).status === 404 && (await page("/share/abc")).status === 404);
check("staff cannot switch it off", (await send("DELETE", `/api/shares/${share.token}`)).status === 403);
await send("DELETE", `/api/shares/${share.token}`, undefined, owner);
check("switched off, it stops at once", (await page(path)).status === 404 && !(await send("GET", "/api/shares", undefined, owner)).data.some((s) => s.token === share.token));
const old = (await send("POST", "/api/shares", { days: 1 }, owner)).data;
await q("UPDATE report_share SET created_at = now() - interval '2 days', expires_at = now() - interval '1 day' WHERE token = $1", [old.token]);
check("an old link stops by itself", (await page(`/share/${old.token}`)).status === 404);
await finish();
