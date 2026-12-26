# Neo: tools, owner screens and demo data

You own the tool store, machine service and spare parts, what the owner sees, all messages, and the data that makes the demo look real.
Read `00-TEAM-PLAN.md` first.

**Your main rule:** never work out a bill or book a machine yourself. Use Ujjwal's and Monis's functions.

## Implementation checklist

Work top to bottom. Each checked item means implementation is present. Live verification is tracked separately at the end.

### 1. Preparation
- [x] Review existing message wording.
- [x] Add four Hindi and English template pairs in a new seed.
- [x] Plan the demo scenarios.
- [x] Have a Hindi speaker review the messages.

### 2. Messages
- [x] Add an office-only API for queued messages, newest first.
- [x] Build the mobile message list with loading, empty and retry states.
- [x] Open WhatsApp with the recipient and message filled in.
- [x] Mark sent only after staff confirmation, safely on repeat clicks.
- [x] Add a validated plain-phone template helper for the mechanic.
- [x] Verify role restrictions and repeated updates on isolated PostgreSQL. Team branch and browser checks remain pending.

### 3. Tools
- [x] List numbered tools, current borrowers and overdue returns.
- [x] Queue requests by tool kind through Monis's booking function.
- [x] Check out an available tool with condition, due date and deposit.
- [x] Check in with condition and damage evidence.
- [x] Follow the team's tool settlement in `server/tools`. Deduct damage from the deposit and bill late fees separately.
- [x] Use the team's tool billing flow for rent, late fees and remaining dues.
- [x] Show the next eligible borrower and complete their booking on checkout.
- [ ] Verify 40 requests against 25 available sprayers.

### 4. Service and parts
- [x] List engine hours and service due, overdue first.
- [x] Schedule a service block through Monis's calendar logic.
- [x] Record service and update its engine-hour baseline.
- [x] List spare stock and reorder warnings.
- [x] Record purchases and parts consumed by repairs.
- [x] Show a pre-season purchase list.

### 5. Owner reporting
- [x] Select today, this week or this season in Indian time.
- [x] Show billed income, receipts and running costs separately.
- [x] Attribute each job's income once across its machines.
- [x] Show machine utilization and idle machines.
- [x] Show outstanding dues by village.
- [ ] Reconcile machine totals against bills.
- [x] Create a public report with aggregate numbers only.
- [x] Revoke report links immediately.

### 6. Alerts and reminders
- [x] Integrate mechanic alerts with Monis's breakdown transaction.
- [x] Trigger one reaper request after the complete harvest is confirmed.
- [x] Preserve farmer consent and handle split harvests and retries.
- [x] Queue daily dues and overdue-tool reminders after rechecking balances.
- [x] Protect the scheduled reminder endpoint with a secret.
- [x] Add an office button to run reminders.

### 7. Rates and pay
- [x] List normal and group rates.
- [x] Change rates with dated history in one transaction.
- [x] Edit district bigha conversions.
- [x] Use clock hours as implemented in the team pay module.
- [x] Calculate pay for a period and record payout once.
- [x] Track tractor loans, EMI dates and payments.
- [x] Track the harvester's 40% subsidy through its statuses.

### 8. Demo and release
- [x] Add a reset command with the existing database safety checks.
- [ ] Verify the exact fleet and ten operators.
- [x] Seed the 10-acre wheat field and available backup combine.
- [x] Seed two villages, rain thresholds, busy jobs and two operators on leave.
- [x] Seed an overdue tool, unpaid bill and part-paid bill.
- [x] Use current dates and fictional contact data.
- [ ] Run tests 10 and 15–19 and reconcile owner totals.
- [ ] Verify phone layouts and Hindi.
- [ ] Rehearse on the live link and record the backup video.

## Hour 0–1: before the app is ready

- [x] Review the Hindi messages in `db/seeds/0001_reference_data.sql`.
- [x] Get a Hindi speaker to check the wording before the demo.
- [x] Write the new messages in Hindi and English in `db/seeds/0007_message_templates.sql`.

| Message | Sent when |
|---|---|
| `new_time` | A re-plan moves a job |
| `back_in_queue` | There is no free slot yet |
| `mechanic_alert` | A machine breaks down |
| `bill_ready` | A bill is issued |

- [x] Plan the demo data (see the end of this file).

## Hour 1–4

### Messages: `/office/messages`

`queueMessage` in `server/messages/` is ready. It saves the text in the farmer's language, with their private link, and only once for each key. You build the screen.

- List the messages waiting to be sent, newest first.
- One button opens WhatsApp with the phone number and text ready (`https://wa.me/91<phone>?text=...`). Staff press send, then mark it as sent.
- **Never show "sent" unless someone marked it.**
- To add a new kind of message, add its Hindi and English text to `message_template` in the seed file.
- The mechanic isn't a farmer: use `queueMessageToPhone`. A breakdown on the re-plan screen already saves the mechanic's message.

### Tools: `/office/tools`

Copy from `features/tools/` and `modules/tools/`.

- Every sprayer and pump has its own number.
- **Hand out:** farmer, due date, ₹1,000 deposit, condition.
- **Take back:** condition again, damage note and amount.
- Late days are a separate line from the normal rent.
- Damage comes out of the deposit. If it costs more than the deposit, the rest becomes money owed.
- List who has each tool and who is late, latest first.

Example: 2 days booked, returned 3 days late, ₹400 damage.

| Line | Amount |
|---|---:|
| Rent, 2 days | ₹600 |
| Late, 3 days | ₹900 |
| Damage | ₹400 |
| Deposit returned | ₹600 |

The deposit is not income. Don't count it on the Business page.

**Waiting list.** Forty farmers may want a sprayer the same morning, and the store has 25.

- Staff add each farmer with `createBooking`, using `toolKind` and the number of days. The queue order is automatic, and sprayers and pumps have separate lists.
- When a tool comes back, show who is next. Handing it out completes that booking.

### Service and spare parts: `/office/machines`

Copy from `features/workshop/` and `features/machines/`, with `modules/maintenance/` and `modules/parts/`.

- **Service:** each machine's engine hours, and hours left before its service. Overdue machines come first. CH-01 starts 80 hours overdue, as in the PDF.
- **Breakdowns are ready:** a machine that broke in a field has status `under_repair` and an open row in `maintenance_event`. Use `machineRepaired` to put it back to work.
- Recording a service needs a service block on the machine's calendar. Ask Monis if the database refuses.
- **Parts:** stock count, and a low-stock warning at the reorder level. Record parts bought and parts used on a repair.
- **Before the season:** one list of everything to buy.

### Business page: `/owner`

Copy from `features/dashboard/` and `modules/dashboard/`.

- Switch between **today, this week and this season**.
- Income, running cost and what's left, in total and **for each machine**.
- How busy each machine is, and which sat idle.
- Money owed **by village**.
- Show "billed" and "received" as two different numbers.
- A tractor and drill job must not count its income twice. Check that the machine totals add up to total income.

## Hour 4–8

### Sharing the owner's numbers

The PDF asks for this: "share these numbers when needed".

- The owner makes a read-only link that needs no login. The old `report_share` table and `modules/dashboard/shares.*` do this already.
- Show totals, machines and money owed by village. Never show farmer names or phone numbers.
- The owner can switch a link off, and it stops at once.

### Alerts

| When | Do this |
|---|---|
| Breakdown | Message the **mechanic** with machine, village and problem. The old code tells only the owner and staff |
| Harvest job finishes | Create one straw reaper request |
| Harvest is split in two | Wait until the last part is done |

- The mechanic's name and phone come from `app_settings`.
- The old server can already create a straw reaper request and avoids duplicates (`modules/requests/requests.service.ts`), but no screen uses it. Call it when the farmer agrees that the harvest is done.
- The farmer still has to say yes to the straw reaper.

### Reminders

- Unpaid bills and late tools, once a day at most, until paid or returned.
- Check the balance just before creating the reminder, so nobody who has paid gets one.
- Run it daily with a Vercel timer. The route must check a secret, so strangers can't trigger it.
- Also add a "Send reminders now" button. It is easier to demo.

### Rates and pay: `/owner/rates`

The database tables already exist. You mainly build the screens.

- **Prices:** normal and group rates, each with a start date. To change a price, end the old one and add a new row in the same transaction. The database refuses two prices for the same dates. Never change the old amount.
- **Bigha size** for each district.
- **Operator pay:** hours worked × hourly wage for a date range, then mark as paid. The `operator_payout` table stops the same day being paid twice.
- Decide with Monis whether pay uses clock hours or meter hours. We suggest clock hours, so operators are paid while stuck. Tell the judges it's our choice.
- **Tractor EMIs:** lender, monthly amount, next due date, mark as paid.
- **Harvester subsidy:** 40% of the eligible cost, with status draft → submitted → approved → received.

Put the EMI on a **tractor** and the 40% subsidy on the **new harvester**, as the problem statement says.

**If time is short, drop these in order:** EMIs and subsidy, then operator pay. Keep prices, service, spare parts and sharing.

## Demo data

Reuse the seeded fleet, operators, farmers and tools. Base the demo on today's date in India.

1. Pick two seeded villages. Give one 68 mm of rain and the other 110 mm since 1 June. Schedule several jobs across both villages and put two unassigned operators on leave.
2. Reserve a 10-acre wheat field for the live booking. Service CH-01 before dispatch, then simulate its breakdown after 4 acres. Keep CH-02 free for the remaining 6. Expect one ₹20,000 bill and one reaper request after confirmation.
3. Keep one unpaid bill and one part-paid bill for the owner view. Return the overdue sprayer before testing the queue with all 25 sprayers available. Of 40 requests, 15 should wait.

- [ ] One command, `npm run demo:reset`, that puts everything back to the start. Never point it at someone else's database.
- [x] CH-02 can now be booked. CH-01 stays 80 hours overdue, as in the PDF.
- [ ] The exact fleet from the PDF: 8 tractors, 5 seed drills, 2 combines, 2 straw reapers and 10 operators.
- [ ] A farmer with a **10-acre** wheat field, for the 4 + 6 acre story.
- [ ] A busy rain day with several jobs in two villages.
- [ ] Two drivers on leave.
- [ ] One village below 100 mm and one above.
- [ ] One late sprayer, one unpaid bill and one part-paid bill.
- [ ] Dates that follow today's date, so the board is never empty.
- [ ] Only made-up names and phone numbers.

## Hour 8–12

- [ ] Run the reset, then go through the whole demo.
- [ ] Record the backup video once it runs without mistakes.

## Done when

- [ ] Tests 10 and 15 to 19 in the team plan pass on the live link.
- [ ] Business page totals match the bills.
- [ ] The demo data can be reset in one command.
