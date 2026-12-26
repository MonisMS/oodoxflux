// Checks reminders for unpaid bills and late tools, and the daily timer.
//   npm run test:reminders        with the app running on a LOCAL database. It changes data: run npm run db:reset after it.
// The app and this test need the same CRON_SECRET.
import { base, check, finish, one, operatorCookie, q, send } from "./test-help.mjs";

const day = "(now() AT TIME ZONE 'Asia/Kolkata')::date";
const late = `SELECT fb.farmer_id::int AS id, fb.balance_due::text AS due FROM farmer_balance fb WHERE fb.balance_due > 0 AND (SELECT coalesce(sum(il.amount), 0) FROM invoice i JOIN invoice_line il ON il.invoice_id = i.id
  WHERE i.farmer_id = fb.farmer_id AND NOT i.is_void AND i.due_on < ${day}) > fb.total_paid ORDER BY 1`;
const bills = (id) => q("SELECT id, body, status, dedupe_key FROM notification_outbox WHERE dedupe_key LIKE $1 AND created_at > now() - interval '7 days'", [`dues-reminder:farmer:${id}:%`]);
const tools = (id) => q("SELECT id, body, status FROM notification_outbox WHERE dedupe_key LIKE $1", [`tool-overdue:checkout:${id}:%`]);
const run = () => send("POST", "/api/reminders");
const pay = (farmerId, amount) => send("POST", "/api/payments", { farmerId, amount, method: "cash", key: crypto.randomUUID() });
const cron = (authorization) => fetch(`${base}/api/cron/reminders`, { headers: authorization ? { authorization } : {} }).then(async (r) => ({ status: r.status, data: await r.json() }));

check("operators and visitors cannot send reminders", (await send("POST", "/api/reminders", undefined, operatorCookie)).status === 403 && (await send("POST", "/api/reminders", undefined, "")).status === 401);
check("the timer refuses strangers", (await Promise.all([undefined, "Bearer ", "Bearer undefined", "Bearer wrong-secret-wrong-secret"].map(cron))).every((r) => r.status === 401));

// ---------- Who gets one ----------
const demoTools = await q(`SELECT id FROM tool_checkout WHERE returned_at IS NULL AND ${day} > (due_back_at AT TIME ZONE 'Asia/Kolkata')::date`);
await q("DELETE FROM notification_outbox WHERE template_code = 'tool_overdue'");
const [paidOff, ...owing] = await q(late);
await pay(paidOff.id, Number(paidOff.due));
const notLate = await one(`SELECT fb.farmer_id::int AS id FROM farmer_balance fb WHERE fb.balance_due > 0 AND NOT EXISTS (SELECT 1 FROM invoice i WHERE i.farmer_id = fb.farmer_id AND NOT i.is_void AND i.due_on < ${day}) LIMIT 1`);
const both = await Promise.all([run(), run()]);
const added = (kind) => both.reduce((sum, r) => sum + r.data[kind], 0);
check("two people pressing at once: one reminder for each late farmer and tool", added("bills") === owing.length && added("tools") === demoTools.length && both.every((r) => r.data.failed === 0), [both.map((r) => r.data), owing.length, demoTools.length]);
const counts = await q("SELECT dedupe_key FROM notification_outbox WHERE template_code = 'dues_reminder' AND status = 'queued' GROUP BY split_part(dedupe_key, ':', 3), dedupe_key");
check("nobody is in the list twice", counts.length === owing.length, counts.length);
check("a farmer who has paid gets none", (await bills(paidOff.id)).length === 0);
check("a bill that is not late yet gets none", notLate === undefined || (await bills(notLate.id)).length === 0);
const [first, second, third] = owing;
const [message] = await bills(first.id);
check("it has the right amount and no blanks", message.body.includes(`₹${Number(first.due).toLocaleString("en-IN")}`) && !/[{}]/.test(message.body), message);
const [tool] = await tools(demoTools[0].id);
check("a tool reminder has its name, date and daily price", /\(\S+\)/.test(tool.body) && tool.body.includes("₹300") && !/[{}]|undefined|Invalid/.test(tool.body), tool);
check("again today adds nothing", JSON.stringify((await run()).data) === JSON.stringify({ bills: 0, tools: 0, failed: 0 }));

const lists = await Promise.all(["sent", "failed"].map((status) => send("GET", `/api/messages?status=${status}`)));
check("the lists of sent and failed messages open", lists.every((r) => r.status === 200 && Array.isArray(r.data)) && lists[0].data.length > 0, lists.map((r) => [r.status, r.data.length ?? r.data]));

// ---------- After a payment or a return ----------
await pay(first.id, Number(first.due));
check("paying takes back a reminder that is not sent", (await bills(first.id)).length === 0);
await pay(second.id, 1);
check("paying a part takes back the old amount", (await bills(second.id)).length === 0);
await run();
const [newer] = await bills(second.id);
check("and the next one has the new amount", newer.body.includes(`₹${(Number(second.due) - 1).toLocaleString("en-IN")}`) && (await bills(first.id)).length === 0, newer);
const [sent] = await bills(third.id);
await q("UPDATE notification_outbox SET status = 'sent', sent_at = now() WHERE id = $1", [sent.id]);
await pay(third.id, 1);
await run();
check("a sent one is kept, and there is no second one that week", (await bills(third.id)).length === 1 && (await bills(third.id))[0].id === sent.id);
const back = await send("POST", `/api/tool-checkouts/${demoTools[0].id}/return`, { condition: "good", damageCharge: 0, method: "cash" });
check("a tool that is back is not asked for", back.status === 200 && (await tools(demoTools[0].id)).length === 0, back.data);

// ---------- Another day ----------
const age = (days) => q(`UPDATE notification_outbox SET created_at = created_at - interval '${days} days', dedupe_key = regexp_replace(dedupe_key, '[^:]+$', '') || (${day} - ${days})
  WHERE template_code IN ('dues_reminder', 'tool_overdue') AND created_at > now() - interval '7 days'`);
await age(1);
const tomorrow = (await run()).data;
check("the next day: late tools again, bills not yet", tomorrow.tools === demoTools.length - 1 && tomorrow.bills === 0, tomorrow);
check("the old one is replaced, not added to", (await tools(demoTools[1].id)).length === 1);
await age(6);
const stillLate = (await q(late)).length;
const timer = process.env.CRON_SECRET ? await cron(`Bearer ${process.env.CRON_SECRET}`) : { status: 0, data: "CRON_SECRET is not set" };
check("a week later the timer reminds about the bills again", timer.status === 200 && timer.data.bills === stillLate, [timer, stillLate]);
await finish();
