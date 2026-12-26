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

## ✅ Done: setup and logins

- The database loads with `npm run db:reset`. Types come from `npm run db:types`.
- Three logins: owner, staff, operator. The server checks the role on every page and API.
- Farmers have no login. `server/farmers/link.ts` makes and checks their private links.
- Still to do: get the logins working on the live link. Set `DEMO_PIN` before seeding Neon, because 1234 is refused online.

## ✅ Done: booking rules

Code: `server/scheduling/`. Test: `npm run test:booking`.

- A job books its tractor, attachment and operator together, or nothing.
- Travel time counts both ways, for machines **and** operators, starting from the depot.
- Bookings are saved one at a time, so two people can't take the same slot.
- A farmer keeps the time they first asked. Moving up needs a reason.
- Group rates win over normal rates. The price is fixed when booked.
- Soybean sowing waits for 100 mm of rain.
- Every booking saves a Hindi or English message in the same step.
- Not done: any operator can be given any machine. Keep combine drivers separate only if there's time.

The new tables are in `db/migrations/0019_replan_rain_and_splits.sql`. **Once Neon has been loaded, never edit an old migration. Add `0020` instead.**

## ✅ Done: re-plan

Code: `server/scheduling/replan.ts`. Screen: `/office/replan`. Test: `npm run test:replan`.

- Three causes: too wet (by village), machine broke down, operator away.
- **Preview** really moves the jobs in the database, then undoes it all. So staff see what would happen, and nothing is saved.
- Whoever asked first gets the first free time. A job keeps its time, machine and operator if it can.
- **Approve** checks everything again. If someone took a slot meanwhile, their booking stays and our job goes back in the queue. If a new job is now affected, staff must preview again.
- Tapping Approve twice saves once.
- Farmers get a Hindi or English message. If only the machine changed, they are not disturbed.
- On their private page, **OK** keeps the time and **Another time** puts them back in their old queue place. The first answer counts.
- A breakdown also saves a message for the mechanic.
- "Dry now", "Repaired" and "Back now" open the blocked time again early.
- A wet village can't be booked until the rain time ends.

## Next: mid-field breakdown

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
