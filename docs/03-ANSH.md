# Ansh: requests, farmers and the farmer's page

You own how work comes in, and everything a farmer sees.
Read `00-TEAM-PLAN.md` first.

**Farmers have no login.** They call, leave a missed call or send a voice note, and staff type it in. Every message they get has a private link to their own page.

**Your main rule:** never write to the schedule yourself. Call Monis's `createBooking` and `answerNewTime`.

## Hour 0–1

- [ ] Run the app with `README.md`.
- [ ] Draw the farmer's page for a phone: next job, new time, bills.
- [ ] Push one small test branch, so Monis can check that Vercel accepts it.

## Hour 1–4

### Requests: `/office/requests`

Copy from `features/requests/` and `modules/requests/`.

- Sources: call, missed call, WhatsApp voice note, walk-in, group.
- A missed call needs only a phone number. Staff fill in the rest after calling back.
- **Voice note:** staff attach the audio file to the request and play it while filling in the form. Save it in Vercel Blob, under 4.5 MB. The old table already has a `voice_note_path` column.
- If the phone number is known, show the farmer and their saved fields.
- States: new → called back → booked, or declined.
- **Book** sends the form to `/api/bookings` with the request's id, so the farmer keeps the time they first asked.

Every machine booking needs: farmer, field, **crop**, service and preferred date. The API returns a message for each missing one in `error.fields`.

### Farmers and fields: `/office/farmers`

Copy from `features/farmers/`: `FarmersPage`, `FarmerProfilePage`, `FieldForm`, `VillagePicker`.

- Staff enter bigha or acres. The app saves acres **and** what was said.
- Show the result straight away: "12 bigha = 3.3 acres".
- Read the bigha size from the district. Never put the number in the code.
- A returning farmer never repeats their field.

## Hour 4–8

### The farmer's page: `/f/[token]`

The page and its security check are ready. Fill in the content.

- **Only show rows where the farmer is `farmer.id`** from `readFarmerLink`. The same goes for every API the page calls: it sends the token, and you check it again.
- Each booking: service, field, date, time, operator's name and phone, place in the queue.
- Bills: each job, acre and hour, what is paid and what is owed. Ujjwal gives you the bill.
- **New time:** show the old time, the new time and why, with two large buttons, **ठीक है** (OK) and **दूसरा समय** (Another time). Call `answerNewTime`. If it was already answered, show the answer.
- Hindi first, with a switch to English.

### Public queue: `/queue`

No login needed.

- Filter by service. Sprayers and pumps are separate lists.
- Show: place, village, a short booking code and the reason for waiting.
- Reasons: waiting for a machine, waiting for rain, booked for a date, moved by rain or breakdown.
- If someone was moved up, show that it happened and the reason.
- **Never show** names, phone numbers, area or money. Leave them out of the API too, not only the page. Don't use `listQueue`: it has names.

### Rain: `/office/rain`

- Staff enter mm of rain for a village and date. Entering the same day again updates it.
- `rainTotal` is ready, and booking already refuses soybean sowing before 100 mm.
- Show progress for each village: "68 of 100 mm".

This is different from "too wet today", which is Monis's re-plan screen.

### Group booking: `/office/groups`

For "the sarpanch wants machines for twenty families".

1. Pick or create the group and its contact person.
2. Add families, each with their own field and crop. Reuse saved farmers.
3. Choose the service and date once for everyone.
4. Call `createBooking` once per family, all inside **one** `withTransaction`.

- Each family gets their own job and bill.
- The group's price is applied automatically when the farmer is in that group. Neo builds the page that sets it.
- If one row has a mistake, save none and point to that row.

## Only if time remains: AI voice

The PDF doesn't ask for this. Send the voice note to our server, which calls Gemini and fills in the form. Check every value against our lists, leave anything unclear empty, and let staff confirm. It never books by itself. Look at `ai/ai.py` in KhetSaathi for the prompt.

## Done when

- [ ] Tests 13 and 14 in the team plan pass on the live link.
- [ ] A missed call becomes a booking, and nothing is lost on the way.
- [ ] Changing the number in a farmer's link shows "not found".
- [ ] The public queue's API contains no names or phone numbers.
- [ ] From hour 8, you have tested the farmer's page and every operator screen on a real phone.
