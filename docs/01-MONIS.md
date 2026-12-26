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

## ✅ Done: mid-field breakdown

Code: `server/scheduling/stop-job.ts`. Test: `npm run test:breakdown`.

- The operator opens `/op`, taps **Machine broke down**, and enters what broke, the meter, the acres done and what went wrong.
- In one step: the job closes with 4 acres, the machine goes under repair, the mechanic's message is saved, and a linked booking for the other 6 acres gets the first free machine.
- The linked booking (`continues_booking_id`) has the **same price and the same place in the queue**.
- If only the rotavator broke, the tractor stays. If no machine is free, the rest waits in the queue.
- Sending it twice is safe: one linked booking, same answer.
- **0 acres done:** the first booking is cancelled and never billed. The new one covers the whole field.
- **Minimum charge:** a field split between two machines has none.
- Staff see the broken machine on the re-plan screen, with **Move its later jobs** and **Repaired**.

## Next: test on the live link

1. Create the Neon database and load it.
2. Set the Vercel settings from `.env.example`.
3. Run through every test in the team plan on the live link.

## Done when

- [ ] Tests 1 to 6 and 12 in the team plan pass on the live link.
- [ ] Preview leaves the database exactly as it was.
- [ ] You can explain to a judge why double booking is impossible.
