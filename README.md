# Reminders

A reminder app that works on your phone and computer. Send reminders to an inbox from anywhere (by typing, Siri, email or text message), written in plain English:

```
call dentist tomorrow 9am #health
pay rent on the 1st every month #home !nag
water plants every 3 days
```

- **Inbox:** anything without a `#category` lands here. Tap the folder icon (or swipe left on a phone) to file it.
- **`#category`:** files it automatically. Partial names work (`#groc` → Groceries), and a new tag creates a new category.
- **Dates and times** in plain English. A date with no time reminds you at 9 AM.
- **Repeats:** `daily`, `weekdays`, `every monday`, `every 2 weeks`, `monthly`, `on the 15th every month`, `yearly`.
- **Photos & screenshots:** attach photos to any reminder, or tap 📷 in the add bar (type a tag like `#movies` first) to add one from a screenshot. The app reads the text on your device (tesseract.js, served from `public/ocr`, copied there by `scripts/copy-ocr.mjs`), looks up the book, movie or show on Open Library and Wikipedia (free, no keys), and uses it as the title. Books get Goodreads and Wikipedia links (movies and shows: Wikipedia), shown as buttons beside the photo. "Find book or movie" in a reminder's details offers other matches. The iPhone share-sheet Shortcut (Settings) sends the screenshot plus the text iOS read from it to `/api/capture`. Photos are stored in Postgres, resized to 1600 px JPEG (~150–300 KB) with a thumbnail.
- **Kitchen:** a category for leftovers and groceries with expiration dates, grouped by fridge, freezer and pantry, soonest first. `leftover chili` keeps 4 days, `milk exp 12/20`, `rice best by march #pantry`, `frozen soup` (3 months). `#leftovers`, `#fridge`, `#freezer`, `#pantry` file it there from anywhere. You're reminded at 9 AM the day before it expires (a week before for freezer and pantry), and expiring food shows in Today.
- **Sections:** split a category into parts, like *House Work* → *Basement*, *Kitchen*. Use "+ Add a section" at the bottom of a category's page, or "+ Section" in Settings (where you can also move an existing category under another). A category's page shows its own items, then each section. `#basement` files into a section; from inside House Work, `#kitchen` means its Kitchen section, elsewhere it means the food Kitchen. `#house/attic` names the exact spot and creates the section if needed.
- **Category types** (Settings → Categories): *Reminders*, *List* (dates, alerts and repeats hidden behind a toggle; book and movie categories start this way), or *Kitchen*.
- **All-day reminders:** a date with no time ("dentist Friday") goes off at the time set in Settings → All-day reminders (9 AM to start). Changing it moves existing all-day reminders and kitchen reminders too. Their alerts are whole days before at that time ("1 day before at 9:00 AM"), even across daylight-saving changes.
- **More than one alert:** in a reminder's details, *Alerts* lists "At the time" plus any earlier ones you add (5 minutes to 4 weeks before, or a custom time). Each early alert is a notification, or rings like an alarm when *Ring as alarm* is on; stopping an early alarm keeps the reminder for its real time.
- **Picking a category while typing:** type `#` and matching categories and sections appear to tap; inside a category with sections, its sections are offered as you type. Adding to Books, Movies or TV shows a box for the author, director or creator.
- **Alarms (optional):** an alarm rings with a loud looping sound and a full-screen Stop / Snooze / Silence screen that tapping elsewhere won't dismiss. Turn on *Ring as alarm* in a reminder's Alerts, or type `alarm` / `!alarm` (`laundry alarm 40 min`, `wake up 6am !alarm`); `!quiet` turns it off. Every alarm can be snoozed (5, 10 or 30 minutes), including early ones; a snoozed early alarm still leaves the reminder at its own time. Sound plays while the app is open; with the app closed you get a notification every minute until you stop it, and its Snooze button snoozes for 10 minutes. Phones don't let web apps make sound in the background, so the Siri Shortcut can also start an iPhone Clock timer from the `timerMinutes` it gets back for an alarm within 12 hours.
- **Snooze:** the clock button on anything due, or tap a notification to open it with Done and snooze options (10 min to tomorrow). Snoozing a repeating reminder doesn't move its schedule.
- **`!nag`:** keeps notifying (every 15 min by default) until you mark it done. Off unless you ask for it.
- **Views:** Inbox, Today, Upcoming, Calendar (shows future repeats), categories, and a Logbook of completed reminders.
- **Swipe on a phone:** right = done, left = move.

## Run it locally

```bash
npm install
npm run dev
```

Open http://localhost:3000 and create an account. Locally the data lives in `.data/` (an embedded Postgres), so there's nothing else to set up.

`npm test` runs the parser tests.

## Put it online (about 20 minutes, all free tiers)

1. **Database:** the app is linked to a Neon project (`.neon`, `neon.ts`). Run `neon env pull` to get its connection strings in `.env.local`. The tables are created by `npm run build`.
2. **Hosting:** import this repo at [Vercel](https://vercel.com/new) and set the environment variables from `.env.example`:
   - `DATABASE_URL` and `DATABASE_URL_UNPOOLED`: copy both from `.env.local` (or add Neon from Vercel's Marketplace, which sets them for you). Leave `DATABASE_DRIVER` unset on Vercel.
   - `AUTH_SECRET`: run `openssl rand -base64 32`
   - `CRON_SECRET`: any long random string
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`: run `npm run vapid:keys`
   - `VAPID_SUBJECT`: `mailto:` plus your email

   Deploy. Database tables are created automatically during the build.
3. **Make your account**, then set `ALLOW_SIGNUPS=false` in Vercel and redeploy.
4. **Notification timer:** Vercel's free plan only runs scheduled jobs once a day, so use [cron-job.org](https://cron-job.org) (free) to call this every minute:
   `https://YOUR-APP.vercel.app/api/cron/dispatch?key=YOUR_CRON_SECRET`
5. **On your iPhone:** open the site in Safari → Share → **Add to Home Screen**. Open it from the home screen → Settings → **Notifications: Turn on**. Do the same in your computer's browser if you want reminders there too.

### Siri / Shortcuts

Settings → *Add reminders from anywhere* has your private link and step-by-step instructions for a Shortcut. With it you can say "Hey Siri, add reminder", speak, and it lands in your inbox.

### Email and texting

1. Create a free [Postmark](https://postmarkapp.com) account, open your server's **Inbound** stream, and copy its inbound address (like `abc123@inbound.postmarkapp.com`).
2. Set the inbound **webhook URL** to `https://YOUR-APP.vercel.app/api/inbound/email`.
3. Set `INBOUND_EMAIL_ADDRESS` in Vercel to that address and redeploy.

Settings then shows your personal address. Save it as a contact on your phone. You can email it, or **text it from Messages** (most US carriers deliver texts to email addresses). The email subject (or a text's first line) becomes the reminder, and the rest becomes notes.

## How it's built

- Next.js 15 (App Router) + Tailwind, installable as a PWA (`public/sw.js` handles notifications)
- Neon Postgres via Drizzle ORM (`src/db/schema.ts`, migrations in `drizzle/`). The app uses the pooled URL through `node-postgres`, with Vercel's `attachDatabasePool` for Fluid compute (`src/db/neon.ts`). Migrations use the direct URL.
- Natural-language parsing: `src/lib/parse.ts` (chrono-node + rules for tags, repeats, nag)
- Ways in: `/api/reminders` (app), `/api/capture` (Siri/Shortcuts), `/api/inbound/email` (Postmark)
- Notifications: `/api/cron/dispatch` sends Web Push for due reminders and repeats for nagging ones

After changing `src/db/schema.ts`, run `npm run db:generate` to create a migration.

## Not built yet

- Location-based reminders (planned for the native iPhone app)
- A real phone number to text (Twilio)
- AI fallback for messier phrasing and category suggestions
