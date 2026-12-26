# Monis: database, logins and scheduling

You own the part where a mistake breaks everything: **one machine must never be promised to two farmers.**
Read `00-TEAM-PLAN.md` first.

## Hour 0–1: accounts

- [ ] **GitHub:** private repo, add Ujjwal, Ansh and Neo.
- [ ] **Neon:** one project, plus one branch per person. Give each person only their own branch's link.
- [ ] **Vercel:** sign in with the same GitHub account and import the repo once the app is pushed. Add `DATABASE_URL` and `SESSION_SECRET`.
- [ ] **Vercel Blob:** create the photo storage.
- [ ] **Test a teammate's change:** Ansh pushes a small branch, you merge it with "Create a merge commit", and Vercel deploys it.
- [ ] Protect `main`, so nobody pushes to it by accident.

You own the Vercel account, so **you do the merges**. Keep each one small.

## Hour 0–1: setup

- [ ] Create the Next.js app with TypeScript and Tailwind.
- [ ] Copy `db/migrations/` and `db/seeds/` from odoo-makeaton.
- [ ] Before the first load, change `acres_per_bigha` from `0.2500` to `0.2750` in `0001_reference_data.sql`. Then check that the demo fields still look right.
- [ ] Write `scripts/db.mjs` using the `pg` package, with `migrate`, `seed` and `reset`. The original needs `psql`, which this laptop lacks. Run each file one statement at a time, not as one query: `0011` adds the `farmer` role and then uses it, which fails inside a single query.
- [ ] Keep the safety check that refuses to `reset` a database that isn't on localhost, unless a setting allows it.
- [ ] Set up Drizzle with one shared `pg` pool. Use Neon's **pooled** link for the app and the **direct** link for migrations.
- [ ] Run `drizzle-kit pull` to create the types.
- [ ] Build login and `requireUser(roles)`.
- [ ] Get all four logins working on the live link.

**Then tell the team they can start.**

### Login details

- One page: phone and PIN. The server reads the role and opens the right home page.
- Copy the checks from `modules/auth/auth.service.ts` and `lib/rate-limit.ts`. That limiter counts in memory, which doesn't hold across Vercel's servers, so keep the count in the database.
- Use one signed cookie: `httpOnly`, `secure`, `sameSite=lax`, valid for 12 hours. Skip their refresh tokens.
- On every request, check that the user is still active.
- **Refuse the `partner` role at login.** Don't only hide its screens.
- Farmers can sign up. If the phone number already belongs to a farmer record, staff must approve it, because we have no SMS check.
- Demo logins from the seed data: owner `9000000020`, staff `9000000021`, operators `9000000030` to `9000000039`, all with PIN `1234`. For the public link, use different PINs.

## Hour 1–4: booking

Move these from `modules/bookings/`:

| File | Notes |
|---|---|
| `bookings.service.ts` | `createBooking`, `placeBookingInSlot` |
| `availability.service.ts` | Free machines and drivers |
| `travel.ts` | 30 km/h between villages |
| `changes.service.ts` | Cancel, edit, reschedule |
| `leave.service.ts` | Driver leave |
| `queue.service.ts`, `schedule.service.ts` | Move these too, so Ujjwal can build the board |

Check these while moving them:

- [ ] Two database rules still exist: `machine_no_double_booking` and `operator_no_double_booking`.
- [ ] Error code `23P01` (overlap) becomes a friendly `409`, not a crash.
- [ ] A service books **all** its parts together: tractor, drill and driver.
- [ ] `placeBookingInSlot` picks machines by itself. Add an option to ask for **specific** machines and a driver. Re-plan needs it.
- [ ] The first job of the day has no travel time. Add the depot as the starting point.
- [ ] Any driver can be given any machine. If time allows, keep combine drivers separate.
- [ ] The two demo combines are overdue for service, so they refuse jobs. Ask Neo to fix the demo data.

### New migration

Write this in hour 1 so nobody waits for you.

```
replan               id, cause (rain | breakdown | leave), machine_id, operator_id,
                     starts_at, ends_at, note, created_by, created_at
replan_village       replan_id, village_id
replan_item          id, replan_id, booking_id, old_starts_at, new_starts_at,
                     result (moved | queued | failed), reason,
                     answer (waiting | accepted | another_time), answered_at
                     UNIQUE (replan_id, booking_id)
rainfall             village_id, rained_on, mm, entered_by
                     UNIQUE (village_id, rained_on)
booking              + continues_booking_id (unique, points to booking)
job_card             + stuck_engine_on boolean, default true
machine_type         + acres_per_hour
app_settings         mechanic_name, mechanic_phone
payment              + unique reference when method is upi
```

Two existing database rules also need a change:

- **Minimum charge:** a trigger copies it to every booking. Make it `0` when `continues_booking_id` is set, or the farmer pays the minimum twice.
- **`job_card_billable` view:** remove stuck time from the meter hours only when `stuck_engine_on` is true. If the engine was off, the meter never counted that hour.

## Hour 4–8: re-plan

One screen for rain, breakdown and leave.

**Inputs**
- Rain: villages, from, until
- Breakdown: machine, from, expected hours
- Leave: driver, from, until

### Preview: `POST /api/replans/preview`

1. Start a transaction.
2. Find affected bookings that are `scheduled` and have no job card.
3. Free their slots, then block the machine, driver or villages.
4. In queue order (`queued_at`), find each one a new slot: same time on another machine first, then later times. Search 5 days, 6 am to 8 pm, in 30-minute steps.
5. Collect the results, then **roll everything back**.

Because each new slot is really placed before the next search, two farmers can't be offered the same one.

It returns, for each booking: farmer, village, old slot, new slot, machines, driver and reason.

### Apply: `POST /api/replans`

1. Send the rows staff ticked, with their old and new slots.
2. In one transaction, lock those bookings.
3. If a booking changed since the preview, mark it `failed` and leave it alone.
4. Free the old slots, then place each new one inside its own savepoint, so one clash doesn't stop the rest.
5. If there was no free slot, set the booking back to `queued` and keep `queued_at` unchanged.
6. Save the `replan` rows, an audit record and the farmer messages in the same transaction.

**Farmer's answer:** the new slot is held straight away.
- **OK** keeps it.
- **Another time** frees the slot and puts the farmer back in their old queue place.
- **No reply** stays "waiting", and staff phone them.
- Only the first answer counts.

**Watch out:** the old `breakdown.service.ts` moves jobs immediately, with no preview. Don't leave a button that still calls it.

## Hour 4–8: mid-field breakdown

One booking can have only one job card, so don't try to put two on it. Use a linked booking.

1. The operator ends the job with acres done (4), the meter reading and a photo.
2. In one transaction: finish that job, mark the machine `under_repair`, save the breakdown, and message the mechanic, owner and staff.
3. Create a second booking for the remaining 6 acres with the **same price, same `queued_at`** and `continues_booking_id` set.
4. Find it a slot on another machine with the normal booking function.
5. Ujjwal's bill puts both jobs on one invoice.

The `UNIQUE` rule on `continues_booking_id` stops a double tap from creating two follow-on jobs.

If the acres done are zero, just reschedule. Don't create a bill.

## Done when

- [ ] Tests 1 to 6 and 12 in the team plan pass on the live link.
- [ ] Preview leaves the database exactly as it was.
- [ ] You can explain to a judge why double booking is impossible.

## If you fall behind

Give mid-field breakdown to Ujjwal at hour 4. Keep re-plan: it is our main feature.
