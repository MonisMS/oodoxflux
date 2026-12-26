// Checks the tool store through the real API: queue, deposit, late days, damage and the bill.
//   npm run test:tools        with the app running on a LOCAL database. It adds rows: run npm run db:reset after it.
import { check, code, finish, nextDay, one, operatorCookie, q, send, services } from "./test-help.mjs";

const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const board = async () => (await send("GET", "/api/tools")).data;
const farmers = (await q("SELECT f.id::int FROM farmer f WHERE f.farmer_group_id IS NULL AND NOT EXISTS (SELECT 1 FROM booking b WHERE b.farmer_id = f.id) AND NOT EXISTS (SELECT 1 FROM tool_checkout t WHERE t.farmer_id = f.id) ORDER BY f.id LIMIT 60")).map((f) => f.id);
const ask = async (toolKind = "battery_sprayer", date = today, days = 2) => {
  const farmerId = farmers.shift();
  const made = await send("POST", "/api/bookings", { farmerId, serviceId: services.small_tools, toolKind, preferredDate: date, estimatedQuantity: days });
  return { farmerId, bookingId: made.data.id, made };
};
const give = (who, toolId, more = {}) => send("POST", "/api/tools", { bookingId: who.bookingId, toolId, condition: "good", days: 2, method: "cash", ...more });
const back = (id, body = { condition: "good" }) => send("POST", `/api/tool-checkouts/${id}/return`, body);
const shift = (id, days) => q("UPDATE tool_checkout SET checked_out_at = checked_out_at - make_interval(days => $2), due_back_at = due_back_at - make_interval(days => $2) WHERE id = $1", [id, days]);
const linesOf = (id) => q("SELECT quantity::float8 q, unit, amount::float8 amount, description FROM invoice_line WHERE tool_checkout_id = $1 ORDER BY id", [id]);

let now = await board();
check("SPR-07 is 3 days late, as in the problem statement", now.out.find((t) => t.code === "SPR-07")?.lateDays === 3 && now.out.find((t) => t.code === "SPR-07").lateFee === "900.00", now.out.slice(0, 3));
check("late tools come first", now.out.every((t, i, all) => i === 0 || all[i - 1].lateDays >= t.lateDays));
check("operators and visitors are refused", (await send("GET", "/api/tools", undefined, operatorCookie)).status === 403 && (await send("GET", "/api/tools", undefined, "")).status === 401 && (await back(1, undefined), (await send("POST", "/api/tool-checkouts/1/return", { condition: "good" }, operatorCookie)).status === 403));

// ---------- 3 days late with ₹400 damage ----------
const sprayers = () => now.store.filter((t) => t.kind === "battery_sprayer" && t.condition !== "damaged");
const first = await ask();
const tool = sprayers()[0];
check("a pump is not a sprayer", code(await give(first, now.store.find((t) => t.kind === "water_pump").id)) === "WRONG_TOOL");
check("a UPI deposit needs its reference", (await give(first, tool.id, { method: "upi" })).data.error.fields.reference);
check("checkout condition is required", (await send("POST", "/api/tools", { bookingId: first.bookingId, toolId: tool.id, days: 2, method: "cash" })).data.error.fields.condition);
const issueWorn = () => give(first, tool.id, { condition: "worn", inspection: [{ item: "body", ok: false, note: "Minor scratch" }, { item: "clean", ok: true }] });
const [a, b] = await Promise.all([issueWorn(), issueWorn()]);
const out = [a, b].find((r) => r.status === 200)?.data;
check("two taps hand out one tool", [a.status, b.status].sort().join() === "200,409", [a.data, b.data]);
check("the booking is completed", (await one("SELECT status FROM booking WHERE id = $1", [first.bookingId])).status === "completed");
const outRow = (await board()).out.find((row) => row.id === out.id);
check("the return screen gets the recorded checkout condition and inspection", outRow?.conditionOut === "worn" && outRow.inspectionOut?.find((entry) => entry.item === "body")?.ok === false);
await shift(out.id, 5);
check("damage needs a note", (await back(out.id, { condition: "damaged", damageCharge: 400 })).data.error.fields.damageNote);
check("damaged return requires a note even at ₹0 damage", (await back(out.id, { condition: "damaged", damageCharge: 0 })).data.error.fields.damageNote);
const done = await back(out.id, { condition: "damaged", damageCharge: 400, damageNote: "Cracked tank", inspection: [{ item: "tank_hose", ok: false, note: "Cracked tank" }] });
check("rent ₹600, late ₹900, damage ₹400, deposit back ₹600", done.status === 200 && [done.data.rent, done.data.lateFee, done.data.damage, done.data.refund].join() === "600.00,900.00,400.00,600.00", done.data);
const viewRow = await one("SELECT late_days, late_fee::text, damage_charge::text, refund_due::text, shortfall_to_khata::text FROM tool_checkout_settlement WHERE tool_checkout_id = $1", [out.id]);
check("tool_checkout_settlement view matches app math", viewRow.late_days === 3 && viewRow.late_fee === "900.00" && viewRow.refund_due === "600.00" && viewRow.shortfall_to_khata === "0.00", viewRow);
const viewRow = await one("SELECT late_days::int AS late, refund_due::text AS refund, shortfall_to_khata::text AS shortfall FROM tool_checkout_settlement WHERE tool_checkout_id = $1", [out.id]);
check("tool_checkout_settlement view matches PDF rule (late separate, only damage from deposit)", viewRow.late === 3 && viewRow.refund === "600.00" && viewRow.shortfall === "0.00", viewRow);
check("return inspection saved to tool_inspection", (await q("SELECT stage, item FROM tool_inspection WHERE tool_checkout_id = $1 ORDER BY stage, item", [out.id])).length === 3);
const lines = await linesOf(out.id);
check("rent and late days are separate lines, damage is not paid twice", lines.map((l) => l.amount).join() === "600,900,0" && done.data.billed === "1500.00", lines);
check("taking it back twice is refused", code(await back(out.id)) === "ALREADY_RETURNED" && (await linesOf(out.id)).length === 3);
const owed = (await one("SELECT balance_due::float8 due FROM farmer_balance WHERE farmer_id = $1", [first.farmerId])).due;
check("the farmer owes ₹1,500, and the deposit is not income", owed === 1500, owed);
{
  const [told] = await q("SELECT o.body, i.invoice_no AS no, fb.balance_due::float8 AS due FROM notification_outbox o JOIN invoice i ON o.dedupe_key = 'bill_ready:' || i.id JOIN farmer_balance fb ON fb.farmer_id = i.farmer_id WHERE i.id = $1", [done.data.invoiceId]);
  check("the message says what the bill is for and what is owed", told.body.includes(told.no) && /\n- .+ = ₹/.test(told.body) && (told.due <= 0 || told.body.includes(`₹${told.due.toLocaleString("en-IN")}`)) && !/undefined|null|NaN/.test(told.body), told);
}
check("the farmer is told about the bill", (await q("SELECT 1 FROM notification_outbox WHERE dedupe_key = $1", [`bill_ready:${done.data.invoiceId}`])).length === 1);
now = await board();
check("a damaged tool is not handed out", now.store.find((t) => t.id === tool.id)?.condition === "damaged" && code(await give(await ask(), tool.id)) === "TOOL_NOT_FREE");
await send("POST", `/api/tools/${tool.id}/repaired`);
check("a repaired tool can go out again", (await board()).store.find((t) => t.id === tool.id).condition === "worn");

// ---------- A cancelled bill can be made again ----------
await send("POST", `/api/invoices/${done.data.invoiceId}/void`, { reason: "Wrong farmer name" });
check("after its bill is cancelled the tool is listed", (await board()).unbilled.some((t) => t.id === out.id));
const again = await Promise.all([1, 2].map(() => send("POST", `/api/tool-checkouts/${out.id}/bill`)));
check("it is billed again, once", again.map((r) => r.status).sort().join() === "200,409" && again.find((r) => r.status === 200).data.billed === "1500.00", again.map((r) => r.data));

// ---------- Damage beyond the deposit, a lost pump, an early return ----------
const pumpUser = await ask("water_pump");
const pump = (await board()).store.find((t) => t.kind === "water_pump");
const lost = (await give(pumpUser, pump.id)).data;
check("lost tool with ₹0 damage requires explicit confirmation and note", (await back(lost.id, { condition: "lost", damageCharge: 0 })).data.error.fields.damageNote && (await back(lost.id, { condition: "lost", damageCharge: 0, damageNote: "Missing pump" })).data.error.fields.confirmLostRefund);
const gone = await back(lost.id, { condition: "lost", damageCharge: 4500, damageNote: "Pump not returned" });
check("damage beyond the deposit is owed: ₹3,500 and 1 day's rent", gone.data.refund === "0.00" && gone.data.billed === "3800.00", gone.data);
check("a lost tool leaves the store", !(await board()).store.some((t) => t.id === pump.id));

// ---------- Forty farmers, 25 sprayers ----------
await q("UPDATE booking SET status = 'cancelled', cancel_reason = 'cleared for the test' WHERE status = 'queued' AND tool_kind IS NOT NULL");
for (const t of (await board()).out.filter((t) => t.kind === "battery_sprayer")) await back(t.id);
check("all 25 sprayers are in the store", (await board()).store.filter((t) => t.kind === "battery_sprayer").length === 25);
const later = await ask("battery_sprayer", nextDay());
const forty = [];
for (let i = 0; i < 40; i++) forty.push(await ask());
now = await board();
const list = now.waiting.filter((w) => w.kind === "battery_sprayer");
const isReady = (who) => list.find((w) => w.bookingId === who.bookingId).ready;
check("40 farmers ask, 25 can collect, 15 wait in order", forty.every((who, i) => isReady(who) === i < 25), forty.map(isReady));
check("a farmer who needs it next month does not hold one back", list[0].bookingId === later.bookingId && isReady(forty[24]));
const shelf = sprayers();
check("future pickup is blocked on the board and at checkout", !isReady(later) && code(await give(later, shelf[0].id)) === "NOT_THEIR_TURN");
check("number 26 cannot go first", code(await give(forty[25], shelf[0].id)) === "NOT_THEIR_TURN");
const gave = [];
for (let i = 0; i < 25; i++) gave.push(await give(forty[i], shelf[i].id));
check("25 are handed out", gave.every((r) => r.status === 200), gave.find((r) => r.status !== 200)?.data);
await back(gave[3].data.id);
now = await board();
check("one comes back: only the next farmer is ready", now.waiting.filter((w) => w.kind === "battery_sprayer" && w.ready && w.preferredDate === today).map((w) => w.bookingId).join() === String(forty[25].bookingId), now.waiting.slice(0, 4));
await send("POST", `/api/bookings/${forty[30].bookingId}/move-up`, { priority: 1, reason: "Whitefly is worst in this field" });
check("moving up with a reason changes who is next", (await give(forty[25], shelf[3].id)).status === 409 && (await give(forty[30], shelf[3].id)).status === 200);
await finish();
