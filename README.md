# QadUp

**Make up missed prayers, one step at a time.** Live at <https://qad-up.vercel.app>.

QadUp is a bilingual (Bahasa Melayu / English) web app for Muslims in Malaysia who want to catch up on missed (qada) prayers. You set your own pace, without guilt or pressure.

- **Today:** what to make up next, your progress, and a one-tap "Log a prayer".
- **Qada planner:** estimate how many prayers you owe from counts or date ranges, confirm a plan, set a routine, and see a forecast finish date.
- **Written guides:** step-by-step guidance for each of the five prayers, with sources.
- **Reminders:** optional push notifications at times you choose (fixed times, or relative to JAKIM prayer times for WLY01). Reminders stop automatically when your target is reached.
- **Tanya:** ask a question by text or voice and get an AI-assisted answer, grounded in a curated catalogue and showing its sources.
- **Daily Sunnah:** a swipe deck of small good deeds that you can turn into a daily checklist.

Your plan, logs and chats are kept **on your device** (IndexedDB). The server only stores what push reminders need: slot times, never your counts or prayers.

## Stack

| Part | Choice |
|---|---|
| App | Next.js 16 (App Router, Cache Components), React 19, TypeScript, Tailwind 4 |
| UI | "Daybreak" design system (`components/**`, `components/shell/daybreak.css`) |
| Local data | IndexedDB via `idb` (database `langkah-solat`) |
| Push | Web Push (`web-push`, VAPID), service worker `public/sw.js` |
| Server data | Firestore through the Admin SDK, free Spark plan; browsers have no direct access (`firestore.rules`) |
| Scheduling | Vercel route `/api/push/dispatch`, called every minute by cron-job.org |
| AI | ILMU API, server-side only (`/api/tanya/*`, `/api/qada/parse`) |
| Tests | Vitest (unit, Firestore emulator), Playwright (UI) |
| Hosting | Vercel (auto-deploys `main`) |

## Getting started

```bash
npm install
cp .env.example .env.local   # fill in values; never commit .env.local
npm run dev                  # http://localhost:3000
```

Every variable is listed in `.env.example`, with empty values. Without ILMU or Firebase credentials the screens still render, and the features that need them show an error state.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Content lint, then production build |
| `npm test` | Unit tests (`tests/unit`) |
| `npm run test:e2e` | Playwright UI tests (`tests/ui`); needs `npx next dev -p 3137 -H 127.0.0.1` running |
| `npm run lint` / `npm run lint:content` | ESLint / content catalogue checks |
| `firebase emulators:exec --only firestore "npx vitest run --config tests/emulator/vitest.config.ts"` | Dispatch and rules tests against the Firestore emulator (needs Java 25+) |

## Project structure

```
app/            Routes: /today /qada /qada/history /qada/guide/[prayer] /reminders /tanya /sunnah /settings
  api/push/     Push subscription API, /dispatch (every minute) and /sweep (daily), cron-protected
  api/tanya/    Tanya answer and voice transcription (ILMU)
  preview/      Fixture previews of each screen (dev only)
components/     Daybreak screens and shell (UI only; data comes through ports)
lib/
  contracts/    Shared types and Zod schemas
  ports/        Port interfaces and React hooks (useQada, useReminders, ...)
  adapters/live Production implementations of the ports
  qada/ sunnah/ schedule/   Pure rules (estimate, progress, deck, slot resolution)
  db/           IndexedDB repositories
  push/         Reminder records, dispatch, sweep, browser registration
  server/       Request guard, rate limit, Firebase Admin, ILMU client
  i18n/         en.json and ms.json
content/        Guides, Sunnah cards, Tanya catalogue, timetables (each item verified / pending / withdrawn)
dev/            In-memory fixture ports for previews and UI tests only
docs/           cron-setup.md
tests/          unit/, emulator/, ui/
```

The UI talks to data only through **ports** (`lib/ports`). Real pages get the live adapters from `app/providers.tsx`; previews and UI tests use `dev/fixture-ports`.

## Push reminders and cron

There is no Firebase Blaze plan or Cloud Function. A free external cron calls two routes, both protected by `Authorization: Bearer <CRON_SECRET>`:

- `/api/push/dispatch`, every minute. It claims due reminders in a Firestore transaction with a lease (so overlapping calls never double-send), sends them, retries temporary failures while they are still fresh, and schedules the next day.
- `/api/push/sweep`, daily at 03:00 Kuala Lumpur time. It deletes old reminder data.

Setup steps (cron-job.org or Cloudflare Worker) and the Vercel variables are in [`docs/cron-setup.md`](docs/cron-setup.md). On iPhone, push works only after **Share → Add to Home Screen**.

## Content

Religious content in `content/` is marked `verified`, `pending` or `withdrawn`. Pending items appear with a "pending review" label; withdrawn items are hidden. The content lint fails a production build (`NEXT_PUBLIC_APP_ENV=production`) while anything is still pending.

## Team

Built for Conf Muslim '26.

- **Aniq:** backend, logic, integration and deployment
- **Ainin:** Daybreak UI, copy and design
