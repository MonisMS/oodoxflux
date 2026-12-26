# Neo: tools, owner screens and demo data

You own the tool store, what the owner sees, all messages, and the data that makes the demo look real.
Read `00-TEAM-PLAN.md` first.

**Your main rule:** never work out a bill or book a machine yourself. Use Ujjwal's and Monis's functions.

## Hour 0–1: before the app is ready

- [ ] Check the Hindi messages in `db/seeds/0001_reference_data.sql`. Ask a Hindi speaker to read them.
- [ ] Write the new messages, in Hindi and English:

| Message | Sent when |
|---|---|
| `new_time` | A re-plan moves a job |
| `back_in_queue` | There is no free slot yet |
| `mechanic_alert` | A machine breaks down |
| `bill_ready` | A bill is issued |

- [ ] Plan the demo data (see the end of this file).

## Hour 1–4

### Messages

Move `modules/outbox/` and write `queueMessage(tx, input)` first, because Monis needs it.

- Every message is saved with its text, phone number and status.
- Each has a unique key, so sending twice saves only one.
- Farmers see their messages inside the app.
- Staff get a button that opens WhatsApp with the text ready. A person still presses send.
- **Never show "sent" unless someone sent it.** Use "shown in app" or "waiting to be sent".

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

### Business page: `/owner`

Copy from `features/dashboard/` and `modules/dashboard/`.

- Switch between **today, this week and this season**.
- Income, running cost and what's left, in total and **for each machine**.
- How busy each machine is, and which sat idle.
- Money owed **by village**.
- Show "billed" and "received" as two different numbers.
- A tractor and drill job must not count its income twice. Check that the machine totals add up to total income.

## Hour 4–8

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

**If time is short, drop these in order:** EMIs and subsidy, then operator pay. Keep prices.

## Demo data

- [ ] One command, `npm run demo:reset`, that puts everything back to the start. Never point it at someone else's database.
- [ ] Fix the two demo combines, which are overdue for service and refuse jobs. Keep one other machine overdue to show the warning.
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

- [ ] Tests 10, 15 and 16 in the team plan pass on the live link.
- [ ] Business page totals match the bills.
- [ ] The demo data can be reset in one command.
