# Ujjwal: board, jobs and money

You own the path from a scheduled job to a paid bill.
Read `00-TEAM-PLAN.md` first.

## Hour 0–1: before the app is ready

- [ ] Read `modules/job-cards/`, `modules/billing/` and `features/jobs/` in odoo-makeaton.
- [ ] Agree the inputs and outputs of `createInvoice` and `recordPayment` with Monis.
- [ ] Sketch the operator job screens for a phone.

## Hour 1–4: the basics

### Board and queue: `/office/board`

Copy from `features/bookings/`: `BookingBoardPage`, `DayGrid`, `QueueTable`, `BookingForm`, `BookingActions`.

- One row for each machine and each driver, from 5 am to 8 pm. Work starts at 6 am, so the drive to a 6 am job must show before it.
- Travel time, repairs and leave each look different.
- Refresh every 5 seconds with TanStack Query's `refetchInterval`, instead of the old live stream.
- Moving someone up the queue needs a reason, and the reason is shown.
- Fill in the suggested job length. Staff can change it.
- Use the ready APIs: `/api/schedule?date=`, `/api/queue`, `/api/availability`, `/api/bookings` and its `/reschedule`, `/cancel` and `/move-up`. `/api/queue` already gives `suggestedHours`.

### Operator job: `/op`

Copy from `features/jobs/`: `JobsPage`, `JobPage`, `StartJobForm`, `FinishJobForm`, `PhotoUploader`, `FuelForm`, `ConfirmPanel`.
Server logic: `modules/job-cards/` and `modules/fuel/`.

| Step | What is saved |
|---|---|
| Start | Start meter |
| During | Stuck minutes, reason, and whether the engine was on |
| During | Diesel: litres and cost, linked to the machine **and** the job |
| Finish | End meter, acres done, at least one photo of the finished field |
| Agree | The farmer agrees or disputes **on the operator's phone** |

- [ ] An operator sees only their own jobs. Check this on the server.
- [ ] The end meter can't be lower than the start.
- [ ] Big buttons, readable in sunlight, in Hindi.

**Photos**
- Shrink to about 1600 px on the phone. Vercel refuses uploads over 4.5 MB.
- Save in Vercel Blob. The old code saves to a folder, which doesn't last on Vercel.
- Show photos only to staff, that operator, and that farmer through their private link.

**No signal:** the old app keeps drafts on the phone (`features/jobs/offline/`). Move it only if the basics are done by hour 4. Otherwise keep the form filled in and let the operator retry.

### First bill

Copy from `modules/billing/`. Only agreed jobs can be billed, and each job card can be on only one live bill. By hour 4, one normal job must go all the way to a paid bill.

## Hour 4–8: disputes and money

### Disputes: `/office/review`

```
Operator finishes → Farmer agrees ─────────────→ Bill
                  → Farmer disputes → Staff review → Farmer agrees → Bill
```

- The farmer chooses what is wrong (acres, stuck time or other) and adds a note.
- Staff see the meter readings, photos, saved field size and the farmer's note together.
- Staff can correct acres or stuck time, but must give a reason. Keep the old values in `audit_log`.
- If the farmer is away, staff can agree for them with a reason. Show clearly that staff did it.
- If acres done differ from the booked acres by more than 15%, show a warning before billing. For a job split by a breakdown, compare the total of both parts with the original booking (4 + 6 against 10).
- When a harvest job is agreed, by the farmer or by staff, trigger Neo's straw reaper request. For a split harvest, wait for the last part.

### Bills

- `createInvoice` accepts several job cards, so the 4-acre and 6-acre jobs share **one bill**.
- Hold the first part's bill until the second part is done.
- Each line shows the job, date, machine, acres done, meter hours, billed quantity, unit, rate and amount. Show both acres and hours on every machine job, even though only one sets the price.
- Show stuck time as a ₹0 line, so the farmer can see it wasn't charged.
- When a bill is issued, call `queueMessage` with `bill_ready`, so the farmer gets the link.
- Print "Hire of agricultural machinery: no GST charged".
- To fix a wrong bill, void it with a reason and make a new one. Never edit an issued bill.

### Payments and khata

- Payments go to the farmer's account, not to one bill. The old design already does this.
- Accept cash, UPI and part payments. UPI needs its reference number.
- [ ] Refuse the same UPI reference twice. The database already blocks this. Show a clear message when it refuses.
- [ ] Cash taken in the field: the operator records it, and staff mark it as handed over (`modules/field-cash/`).

**Shared rule for double taps:** disable the button, and make the server return the existing result if the job is already finished or billed.

## Check Monis's work

Review Monis's booking and re-plan code, and look for:
- a write that isn't in the transaction
- a preview that saves something
- an overlap error that shows as a crash

## Done when

- [ ] Tests 6 to 9 and 11 in the team plan pass on the live link.
- [ ] A job goes from "scheduled" to "paid" on a real phone.
- [ ] You can explain how the bill amount comes from what the operator recorded.

## Mid-field breakdown: what is ready

Monis built it. The operator's form is `/op/jobs/[id]/breakdown`, and `RunningJobs` on `/op` links to it. Keep that button on your job screen.

After a breakdown, the job card already has its end time, meter and acres. You add:
- the photo, on a card that has already ended
- the farmer's agreement for those acres
- one bill for both parts: find the other part with `booking.continues_booking_id`

Leave out job cards whose booking is `cancelled`: no work was done.
When a job starts, set the booking to `in_progress`. When it finishes, set it to `completed`. Re-plan and breakdown depend on this.
