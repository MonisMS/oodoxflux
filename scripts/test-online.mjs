// Checks paying online, with a stand-in for Razorpay: a payment counts once, for the right farmer, even when their phone never reports it.
//   npm run test:online     with the app running on a LOCAL database, started with
//   RAZORPAY_KEY_ID=rzp_test_check RAZORPAY_KEY_SECRET=check RAZORPAY_URL=http://localhost:4598
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import { base, check, code, finish, one, q, send } from "./test-help.mjs";

const orders = new Map();
let down = false;
const paymentsOf = (id) => orders.get(id).payments;
const allPayments = () => [...orders.values()].flatMap((order) => order.payments);
const fake = createServer(async (request, response) => {
  let text = "";
  for await (const part of request) text += part;
  const [, , kind, id, more] = request.url.split("/");
  const answer = (status, body) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  if (down) return answer(500, {});
  if (kind === "orders" && request.method === "POST") {
    const order = { ...JSON.parse(text), id: `order_${orders.size + 1}T${Date.now()}`, payments: [] };
    orders.set(order.id, order);
    return answer(200, order);
  }
  if (kind === "orders" && more === "payments") return answer(200, { items: paymentsOf(id) });
  if (kind === "orders") return answer(200, orders.get(id));
  const payment = allPayments().find((each) => each.id === id);
  if (more === "capture") payment.status = "captured";
  return answer(200, payment);
});
await new Promise((ready) => fake.listen(4598, ready));

const linkOf = async (farmerId) => {
  const { v } = await one("SELECT link_version AS v FROM farmer WHERE id = $1", [farmerId]);
  return `${farmerId}-${v}-${createHmac("sha256", process.env.SESSION_SECRET).update(`farmer-link:${farmerId}:${v}`).digest("base64url").slice(0, 22)}`;
};
const owing = await Promise.all((await q("SELECT farmer_id::int AS id FROM farmer_balance WHERE balance_due >= 100 ORDER BY farmer_id LIMIT 5")).map(async ({ id }) => ({ id, token: await linkOf(id) })));
const due = async ({ id }) => Math.round(Number((await one("SELECT balance_due AS due FROM farmer_balance WHERE farmer_id = $1", [id])).due) * 100);
const start = ({ token }) => send("POST", `/api/f/${token}/pay`, undefined, "");
/** The farmer pays in Razorpay's window. */
const payAt = (orderId, more = {}) => {
  const payment = { id: `pay_${allPayments().length + 1}T${Date.now()}`, order_id: orderId, amount: orders.get(orderId).amount, currency: "INR", status: "captured", method: "netbanking", ...more };
  paymentsOf(orderId).push(payment);
  return { orderId, paymentId: payment.id, signature: createHmac("sha256", "check").update(`${orderId}|${payment.id}`).digest("hex") };
};
const done = ({ token }, paid) => send("POST", `/api/f/${token}/pay/done`, paid, "");
const open = async ({ token }) => (await fetch(`${base}/f/${token}`)).status;
const [first, second, third, fourth, fifth] = owing;

{
  const owes = await due(first);
  const order = (await start(first)).data;
  check("the order is for everything the farmer owes", order.amount === owes, [order, owes]);
  const paid = payAt(order.orderId);
  check("a made-up signature is refused", code(await done(first, { ...paid, signature: "0".repeat(64) })) === "PAYMENT_NOT_FOUND" && (await due(first)) === owes);
  check("another farmer cannot use this payment", code(await done(second, paid)) === "PAYMENT_NOT_FOUND");
  await Promise.all([done(first, paid), done(first, paid)]);
  await open(first);
  check("reported twice and opened again, it counts once", (await due(first)) === 0, await due(first));
}
{
  // "a reminder until it is paid": this farmer paid, and closed the page before it could tell us.
  payAt((await start(second)).data.orderId, { status: "authorized" });
  check("the page opens", (await open(second)) === 200);
  check("a payment whose page was closed is found when the farmer comes back", (await due(second)) === 0, await due(second));
}
{
  payAt((await start(third)).data.orderId);
  const again = await start(third);
  check("a farmer who has just paid is not asked to pay a second time", code(again) === "NOTHING_DUE" && (await due(third)) === 0, again.data);
}
{
  payAt((await start(fourth)).data.orderId);
  await send("POST", "/api/reminders");
  check("it is found before reminders go out, so nobody is reminded of a paid bill", (await due(fourth)) === 0, await due(fourth));
  const [payment] = await q("SELECT id::int, amount FROM payment WHERE farmer_id = $1 ORDER BY id DESC LIMIT 1", [fourth.id]);
  await send("POST", `/api/payments/${payment.id}/cancel`, { reason: "Paid back at the bank" });
  await open(fourth);
  check("a payment the office cancelled does not come back", (await due(fourth)) > 0);
}
{
  const owes = await due(fifth);
  const { orderId } = (await start(fifth)).data;
  payAt(orderId, { status: "failed" });
  await open(fifth);
  check("a payment that failed is not counted", (await due(fifth)) === owes);
  down = true;
  check("with Razorpay down the farmer's page still opens, and reminders still go out", (await open(fifth)) === 200 && (await send("POST", "/api/reminders")).status === 200);
}
fake.close();
await finish();
