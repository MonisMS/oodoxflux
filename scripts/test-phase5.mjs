import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

const read = (path) => readFileSync(path, "utf8");
const nodeRequire = createRequire(import.meta.url);
const loadTs = (relPath) => {
  const cache = new Map();
  const resolve = (fromFile, spec) => {
    const base = path.resolve(path.dirname(fromFile), spec);
    if (existsSync(`${base}.ts`)) return `${base}.ts`;
    if (existsSync(path.join(base, "index.ts"))) return path.join(base, "index.ts");
    return null;
  };
  const run = (absFile) => {
    if (cache.has(absFile)) return cache.get(absFile).exports;
    const mod = { exports: {} };
    cache.set(absFile, mod);
    const { outputText } = ts.transpileModule(readFileSync(absFile, "utf8"), {
      fileName: absFile,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    const localRequire = (spec) => {
      if (spec.startsWith(".")) {
        const target = resolve(absFile, spec);
        if (target) return run(target);
      }
      return nodeRequire(spec);
    };
    const fn = new Function("exports", "require", "module", "__filename", "__dirname", outputText);
    fn(mod.exports, localRequire, mod, absFile, path.dirname(absFile));
    return mod.exports;
  };
  return run(path.resolve(relPath));
};
let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`  ok - ${name}`);
}

console.log("Running Phase 5 pure invariants & offline guards...");

// H11: Service worker photo cache guard and cap
await (async () => {
  const swSource = read("public/sw.js");
  check("sw.js checks response.ok && !response.redirected and content-type image/", () => {
    assert.match(swSource, /response\.ok\s*&&\s*!response\.redirected/);
    assert.match(swSource, /image\//);
    assert.match(swSource, /MOST_PHOTOS\s*=\s*100/);
    assert.match(swSource, /trimCache/);
  });

  // Execute keepFirst behavior in a minimal VM sandbox.
  const store = new Map();
  const cacheObj = {
    async match(req) { return store.get(req.url) ?? undefined; },
    async put(req, res) { store.set(req.url, res); },
    async keys() { return [...store.keys()].map((url) => ({ url })); },
    async delete(req) { return store.delete(req.url); },
  };
  let fetchResult = null;
  const listeners = {};
  const sandbox = {
    URL,
    Promise,
    Set,
    self: {
      location: { origin: "https://dharti.local" },
      addEventListener: (type, fn) => { listeners[type] = fn; },
      skipWaiting: () => {},
      clients: { claim: async () => {} },
    },
    caches: {
      open: async () => cacheObj,
      keys: async () => [],
      delete: async () => true,
    },
    fetch: async () => fetchResult,
  };
  vm.runInNewContext(swSource, sandbox, { filename: "public/sw.js" });
  const dispatchPhoto = async (url, response) => {
    store.clear();
    fetchResult = response;
    let respondedWith = null;
    listeners.fetch({
      request: { url, method: "GET", mode: "no-cors" },
      respondWith: (p) => { respondedWith = p; },
    });
    assert.ok(respondedWith, `sw.js should handle ${url}`);
    return respondedWith;
  };
  const makeResp = ({ ok, redirected, contentType }) => ({
    ok,
    redirected,
    headers: { get: (k) => (k.toLowerCase() === "content-type" ? contentType : null) },
    clone() { return this; },
  });

  await dispatchPhoto("https://dharti.local/api/jobs/1/photos/2", makeResp({ ok: true, redirected: true, contentType: "image/jpeg" }));
  check("sw.js does NOT cache redirected photo response", () => assert.equal(store.size, 0));

  await dispatchPhoto("https://dharti.local/api/jobs/1/photos/3", makeResp({ ok: true, redirected: false, contentType: "text/html" }));
  check("sw.js does NOT cache non-image photo response", () => assert.equal(store.size, 0));

  await dispatchPhoto("https://dharti.local/api/jobs/1/photos/4", makeResp({ ok: false, redirected: false, contentType: "image/jpeg" }));
  check("sw.js does NOT cache non-ok photo response", () => assert.equal(store.size, 0));

  await dispatchPhoto("https://dharti.local/api/jobs/1/photos/5", makeResp({ ok: true, redirected: false, contentType: "image/jpeg" }));
  check("sw.js DOES cache valid image response", () => assert.equal(store.size, 1));
})();

// H12: Offline per-job outbox isolation & FUEL_METER_SLIP mirror
check("lib/offline/store.ts uses per-job blocked Set during flush", () => {
  const src = read("lib/offline/store.ts");
  assert.match(src, /new Set</);
  assert.doesNotMatch(src, /job\.cardId/, "legacy job_card.id workaround should be removed (D9)");
});
check("FUEL_METER_SLIP = 24 exported in shared/schemas/jobs.ts and mirrored in lib/offline/project.ts", () => {
  assert.match(read("shared/schemas/jobs.ts"), /export const FUEL_METER_SLIP\s*=\s*24/);
  assert.match(read("lib/offline/project.ts"), /FUEL_METER_SLIP/);
});

// Phase 1-4 migrations & seed invariants
check("0022 fixes tool_checkout_settlement (IST + damage-only refund) and loan EMI anchor", () => {
  const m22 = read("db/migrations/0022_phase1_settlement_and_loans.sql");
  assert.match(m22, /Asia\/Kolkata/);
  assert.match(m22, /tc\.deposit_amount\s*-\s*tc\.damage_charge/i);
  assert.match(m22, /first_tracked_due_on/);
  assert.match(m22, /emi_due_on/);
});
check("0023 adds farmer confirmation proof, tool contact log, and subsidy rejection columns", () => {
  const m23 = read("db/migrations/0023_phase3_confirm_and_calls.sql");
  assert.match(m23, /farmer_confirm_method/);
  assert.match(m23, /farmer_signature_path/);
  assert.match(m23, /last_contact_at/);
  assert.match(m23, /rejected_on/);
});
check("0024 applies IST views, CHECK constraints, and drops unused legacy tables", () => {
  const m24 = read("db/migrations/0024_phase4_hygiene_and_cleanup.sql");
  assert.match(m24, /replan_ended_after_start_chk/);
  assert.match(m24, /subsidy_claim_date_order_chk/);
  assert.match(m24, /booking_request_handled_after_received_chk/);
  assert.match(m24, /DROP VIEW IF EXISTS\s+partner_wallet/i);
  assert.match(m24, /DROP TABLE IF EXISTS\s+payment_claim/i);
  assert.match(m24, /DROP TABLE IF EXISTS\s+signup_request/i);
});
check("0004_demo_data.sql matches D1 clock hours, unified mechanic, CH-02 approved, overdue PMP-04", () => {
  const seed = read("db/seeds/0004_demo_data.sql");
  assert.match(seed, /clock_hours/);
  assert.match(seed, /Iqbal Mistri, workshop mechanic, 9000000050/);
  assert.match(seed, /PMP-04/);
  assert.match(seed, /first_tracked_due_on/);
  assert.match(seed, /emi_due_on/);
  assert.doesNotMatch(seed, /INSERT INTO partner\b/i);
});
check("0007_message_templates.sql excludes dead new_time/back_in_queue templates", () => {
  const tpl = read("db/seeds/0007_message_templates.sql");
  assert.doesNotMatch(tpl, /'new_time'/);
  assert.doesNotMatch(tpl, /'back_in_queue'/);
});
check("0001_story.sql assigns TR-05 to operator 9000000034 (not harvester operator 9000000038)", () => {
  const story = read("db/demo/0001_story.sql");
  assert.doesNotMatch(story, /TR-05[\s\S]{0,160}9000000038/);
});

// Phase 4 security invariants
check("server/api.ts enforces same-origin check (D11) and opt-in TRUST_PROXY (H10)", () => {
  const api = read("server/api.ts");
  assert.match(api, /checkSameOrigin/);
  assert.match(api, /TRUST_PROXY/);
});
check("next.config.ts sets standard security headers", () => {
  const cfg = read("next.config.ts");
  assert.match(cfg, /X-Content-Type-Options/);
  assert.match(cfg, /X-Frame-Options/);
  assert.match(cfg, /Referrer-Policy/);
});

// Phase 5 UI & cleanup invariants
check("components/ComingSoon.tsx has been deleted", () => {
  assert.equal(existsSync("components/ComingSoon.tsx"), false);
});
check("Public queue filters replanCause by open replans only", () => {
  const pq = read("server/requests/public-queue.ts");
  assert.match(pq, /rp\.ended_at IS NULL AND rp\.ends_at > now\(\)/);
});
check("ReplanJob and recentReplans support Hindi names and open-first ordering", () => {
  assert.match(read("shared/schemas/replan.ts"), /serviceNameHi\?:/);
  assert.match(read("shared/schemas/replan.ts"), /villageNameHi\?:/);
  assert.match(read("server/scheduling/replan.ts"), /ORDER BY \(r\.ended_at IS NULL AND r\.ends_at > now\(\)\) DESC/);
});
check("AppShell mobile dock includes owner route for owner role", () => {
  assert.match(read("components/AppShell.tsx"), /"owner"/);
});
check("DemoLogin surfaces non-500 status errors instead of masking 404/429", () => {
  const src = read("app/login/DemoLogin.tsx");
  assert.doesNotMatch(src, /catch\s*\{\s*setProblem\("SERVER_ERROR"\)/);
});

// Phase 2 pure runtime & invariant checks
const money = loadTs("shared/money.ts");
check("shared/money.ts handles scientific notation in toScaled and rupees()", () => {
  assert.equal(money.toScaled("1e21", 2), 10n ** 23n);
  assert.equal(money.toScaled("1e+21", 0), 10n ** 21n);
  assert.equal(money.toScaled("1e-7", 2), 0n);
  assert.equal(money.toScaled("1e-7", 7), 1n);
  assert.equal(money.toScaled("5e-3", 2), 1n);
  assert.equal(money.toScaled("-2.5e-2", 2), -3n);
  assert.equal(money.toScaled("1.5e+2", 2), 15000n);
  assert.equal(money.toScaled(".5e1", 2), 500n);
  assert.equal(money.toScaled("0e10000", 2), 0n);
  assert.equal(money.rupees(1e21), "₹1,00,00,00,00,00,00,00,00,00,000");
  assert.equal(money.rupees("1e21"), "₹1,00,00,00,00,00,00,00,00,00,000");
  assert.equal(money.rupees(1e-7), "₹0");
  assert.equal(money.rupees(-1e-7), "₹0");
  assert.equal(money.rupees("-2.5e-2"), "-₹0.03");
  assert.equal(money.rupees("abc"), "abc");
});

const bookingsSchema = loadTs("shared/schemas/bookings.ts");
const groupsSchema = loadTs("shared/schemas/groups.ts");
check("bookingCreateSchema & groupBookingSchema normalize blanks, validate mobile, and require bookedByName", () => {
  const baseBooking = { farmerId: 1, serviceId: 1, fieldId: 1, crop: "wheat", preferredDate: "2026-12-27" };
  const blankBooking = bookingsSchema.bookingCreateSchema.parse({ ...baseBooking, bookedByName: "   ", bookedByPhone: "  " });
  assert.equal(blankBooking.bookedByName, undefined);
  assert.equal(blankBooking.bookedByPhone, undefined);
  const validBooking = bookingsSchema.bookingCreateSchema.parse({ ...baseBooking, bookedByName: "  Sarpanch  ", bookedByPhone: " 9876543210 " });
  assert.equal(validBooking.bookedByName, "Sarpanch");
  assert.equal(validBooking.bookedByPhone, "9876543210");
  assert.equal(bookingsSchema.bookingCreateSchema.safeParse({ ...baseBooking, bookedByName: "Sarpanch", bookedByPhone: "1234567890" }).success, false);
  assert.equal(bookingsSchema.bookingCreateSchema.safeParse({ ...baseBooking, bookedByName: "   ", bookedByPhone: "9876543210" }).success, false);

  const baseGroup = { serviceId: 1, preferredDate: "2026-12-27", rows: [{ farmerId: 1, fieldId: 1, crop: "wheat" }] };
  const blankGroup = groupsSchema.groupBookingSchema.parse({ ...baseGroup, bookedByName: "", bookedByPhone: "  " });
  assert.equal(blankGroup.bookedByName, undefined);
  assert.equal(blankGroup.bookedByPhone, undefined);
  assert.equal(groupsSchema.groupBookingSchema.safeParse({ ...baseGroup, bookedByPhone: "9876543210" }).success, false);
  assert.equal(groupsSchema.groupBookingSchema.safeParse({ ...baseGroup, bookedByName: "Leader", bookedByPhone: "5876543210" }).success, false);
  assert.equal(groupsSchema.groupBookingSchema.safeParse({ ...baseGroup, bookedByName: "Leader", bookedByPhone: "9876543210" }).success, true);
});

check("Phase 2 server & seed guards are in place", () => {
  assert.match(read("server/requests/straw-reaper.ts"), /REOPENED_FOLLOWUP_NOTE/);
  assert.match(read("server/jobs/review.ts"), /REOPENED_FOLLOWUP_NOTE/);
  assert.match(read("server/jobs/review.ts"), /WITH RECURSIVE up AS/);
  assert.match(read("app/api/machines/[id]/fuel/route.ts"), /FUEL_METER_SLIP/);
  assert.match(read("app/api/machines/[id]/fuel/route.ts"), /jobs\.errors\.meterTooHigh/);
  assert.doesNotMatch(read("lib/offline/project.ts"), /METER_TOO_HIGH.*meterStart/);
  assert.doesNotMatch(read("server/jobs/index.ts"), /METER_TOO_HIGH[\s\S]{0,120}meterStart/);
  assert.match(read("server/rates/pay.ts"), /toPaise\(row\.amount\)\s*!==\s*toPaise\(input\.amount\)/);
  assert.match(read("server/messages/sms.ts"), /case "breakdown_delay":/);
  assert.doesNotMatch(read("server/business/diesel.ts"), /SELECT \* FROM \(/);
  const seed = read("db/seeds/0004_demo_data.sql");
  assert.doesNotMatch(seed, /1000 - c\.late_days \* 300 - c\.damage_charge/);
  assert.match(seed, /minimum_charge_adjustment/);
  assert.match(seed, /billable_amount/);
  assert.match(seed, /late days/);
  assert.match(read("scripts/test-business.mjs"), /category <> 'loan_emi'/);
  assert.match(read("scripts/test-rates.mjs"), /NOT EXISTS \(SELECT 1 FROM operator_payout/);
  assert.match(read("scripts/test-reminders.mjs"), /AT TIME ZONE 'Asia\/Kolkata'\)::date/);
});

// Phase 3 UI & offline guards
check("Phase 3 frontend, offline, and HTML nesting guards are in place", () => {
  const jobScreen = read("app/(operator)/op/jobs/[id]/JobScreen.tsx");
  assert.match(jobScreen, /#ffffff/);
  assert.match(jobScreen, /devicePixelRatio/);
  assert.match(jobScreen, /onLostPointerCapture/);
  assert.match(jobScreen, /toggleDisagree/);
  assert.match(jobScreen, /setHasStroke\(false\)/);

  const waiting = read("app/(operator)/op/jobs/[id]/Waiting.tsx");
  assert.match(waiting, /entry\.action === "agree"/);
  assert.match(waiting, /offline\.agreeRefused/);

  const requests = read("app/(office)/office/requests/RequestsScreen.tsx");
  assert.doesNotMatch(requests, /if \(!audioFailed\)\s*\{\s*setAudioFile\(null\)/);
  assert.match(requests, /audioVersions/);
  assert.match(requests, /voice-note\?v=/);

  const messages = read("app/(office)/office/messages/MessageList.tsx");
  assert.match(messages, /open\.isError/);
  assert.match(messages, /retry\.isError/);
  assert.match(messages, /open\.reset\(\)/);
  assert.match(messages, /retry\.reset\(\)/);
  assert.match(messages, /messages\.emptySent/);
  assert.match(messages, /messages\.emptyFailed/);
  assert.match(messages, /window\.open\("", "_blank"\)/);
  assert.match(messages, /popup\.opener = null/);

  const tools = read("app/(office)/office/tools/ToolsScreen.tsx");
  assert.match(tools, /smsLink\(row\.phone, rawText, isIOS\)/);
  assert.doesNotMatch(tools, /sms:\+91\$\{row\.phone\}\?body=/);
  assert.match(tools, /damageValid/);

  const billSheet = read("components/BillSheet.tsx");
  assert.doesNotMatch(billSheet, /<dl[^>]*>\s*<div className="font-semibold">/);
});

console.log(`PASS test-phase5: ${passed} checks passed.`);
