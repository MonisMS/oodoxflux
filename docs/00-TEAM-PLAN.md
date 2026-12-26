# Dharti: team plan

Read this first. Then open your own file: `01-MONIS.md`, `02-UJJWAL.md`, `03-ANSH.md` or `04-NEO.md`.

**Problem statement:** `Agri_Equipment_Rental_Management_System.pdf`. If this plan and the PDF disagree, the PDF wins.
**Built so far:** the database, three logins, private farmer links, the booking rules, the re-plan screen and mid-field breakdown. Every menu page exists as a placeholder with its builder's name. See `README.md` to run it.

## 1. What we are building

One app for a farm machine rental business, with three logins: owner, staff and operator.

**Farmers have no login.** The PDF doesn't ask for one. They call or send voice notes, and get messages. Each message has a private link that opens only their own bookings and bills.

**The story we must be able to show:**

1. A farmer calls for a combine harvester. The request goes into a fair queue, and they get a Hindi message.
2. Staff give it a machine and driver. The same machine can't be promised twice.
3. It rains. Staff preview a new plan and approve it. The farmer opens the link and accepts the new time.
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

Leave out: partners, wallet, farmer login, sign-up approvals, payment claims, live event stream.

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
    requests/  farmers/  groups/  rain/   Ansh
    board/                   Ujjwal    board and queue
    replan/                  Monis
    review/  khata/          Ujjwal    disputes, bills, payments
    tools/  machines/        Neo       machines = service and spare parts
    messages/                Neo       every message, with a WhatsApp button
  (operator)/op/             Ujjwal
  f/[token]/                 Ansh      a farmer's private page, no login
  queue/                     Ansh      public page, no login
  api/                       same owner as the screen it serves
server/
  db/  auth/                 Monis
  scheduling/                Monis     booking, availability, travel, leave, re-plan
  jobs/  billing/            Ujjwal
  requests/  farmers/  rain/ Ansh
  tools/  owner/  messages/  Neo
  machines/                  Neo       service and spare parts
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
| Staff | Requests, Farmers, Board and queue, Re-plan, Job review, Bills and payments, Tools, Service and parts, Groups, Rain, Messages | `/office` |
| Operator | My jobs, Do a job | `/op` |
| Farmer's private link | Their bookings, new times and bills | `/f/...` |
| Nobody | Login, public queue, the owner's shared numbers | `/login`, `/queue` |

Every API route checks two things on the server:

1. **Role:** is this login allowed here?
2. **Record owner:** does this job belong to this operator? On a farmer's link, does this row belong to that farmer?

Hiding a menu item is not security.

## 6. Shared functions

**Agree these in hour 1.** Ansh and Neo call them and never write their own versions.

| Function | Owner | What it does |
|---|---|---|
| `requirePage(roles)`, `api(roles, fn)` | Monis ✅ | Lets in the right logins only |
| `withTransaction(fn)` | Monis ✅ | Runs steps together: all succeed or none do |
| `createBooking(tx, input, actor)` | Monis ✅ | Adds to the queue, or books if a slot is given. Sends the Hindi message too |
| `findAvailability(db, input)` | Monis ✅ | Free machines and operators, with travel time |
| `rescheduleBooking(tx, id, slot, actor)` | Monis ✅ | Gives a waiting booking a time, or moves it |
| `cancelBooking`, `updateBooking`, `jumpQueue`, `addLeave` | Monis ✅ | Other changes to a booking or an operator |
| `readFarmerLink(db, token)` | Monis ✅ | The farmer a private link belongs to |
| `previewReplan`, `applyReplan`, `endReplan` | Monis ✅ | Rain, breakdown and leave |
| `stopJob`, `runningJobs`, `machineRepaired` | Monis ✅ | A machine breaks in the middle of a field |
| `queueMessageToPhone(tx, input)` | Monis ✅ | A message to someone who isn't a farmer, like the mechanic |
| `answerNewTime(tx, itemId, answer, farmerId)` | Monis ✅ | Farmer says OK or asks for another time |
| `createInvoice(tx, farmerId, jobCardIds, actor)` | Ujjwal | One bill for one or more agreed jobs |
| `recordPayment(tx, input, actor)` | Ujjwal | Cash or UPI against the farmer's account |
| `queueMessage(tx, input)` | Neo ✅ | Saves a Hindi or English message with the private link |
| `rainTotal(db, villageId, date)` | Ansh ✅ | mm of rain since the last 1 June |

✅ means it is built and tested. The board and forms can use the ready APIs: `/api/bookings`, `/api/availability`, `/api/queue`, `/api/schedule`.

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
| Driving | 30 km/h, and the day starts at a depot in Indore | **Our assumption** |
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
| `app_settings` | Mechanic's name and phone, and where the depot is |
| `farmer.link_version` | Stops a farmer's old private links |
| `booking.tool_kind` | Separate waiting lists for sprayers and pumps |
| `login_attempt` | Counts wrong PINs |

Already in the old database: `rental_service.engine_hours_per_acre` (suggests how long a job takes) and a unique rule for UPI references.

Need another column? Ask Monis. Don't add it yourself.

## 9. Timeline

| Hours | Monis | Ujjwal | Ansh | Neo |
|---|---|---|---|---|
| **0–1** | Accounts, app, database, logins | Read job and billing code, agree functions | Farmer page layout | Hindi text, demo data |
| **1–4** | Booking, availability, re-plan | Board, operator job, bill | Requests with audio, farmers and fields | Messages, tools, service and parts |
| **4** | **Checkpoint: request to paid bill works on the live link** | | | |
| **4–8** | Mid-field breakdown, help others | Disputes, payments, two-part bill | Farmer page, groups, public queue, rain | Business page and sharing, alerts, reminders, pay, EMIs |
| **8** | **No new features** | | | |
| **8–10** | Test and fix | Test and fix | Test farmer page and operator phones | Reset command, test owner pages |
| **10–12** | Rehearse | Rehearse | Rehearse | Record the backup video |

**If the hour 4 checkpoint fails,** drop these in order: AI voice, EMIs and subsidy, operator pay. The PDF asks for all of them except AI voice, so cut only if we must. If Monis is behind, Ujjwal takes mid-field breakdown.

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
| 11 | Farmer changes the number in their private link | Not found | Monis |
| 12 | Operator opens an owner page or API | Refused | Monis |
| 13 | Farmer enters 12 bigha | Saved as 3.3 acres | Ansh |
| 14 | Soybean sowing before 100 mm of rain | Waits, with the reason shown | Ansh |
| 15 | Sprayer 3 days late with ₹400 damage | ₹900 late, ₹400 damage, ₹600 deposit back | Neo |
| 16 | Harvest finishes twice | One straw reaper request | Neo |
| 17 | Use the last belt from the store | Low-stock warning appears | Neo |
| 18 | Owner switches off a shared link | It stops opening | Neo |
| 19 | 40 farmers want a sprayer, 25 are in the store | The rest wait in order | Neo |

In test 6, make sure the 4 and 6 acres are at ₹2,000 per acre.

**Final check:** go through the PDF scene by scene. Every bold line must have one working screen.

## 13. Demo

1. **Two windows:** two staff book the same tractor. One is refused.
2. **Rain:** mark two villages too wet, preview, approve.
3. **Farmer's phone:** staff send the Hindi message on WhatsApp. The farmer opens the link and accepts the new time.
4. **Breakdown:** the combine stops at 4 acres. A second one finishes.
5. **Dispute and bill:** staff settle it and one clear bill goes out.
6. **Owner:** income, idle machines and dues by village.

**Before our turn:** reset the demo data and open the live link a few minutes early, because free Neon sleeps after 5 minutes without use.
**If something fails:** mobile hotspot, then the laptop copy, then the video.

**Be honest with judges**
- We started from an existing project and added re-planning, farmer replies and mid-field breakdown.
- The app writes each message. Staff send it with one tap on a WhatsApp button; it isn't automatic.
- Staff type in missed calls.
