# Dharti: team plan

Read this first. Then open your own file: `01-MONIS.md`, `02-UJJWAL.md`, `03-ANSH.md` or `04-NEO.md`.

**Problem statement:** `Agri_Equipment_Rental_Management_System.pdf`. If this plan and the PDF disagree, the PDF wins.
**Status:** nothing is built yet. We have read odoo-makeaton's code but not run it, so expect some surprises when moving it.

## 1. What we are building

One app for a farm machine rental business, with four logins.

**The story we must be able to show:**

1. A farmer asks for a combine harvester. The request goes into a fair queue.
2. Staff give it a machine and driver. The same machine can't be promised twice.
3. It rains. Staff preview a new plan, approve it, and the farmer accepts the new time.
4. The machine breaks after 4 of 10 acres. A second machine finishes the other 6.
5. The farmer disputes the work, staff settle it, and one correct bill goes out.
6. The farmer pays part of it. The owner sees income and dues.

Everything else is less important than this story.

## 2. Tech stack

| Part | Choice |
|---|---|
| App and server | Next.js (App Router), TypeScript |
| Screens | React 19, Tailwind 4, TanStack Query, react-hook-form |
| Languages | Hindi and English with react-i18next |
| Database | PostgreSQL on Neon |
| Database code | Drizzle, with the `drizzle-orm/node-postgres` driver |
| Input checks | Zod |
| Login | Phone + PIN, `bcryptjs` hash, signed httpOnly cookie |
| Photos | Vercel Blob |
| Hosting | Vercel |
| Voice (only if time remains) | Gemini |

**Why `node-postgres`:** it runs full transactions, and the same code works with Neon and with a normal database on the demo laptop. We earlier said `neon-serverless`; use this instead. Never use `neon-http`: it can't run the re-plan preview.

## 3. What we reuse

Source: `odoo-makeaton/agri-rental-mgmt`, commit `053fc5d`.

| Take | From | Work needed |
|---|---|---|
| Database rules | `db/migrations/`, `db/seeds/` | Almost none |
| Input checks | `packages/shared/src/schemas/` | Copy, fix imports |
| Screens | `apps/web/src/features/` | Fix page links and data calls |
| Shared UI | `apps/web/src/components/`, `lib/ui.ts`, `locales/` | Copy, fix imports |
| Business logic | `apps/api/src/modules/*/*.service.ts` and `*.queries.ts` | Kysely to Drizzle |
| API routes | `*.routes.ts` | Rewrite as `route.ts` files |

Leave out: partners, wallet, sign-up approvals, share links, payment claims, live event stream.

**Moving a query.** Most booking code is plain SQL, so it changes very little:

```ts
// Before (Kysely)
const rows = (await sql<Row>`SELECT * FROM booking WHERE id = ${id}`.execute(trx)).rows;
// After (Drizzle)
const rows = (await trx.execute(sql`SELECT * FROM booking WHERE id = ${id}`)).rows;
```

Queries written as `db.selectFrom(...)` must be rewritten, either in Drizzle or as plain SQL.

## 4. Folders and owners

```
app/
  login/                     Monis
  (owner)/owner/             Neo       Business, rates and pay
  (office)/office/
    requests/  groups/  rain/   Ansh
    board/                   Ujjwal    board and queue
    replan/                  Monis
    review/  khata/          Ujjwal    disputes, bills, payments
    tools/  alerts/          Neo
  (operator)/op/             Ujjwal
  (farmer)/my/               Ansh
  queue/                     Ansh      public page, no login
  api/                       same owner as the screen it serves
server/
  db/  auth/                 Monis
  scheduling/                Monis     booking, availability, travel, leave, re-plan
  jobs/  billing/            Ujjwal
  requests/  farmers/  rain/ Ansh
  tools/  owner/  messages/  Neo
shared/schemas/              whoever owns the feature
components/  locales/        shared: say so in chat before changing
db/migrations/               Monis only
db/seeds/                    Neo, with Monis checking
```

**Change files outside your area only after asking the owner.**

## 5. Screens and access

| Login | Screens | Opens at |
|---|---|---|
| Owner | Business, Rates and pay, plus all staff screens | `/owner` |
| Staff | Requests, Board and queue, Re-plan, Job review and bills, Tools | `/office` |
| Operator | My jobs, Do a job | `/op` |
| Farmer | Book, My bookings and bills | `/my` |
| Nobody | Login, sign-up, public queue | `/login`, `/queue` |

Every API route checks two things on the server:

1. **Role:** is this login allowed here?
2. **Record owner:** does this job or bill belong to this operator or farmer?

Hiding a menu item is not security.

## 6. Shared functions

**Agree these in hour 1.** Ansh and Neo call them and never write their own versions.

| Function | Owner | What it does |
|---|---|---|
| `requireUser(roles)` | Monis | Returns the signed-in user, or refuses |
| `withTransaction(fn)` | Monis | Runs steps together: all succeed or none do |
| `createBooking(tx, input, actor)` | Monis | Adds to the queue, or books if a slot is given |
| `findAvailability(tx, input)` | Monis | Free machines and drivers, with travel time |
| `rescheduleBooking(tx, id, slot, actor)` | Monis | Moves a job safely |
| `answerNewTime(tx, itemId, answer, farmer)` | Monis | Farmer says OK or asks for another time |
| `createInvoice(tx, farmerId, jobCardIds, actor)` | Ujjwal | One bill for one or more agreed jobs |
| `recordPayment(tx, input, actor)` | Ujjwal | Cash or UPI against the farmer's account |
| `queueMessage(tx, input)` | Neo | Saves a Hindi or English message |
| `rainTotal(tx, villageId, date)` | Ansh | mm of rain since 1 June |

Anything that writes takes `tx`, so several steps can share one transaction.

**API errors** always look like this:

```json
{ "error": { "code": "SLOT_NOT_FREE", "message": "That tractor was just booked", "fields": {} } }
```

`400` bad input · `401` not signed in · `403` not allowed · `404` not found · `409` clash or already done.

## 7. Business rules

| Rule | Decision | Source |
|---|---|---|
| Rotavator | ₹1,000 per hour, tractor + rotavator + driver | PDF |
| Seed drill | ₹900 per acre, tractor + drill + driver | PDF |
| Combine | ₹2,000 per acre, combine + driver | PDF |
| Small tools | ₹300 per day, ₹1,000 deposit | PDF |
| GST | None, and the bill says so | PDF |
| Straw reaper | ₹1,200 per acre | **Our assumption** |
| Operator pay | ₹130 to ₹180 per hour in the demo data | **Our assumption** |
| Bigha | 0.275 acre, editable by district, so 12 bigha = 3.3 acres | **Our assumption** |
| Working day | 6 am to 8 pm | **Our assumption** |
| Stuck time | Recorded and not billed | **Our choice** |
| Late tool days | ₹300 per day, on a separate line | **Our assumption** |

- **Queue:** the first request is first in line for that service. Moving someone up needs a written reason. Rain or a breakdown never costs a farmer their place.
- **Price:** fixed when the booking is made. Later price changes don't touch it.
- **Bill:** only after the farmer agrees, or staff settle the dispute.
- **Area:** the saved field size and the acres actually worked are separate. Never overwrite one with the other.
- **Time:** store UTC. Show times and work out days in `Asia/Kolkata`.
- **Money:** use `numeric` in the database and strings in the code. Never use JavaScript decimals for money.

If a judge asks about an assumption, say it is ours and show that it can be changed.

## 8. New database tables

Monis adds these on top of the existing tables, in one migration.

| Change | Used for |
|---|---|
| `replan` | One rain, breakdown or leave event |
| `replan_item` | Old slot, new slot, result and farmer's answer for each booking |
| `rainfall` | mm of rain per village and date, one row each |
| `booking.continues_booking_id` | Links the 6-acre job to the 4-acre job |
| `job_card.stuck_engine_on` | Stops stuck time being removed twice |
| `app_settings` | Mechanic's name and phone |
| `login_attempt` | Counts wrong PINs |

Already in the old database: `rental_service.engine_hours_per_acre` (suggests how long a job takes) and a unique rule for UPI references.

Need another column? Ask Monis. Don't add it yourself.

## 9. Timeline

| Hours | Monis | Ujjwal | Ansh | Neo |
|---|---|---|---|---|
| **0–1** | Accounts, app, database, logins | Read job and billing code, agree functions | Farmer screen layouts | Hindi text, demo data |
| **1–4** | Booking, availability, new tables | Board, operator job, bill | Requests, farmer booking | Messages, tools, Business page |
| **4** | **Checkpoint: request to paid bill works on the live link** | | | |
| **4–8** | Re-plan, mid-field breakdown | Disputes, payments, two-part bill | Replies, groups, queue, rain | Alerts, reminders, pay, EMIs |
| **8** | **No new features** | | | |
| **8–10** | Test and fix | Test and fix | Test farmer and operator phones | Reset command, test owner pages |
| **10–12** | Rehearse | Rehearse | Rehearse | Record the backup video |

**If the hour 4 checkpoint fails,** drop these in order: voice, EMIs and subsidy, operator pay, group booking. If Monis is behind, Ujjwal takes mid-field breakdown.

## 10. Working together

**Git**
1. `main` is always the live app. Never push to it directly.
2. Use branches like `ansh/requests`. Merge something small every hour or two.
3. Before asking for a merge, run `npm run typecheck && npm run build`.
4. Monis merges with **"Create a merge commit"**, not squash. On Vercel's free plan the person who made the commit must own the Vercel account, so other people's commits can be blocked. Test this in hour 1.
5. Monis reviews billing code. Ujjwal reviews booking code.

**Database**
- Each person has their own Neon branch. The live app uses `main`.
- Change the database only through files in `db/migrations/`.
- **Never run `drizzle-kit push`.** It can miss or remove our no-double-booking rule. After a migration, run `drizzle-kit pull` to refresh the types.

**Secrets:** keep `DATABASE_URL`, `SESSION_SECRET` and `BLOB_READ_WRITE_TOKEN` in `.env.local` and in Vercel. Never put them in Git or the group chat.

**Using AI to write code:** give it this file and your own file. Read what it writes, because judges may ask any of us how it works.

## 11. A feature is done when

- It works on the live link, not only on your laptop.
- It works on a phone screen.
- The wrong login is refused.
- Tapping the button twice doesn't save twice.
- The error message tells the user what to do.
- It shows in Hindi, if farmers or operators see it.

## 12. Tests before the demo

| # | Test | Expected | Owner |
|---|---|---|---|
| 1 | Two staff book the last tractor at the same moment | Only one succeeds | Monis |
| 2 | Rotavator and seed drill jobs both want Tractor 3 | Second is refused | Monis |
| 3 | Next job is 45 minutes away and starts at once | Refused | Monis |
| 4 | Someone books a slot while a re-plan preview is open | That booking is not overwritten | Monis |
| 5 | A rained-off job has no free slot | Back to its old queue place | Monis |
| 6 | Combine breaks after 4 of 10 acres | 4 + 6 acres, one bill of ₹20,000 | Monis, Ujjwal |
| 7 | Operator taps "Finish" twice, or resends after losing signal | One job, one bill | Ujjwal |
| 8 | Farmer disputes | Can't be billed until settled | Ujjwal |
| 9 | Rotavator: 5 meter hours, 1 hour stuck with the engine on | Bill for 4 hours, meter goes up 5 | Ujjwal |
| 10 | Owner changes a price after booking | Old booking keeps its price | Neo |
| 11 | Farmer changes the bill number in the link | Refused | Ujjwal |
| 12 | Operator opens an owner page or API | Refused | Monis |
| 13 | Farmer enters 12 bigha | Saved as 3.3 acres | Ansh |
| 14 | Soybean sowing before 100 mm of rain | Waits, with the reason shown | Ansh |
| 15 | Sprayer 3 days late with ₹400 damage | ₹900 late, ₹400 damage, ₹600 deposit back | Neo |
| 16 | Harvest finishes twice | One straw reaper request | Neo |

In test 6, make sure the 4 and 6 acres are at ₹2,000 per acre.

## 13. Demo

1. **Two windows:** two staff book the same tractor. One is refused.
2. **Rain:** mark two villages too wet, preview, approve.
3. **Farmer's phone:** the Hindi message appears. They accept the new time.
4. **Breakdown:** the combine stops at 4 acres. A second one finishes.
5. **Dispute and bill:** staff settle it and one clear bill goes out.
6. **Owner:** income, idle machines and dues by village.

**Before our turn:** reset the demo data and open the live link a few minutes early, because free Neon sleeps after 5 minutes without use.
**If something fails:** mobile hotspot, then the laptop copy, then the video.

**Be honest with judges**
- We started from an existing project and added re-planning, farmer replies and mid-field breakdown.
- Messages show inside the app. We don't send WhatsApp messages automatically.
- Staff type in missed calls.
