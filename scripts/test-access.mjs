// Checks logins and who may open what. Needs the demo data and a running app:
//   npm run test:access            (or: npm run test:access -- https://your-app.vercel.app)
// It signs up one test farmer, so do not run it on a database you want to keep clean.
const base = process.argv[2] ?? "http://localhost:3000";
const pin = process.env.DEMO_PIN || "1234";
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(ok ? "PASS" : "FAIL", name, ok ? "" : detail);
};
const send = (path, { cookie = "", body, method = body ? "POST" : "GET" } = {}) =>
  fetch(base + path, {
    method,
    redirect: "manual",
    headers: { cookie, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body && JSON.stringify(body),
  });
const cookieOf = (response) => response.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ");
async function login(phone, secret = pin) {
  const response = await send("/api/auth/login", { body: { phone, pin: secret } });
  return { status: response.status, cookie: cookieOf(response), raw: response.headers.getSetCookie().join(), data: await response.json() };
}

const logins = { owner: "9000000020", staff: "9000000021", operator: "9000000030", farmer: "7000000001" };
const homes = { owner: "/owner", staff: "/office", operator: "/op", farmer: "/my" };
const office = ["", "/requests", "/board", "/replan", "/review", "/khata", "/tools", "/groups", "/rain"].map((p) => `/office${p}`);
const pages = { ...Object.fromEntries(office.map((p) => [p, ["owner", "staff"]])), "/owner": ["owner"], "/owner/rates": ["owner"], "/op": ["operator"], "/my": ["farmer"], "/my/book": ["farmer"], "/my/bookings": ["farmer"] };

const cookies = {};
for (const [role, phone] of Object.entries(logins)) {
  const result = await login(phone);
  cookies[role] = result.cookie;
  check(`${role} signs in and lands on ${homes[role]}`, result.status === 200 && result.data.home === homes[role], JSON.stringify(result.data));
  check(`${role} cookie cannot be read by page scripts`, /HttpOnly/i.test(result.raw) && /SameSite=lax/i.test(result.raw));
}
for (const [page, allowed] of Object.entries(pages)) {
  for (const role of Object.keys(logins)) {
    const response = await send(page, { cookie: cookies[role] });
    const ok = allowed.includes(role) ? response.status === 200 : response.status === 307 && response.headers.get("location") === homes[role];
    check(`${role} ${allowed.includes(role) ? "opens" : "is kept out of"} ${page}`, ok, `${response.status} ${response.headers.get("location")}`);
  }
  const visitor = await send(page);
  check(`visitor is sent to login from ${page}`, visitor.status === 307 && visitor.headers.get("location") === "/login", String(visitor.status));
}
check("public queue opens without a login", (await send("/queue")).status === 200);

const giveLogin = (cookie) => send("/api/farmers/2/login", { cookie, body: { pin: "4321" } });
check("visitor API call is refused with 401", (await giveLogin("")).status === 401);
check("farmer API call is refused with 403", (await giveLogin(cookies.farmer)).status === 403);
check("operator API call is refused with 403", (await giveLogin(cookies.operator)).status === 403);
check("staff can give a farmer a login", (await giveLogin(cookies.staff)).status === 200);
const kamla = await login("7000000002", "4321");
check("that farmer signs in with the new PIN", kamla.status === 200);
await giveLogin(cookies.staff);
check("a new PIN ends the old session", (await send("/my", { cookie: kamla.cookie })).headers.get("location") === "/login");
check("staff giving a login to an unknown farmer gets 404", (await send("/api/farmers/99999999/login", { cookie: cookies.staff, body: { pin: "4321" } })).status === 404);

const [name, token] = cookies.farmer.split("=");
const parts = token.split(".");
const claims = JSON.parse(Buffer.from(parts[1], "base64url"));
const forged = Buffer.from(JSON.stringify({ ...claims, sub: "1" })).toString("base64url");
check("a changed session is refused", (await send("/owner", { cookie: `${name}=${parts[0]}.${forged}.${parts[2]}` })).headers.get("location") === "/login");
const none = Buffer.from('{"alg":"none"}').toString("base64url");
check("an unsigned session is refused", (await send("/owner", { cookie: `${name}=${none}.${forged}.` })).headers.get("location") === "/login");

check("partner login is refused", (await login("9000000023")).status === 401);
check("staff who left cannot sign in", (await login("9000000024")).status === 401);
const wrong = await login("9000000022", "0000");
const unknown = await login("9888888888", "0000");
check("wrong PIN and unknown phone look the same", wrong.status === 401 && JSON.stringify(wrong.data) === JSON.stringify(unknown.data));
check("bad input gets 400", (await login("12", "1")).status === 400);

const phone = `8${String(Date.now()).slice(-9)}`;
const person = { fullName: "Test Farmer", phone, villageId: 1, pin: "2468" };
const twice = await Promise.all([1, 2].map(() => send("/api/auth/sign-up", { body: person })));
check("signing up twice at once makes one account", twice.map((r) => r.status).sort().join() === "200,409", twice.map((r) => r.status).join());
check("a new farmer can sign in", (await login(phone, "2468")).status === 200);
check("a known farmer's number cannot be claimed", (await send("/api/auth/sign-up", { body: { ...person, phone: "7000000003" } })).status === 409);
check("a staff number cannot be claimed", (await send("/api/auth/sign-up", { body: { ...person, phone: logins.staff } })).status === 409);

const guesses = await Promise.all(Array.from({ length: 12 }, () => login("9000000039", "0000")));
check("repeated wrong PINs are blocked", guesses.filter((g) => g.status === 401).length === 8 && guesses.filter((g) => g.status === 429).length === 4, guesses.map((g) => g.status).join());
check("even the right PIN waits after that", (await login("9000000039")).status === 429);

console.log(failed ? `\n${failed} FAILED` : "\nAll passed");
process.exitCode = failed ? 1 : 0;
