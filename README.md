# Dharti Agri Rentals

Next.js app. Read `docs/00-TEAM-PLAN.md` first, then your own file in `docs/`.

## Run it

```bash
npm install
cp .env.example .env.local   # then fill in SESSION_SECRET (the file says how)
npm run db:local             # a database on your laptop; leave it running
```

In a second terminal:

```bash
npm run db:reset             # tables and demo data
npm run dev
```

Open http://localhost:3000. Demo logins, all with PIN `1234` on your laptop:

| Login | Phone |
|---|---|
| Owner | 9000000020 |
| Staff | 9000000021 |
| Operator | 9000000030 |

Farmers have no login. Each message to them has a private link, `/f/...`.

After pulling a change to `db/migrations`, run `npm run db:migrate`. It keeps your data. `npm run db:reset` starts again from the demo data.

A deploy does not change the online database. Run its new migrations first, with its link in `DIRECT_DATABASE_URL`: `npm run db:migrate -- --host=<its address>`. Without the address, `db.mjs` refuses any database that is not on this computer.

The owner adds people, changes PINs and closes logins at `/owner/people`. That is refused while `DEMO_LOGIN=on`, because then anyone can be the owner.

## Rules for new code

- **Every page** starts with `await requirePage([...])`. The layout alone does not protect it.
- **Every API** uses `api([...roles], ...)` from `server/api.ts`. Look at `app/api/bookings/[id]/cancel/route.ts`.
- For operators, filter by `user.id`. On a farmer's page, filter by the id from `readFarmerLink`. Never trust an id sent by the screen.
- Several writes together go inside `withTransaction`.
- Show an error with `throw new AppError(409, "CODE", "Message")`.
- Put all text in `locales/en.json` and `locales/hi.json`. The words beside a wrong input are keys too, such as `fieldErrors.phone`.
- Never run `drizzle-kit push`. Only Monis changes `db/migrations`.
- Tests, with the app running on your laptop: `npm run test:access` (who can open what), `npm run test:booking` (booking rules), `npm run test:replan` (rain, breakdown, leave) and `npm run test:breakdown` (a machine breaks in a field), `npm run test:corrections` (mistakes put right, logins; run the app without `DEMO_LOGIN`). `npm run test:offline` needs no app. Run `npm run db:reset` afterwards.

## Work without signal

The operator's jobs work without signal: `lib/offline/` keeps today's and tomorrow's jobs and any unsent work on the phone, and `public/sw.js` opens the pages. A farmer can read a saved copy of their page. Everything else needs the internet.

- Send every operator action through `perform` in `lib/offline/store.ts`, and make its API safe to receive twice.
- Late work carries `x-done-ago` (seconds), so the job keeps its real time. At most 14 days are believed.
- A farmer's page and newest bills are kept on their phone by `components/SavedCopy.tsx`. Give anything there that needs the internet the class `live-only`.
- Facts a farmer needs go in the message itself: see `server/messages/details.ts`.
- `sw.js` does not run under `npm run dev`. Test with `npm run build` and `npm start`.

## The phone line

Farmers call an Exotel number, answer in Hindi, and the request appears under Office > Requests. Exotel carries the call and Sarvam writes down what was said.

- In Exotel the flow is **Voicebot > Passthru > Hangup**. Voicebot gets `wss://<site>/api/phone?token=<PHONE_LINE_SECRET>`, Passthru gets `https://<site>/api/phone/ended?token=<PHONE_LINE_SECRET>`.
- On Vercel, set `PHONE_LINE_SECRET` and `SARVAM_API_KEY`. Nothing else has to run. Exotel sends the token in its first message and not in the address, so it is checked there.
- On a laptop, `next dev` cannot take calls: run `npm run phone` next to it (needs `cloudflared`). It writes both addresses to `.local-uploads/phone-address.txt`. They change at every start.
- What is asked is in `shared/phone-talk.ts`. After changing a sentence, run `npm run phone:voice`.
- `npm run test:phone` is free. With the app's address it also checks what is saved.

## Send your work

1. `git checkout main && git pull`
2. `git checkout -b yourname/feature`
3. Make your change, then run `npm run typecheck && npm run build`
4. Commit, then `git push -u origin yourname/feature`
5. Open a pull request into `main`. Monis merges it.

Never push to `main`. Never commit `.env` files.
