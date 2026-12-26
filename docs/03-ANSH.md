# Ansh: requests and farmer screens

You own how work comes in, and everything a farmer sees.
Read `00-TEAM-PLAN.md` first.

**Your main rule:** never write to the schedule yourself. Call Monis's `createBooking` and `answerNewTime`.

## Hour 0–1: before the app is ready

- [ ] Draw the four farmer screens for a phone: Home, Book, My bookings, Bill.
- [ ] Write the farmer labels in Hindi and English. Neo will check the Hindi.
- [ ] Push one small test branch, so Monis can check that Vercel accepts it.

## Hour 1–4

### Request inbox: `/office/requests`

Copy from `features/requests/` and `modules/requests/`.

- Sources: call, missed call, WhatsApp voice note, walk-in, group.
- A missed call needs only a phone number. Staff fill in the rest after calling back.
- For a WhatsApp voice note, staff type what the farmer said. Uploading the audio comes later, if there's time.
- If the phone number is known, show the farmer and their saved fields.
- States: new → called back → booked, or declined.
- **Add to queue** calls `createBooking` with the request's id, so the farmer keeps the time they first asked.

Every booking needs: farmer, village, field, area, **crop**, service and preferred date. The old code lets crop be empty, so make it required for machine jobs.

### Farmers and fields

Copy from `features/farmers/`: `FarmersPage`, `FarmerProfilePage`, `FieldForm`, `VillagePicker`.

- The farmer enters bigha or acres. The app saves acres **and** what they typed.
- Show the result straight away: "12 bigha = 3.3 acres".
- Read the bigha size from the district. Never put the number in the code.

### Farmer booking: `/my`

Copy from `features/farmer-portal/`: `BookMachinePage`, `MyBookingsPage`, `MyBookingPage`, `MyFieldsPage`.

- **Home:** next booking, place in the queue, money due, and one big "Book" button.
- **Book:** pick a saved field, service, crop and date.
- **My bookings:** clear status for each one.
- **Bill:** show Ujjwal's bill, with the photo, acres and hours.
- A farmer can see only their own records. Check this on the server, not only on the screen.

## Hour 4–8

### New time

When a job moves, show the old time, the new time and why, with two large buttons:

- **ठीक है** (OK)
- **दूसरा समय** (Another time)

Call `answerNewTime`. If it was already answered, show the saved answer.

### Public queue: `/queue`

No login needed.

- Filter by service.
- Show: place, village, a short booking code and the reason for waiting.
- Reasons: waiting for a machine, waiting for rain, booked for a date, moved by rain or breakdown.
- If someone was moved up, show that it happened and the reason.
- **Never show** names, phone numbers, area or money. Leave them out of the API too, not only the page.
- Hindi first, with a switch to English.

### Rain: `/office/rain`

- Staff enter mm of rain for a village and date. Entering the same day again updates it.
- Write `rainTotal(tx, villageId, date)`: the total since 1 June.
- **Soybean sowing with the seed drill waits until 100 mm.** Monis's booking code calls your function, so agree with him by hour 4.
- Show progress: "68 of 100 mm".
- Wheat and other services don't wait for rain.

This is different from "too wet today", which is Monis's re-plan screen.

### Group booking: `/office/groups`

For "the sarpanch wants machines for twenty families".

1. Pick or create the group and its contact person.
2. Add families, each with their own field, area and crop. Reuse saved farmers.
3. Choose the service and date once for everyone.
4. Create **one booking per family**, all in one transaction.

- Each family gets their own job and bill.
- The group's price is applied automatically when the farmer belongs to that group. Neo builds the page that sets it.
- The old database can store groups, but it has no screen for creating them.
- If one row has a mistake, save none and point to that row.

## Only if time remains: voice booking

1. Record in the browser. This needs HTTPS, so test on the live link.
2. Send it to our server, which calls Gemini and gets back service, area, unit, village, crop and date.
3. Check every value against our lists. Leave anything unclear empty.
4. Show the filled form. The farmer confirms it.

Voice only fills in the form. It never books. Look at `ai/ai.py` in KhetSaathi for the prompt.

## Done when

- [ ] Tests 13 and 14 in the team plan pass on the live link.
- [ ] A farmer can book on a phone without help.
- [ ] The public queue's API contains no names or phone numbers.
- [ ] From hour 8, you have tested every farmer and operator screen on a real phone.
