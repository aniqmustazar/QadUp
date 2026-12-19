<p align="center">
  <img src="public/icons/icon-192.png" alt="QadUp logo" width="96" height="96">
</p>

<h1 align="center">QadUp</h1>

<p align="center">
  <strong>Make up missed prayers (qada solat), one step at a time.</strong><br>
  A bilingual (Bahasa Melayu / English) web app for Muslims in Malaysia.
</p>

<p align="center">
  <a href="https://qad-up.vercel.app"><strong>Try it live →</strong></a>
</p>

---

Many Muslims carry years of missed prayers and don't know where to start. QadUp turns that into a small, realistic daily plan: estimate what you owe, fit qada around your routine, get reminded at the right time, and ask questions answered from verified sources. You set your own pace, without guilt or pressure.

## Features

| Screen | What it does |
|---|---|
| **Today** | Your next qada prayer (with a link to its guide), plan progress and estimated finish date. Log a prayer in one tap, with undo. |
| **Qada** | Estimate missed prayers from what you remember (type it in plain words and AI turns it into an editable proposal; plain counts like "Subuh 30, Zohor 20" are read instantly without AI). Create, edit and track a plan. Only prayers in your plan can be logged, several at once (1 up to what is left). |
| **Prayer history** | A logbook grouped by day: prayer, count, time (Kuala Lumpur) and where it was logged, with a summary (total, today, last logged) and delete with confirmation. |
| **Guides** | Step-by-step guides for making up Subuh, Zohor, Asar, Maghrib and Isyak, with sources. |
| **Tanya** | Ask about solat and qada by text or voice. Answers cite sources and videos from a curated catalogue. When no source covers a question, it says so and suggests asking an ustaz or the state mufti office. **My Journey** builds a qada plan from your history and routine (you can upload a timetable photo). |
| **Daily Sunnah** | A swipe deck of small good deeds you can turn into a daily checklist. |
| **Reminders** | Optional push notifications at fixed times or relative to JAKIM prayer times (zone WLY01), with snooze. They stop when your target is reached. |
| **Settings** | Language (BM / EN), reminders and clearing local data. |

QadUp is a **PWA**: add it to your home screen and it works like an app. On iPhone, push reminders only work after **Share → Add to Home Screen**.

## Privacy

- Your plan, prayer log and chats stay **on your device** (IndexedDB). There is no account.
- The server stores only what push reminders need (slot times), never your counts or prayers.
- Voice input is turned into text by your browser; QadUp's server never receives audio.
- Timetable photos are held only for the length of one request: never written to disk, the database or logs.
- What goes to the AI provider (Nebius): your Tanya question, the text you type in "Describe what you remember" with today's date, and My Journey answers or a redacted timetable photo. Nothing else (no plan, log or identity).
- Question text and AI output are never logged on the server. The qada parse route logs only timings and sizes (request id, durations, call count, character counts, outcome).
- Every API route validates input (Zod) and is rate limited. Secrets never go in `NEXT_PUBLIC_` variables.

## AI models

| Purpose | Provider | Model |
|---|---|---|
| Tanya answers, qada estimate parsing, My Journey (history, routine, timetable images) | **Nebius Token Factory** (OpenAI-compatible) | `NEBIUS_MODEL`, default `nvidia/Nemotron-3.5-Super-VL` |
| Text-only calls, optional | Nebius | `NEBIUS_TEXT_MODEL`; unset means `NEBIUS_MODEL` is used. Images always use `NEBIUS_MODEL` |

Qada estimate parsing runs with the model's reasoning turned off, a 1000-token cap and a 12 s budget; that brought a parse from 3–20 s down to about 1 s. Measurements and the production check list: [`docs/API-PERFORMANCE.md`](docs/API-PERFORMANCE.md).
| Voice input (speech to text) | **Your browser's speech recognition** (Web Speech API) | none: no key, no QadUp server call |

Voice input works in Chrome, Edge and Safari. Where the browser has no speech recognition (for example Firefox), the microphone button is hidden and you type instead. The browser's own speech service may process the audio (Google in Chrome and Edge, Apple in Safari); QadUp's server never receives it.

**How Tanya answers stay grounded:**

1. Retrieve matching excerpts and FAQs from the curated catalogue (`content/catalog`).
2. Generate a structured JSON answer with the model.
3. Validate it against a schema, with one repair attempt if it fails.
4. Resolve every citation to a real catalogue source, so no reference is invented.
5. If all that fails, fall back to a matching FAQ or an honest "I can't answer this".

## Getting started

**Requirements:** Node.js 20+ and npm.

```bash
git clone https://github.com/aniqmustazar/QadUp.git
cd QadUp
npm install
cp .env.example .env.local   # never commit .env.local
npm run dev                  # http://localhost:3000
```

Out of the box `.env.example` sets `AI_MODE=fixture`, so **AI answers come from local fixtures** (`tests/fixtures/ai`) and you can try the app with no keys. For live AI answers, set these in `.env.local`:

```bash
NEBIUS_API_KEY=your-key
NEBIUS_BASE_URL=https://api.tokenfactory.us-north1.nebius.com/v1/
NEBIUS_MODEL=nvidia/Nemotron-3.5-Super-VL
AI_MODE=live   # or leave it unset: live is the default
```

Push reminders also need Firebase and VAPID keys. Every variable is listed, with comments, in [`.env.example`](.env.example):

| Variable | Where | What it is |
|---|---|---|
| `NEXT_PUBLIC_APP_ENV` | browser | `development`, `preview` or `production` (production always uses live AI) |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | browser | Public half of the Web Push key pair |
| `NEBIUS_API_KEY` | server | Nebius Token Factory key |
| `NEBIUS_BASE_URL` | server | Nebius endpoint (default `https://api.tokenfactory.us-north1.nebius.com/v1/`) |
| `NEBIUS_MODEL` | server | Vision model, used for images and as the default |
| `NEBIUS_TEXT_MODEL` | server, optional | Model for text-only calls; unset = `NEBIUS_MODEL` |
| `AI_MODE` | server | `fixture` (local fixtures, no key; never in production) or `live` (default) |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | server | Firebase Admin service account (push records) |
| `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_SERVICE_ACCOUNT_EMAIL` | server | Workload Identity Federation, preferred over the key above |
| `RATE_LIMIT_SALT` | server | Salt for hashing client keys in rate limits |
| `CRON_SECRET` | server | Bearer token the cron sends to `/api/push/dispatch` and `/sweep` |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | server | Web Push keys (public = `NEXT_PUBLIC_VAPID_PUBLIC_KEY`) and `mailto:` subject |
| `DISPATCH_BATCH_LIMIT`, `DISPATCH_LEASE_SECONDS`, `DISPATCH_FRESHNESS_SECONDS` | server, optional | Dispatch tuning (defaults 200, 90, 600) |

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Check the content catalogue, then build for production |
| `npm start` | Run the production build |
| `npm test` | Unit tests (Vitest, `tests/unit`) |
| `npm run test:e2e` | Playwright UI tests (`tests/ui`); needs `npx next dev -p 3137 -H 127.0.0.1` running |
| `npm run lint` / `npm run lint:content` | ESLint / content catalogue checks |
| `firebase emulators:exec --only firestore "npx vitest run --config tests/emulator/vitest.config.ts"` | Dispatch and rules tests against the Firestore emulator (needs Java 25+) |

## How it works

### Architecture

- **Local-first:** the plan, prayer log, drafts, Sunnah days and Tanya chats live in the browser's IndexedDB (`lib/db`). There is no account and no server copy.
- **The server does two things only:** AI routes (`/api/qada/parse`, `/api/tanya/*`) that hold nothing, and push reminders (`/api/push/*` + Firestore) that store slot times, never counts.
- **Ports and adapters:** screens talk to `lib/ports` interfaces; `lib/adapters/live` implements them on IndexedDB and the API, `dev/fixture-ports` in memory for previews. Business rules (what can be logged, counts, totals) are enforced in the db layer, not only in the UI.

### Tech stack

| Part | Choice |
|---|---|
| App | Next.js 16 (App Router, Cache Components), React 19, TypeScript, Tailwind CSS 4 |
| UI | "Daybreak" design system (`components/`) |
| Local data | IndexedDB via `idb` |
| AI client | `openai` SDK against Nebius's OpenAI-compatible endpoint |
| Validation | Zod 4 |
| Push | Web Push (`web-push`, VAPID), service worker `public/sw.js` |
| Server data | Firestore via the Admin SDK (free Spark plan); browsers have no direct access (`firestore.rules`) |
| Tests | Vitest (unit, Firestore emulator), Playwright (UI) |
| Hosting | Vercel (auto-deploys `main`); cron-job.org calls the push routes |
| AI | Nebius Token Factory, Nemotron 3.5 Super VL |

### Project structure

```
app/            Pages (/today /qada /tanya /sunnah /reminders /settings) and API routes
  api/push/     Push subscriptions, /dispatch (every minute) and /sweep (daily), cron-protected
  api/tanya/    Tanya answer and My Journey
  api/qada/     Qada estimate parsing
components/     Daybreak screens and shell (UI only; data comes through ports)
lib/
  contracts/    Shared types and Zod schemas
  ports/        Port interfaces and React hooks (useQada, useReminders, ...)
  adapters/live Production implementations of the ports
  qada/ sunnah/ schedule/   Pure rules (estimate, progress, deck, slot resolution)
  db/           IndexedDB repositories
  push/         Reminder records, dispatch, sweep, browser registration
  server/       Request guard, rate limit, Firebase Admin, AI client (Nebius)
  i18n/         en.json and ms.json
content/        Guides, Sunnah cards, Tanya catalogue, prayer timetables
dev/            In-memory fixture ports for previews and UI tests only
docs/           cron-setup.md, API-PERFORMANCE.md
tests/          unit/, emulator/, ui/
```

The UI reads and writes data only through **ports** (`lib/ports`). Real pages get the live adapters from `app/providers.tsx`; previews and UI tests use `dev/fixture-ports`.

### Push reminders

There is no paid Firebase plan or Cloud Function. A free external cron calls two routes, both protected by `Authorization: Bearer <CRON_SECRET>`:

- `/api/push/dispatch`, every minute: claims due reminders in a Firestore transaction with a lease (so overlapping calls never double-send), sends them, retries temporary failures and schedules the next day.
- `/api/push/sweep`, daily at 03:00 Kuala Lumpur time: deletes old reminder data.

Setup (cron-job.org or a Cloudflare Worker) and the Vercel variables are in [`docs/cron-setup.md`](docs/cron-setup.md).

### Religious content

Every item in `content/` is marked `verified`, `pending` or `withdrawn`. Pending items show a "pending review" label and withdrawn items are hidden. A production build fails while anything is still pending.

## Deployment

The app runs on **Vercel**:

- **Production = `main`**, with auto-assign of the production domain on. Other branches get preview deployments.
- Add the variables from `.env.example` per environment (Production / Preview / Development) in the Vercel project settings; redeploy after a change.
- On the **Hobby** plan, Vercel only builds commits authored by the project owner, so commit with the owner's git identity.

Push reminders need two jobs on **cron-job.org** (details in [`docs/cron-setup.md`](docs/cron-setup.md)), both sending `Authorization: Bearer <CRON_SECRET>`:

| Job | URL | Schedule |
|---|---|---|
| Dispatch | `https://<app>/api/push/dispatch` | every minute |
| Sweep | `https://<app>/api/push/sweep` | daily at 03:00 Asia/Kuala_Lumpur |

**iPhone:** push needs iOS 16.4 or later and the app added with **Share → Add to Home Screen**, then opened from the home-screen icon to turn reminders on.

## Known limitations

- Data lives on one device and one browser. Clearing site data, or switching phones, loses the plan (there is no sync or export).
- Anchored reminders cover zone WLY01 (Kuala Lumpur, Putrajaya) only.
- Without a confirmed timetable, the Today guide link falls back to average Kuala Lumpur prayer times (±30 min).
- Voice input depends on the browser (not available in Firefox).
- The AI routes run in Vercel's default region; see [`docs/API-PERFORMANCE.md`](docs/API-PERFORMANCE.md) for the region note.

## How it was built

| Tool | Role |
|---|---|
| **Kiro** with **Claude Opus 5.5** | AI-assisted development: planning, writing and reviewing code |
| **Mobbin** | UI/UX reference for the "Daybreak" interface (onboarding, progress tracking, card decks, chat) |

## Team

Built for **Conf Muslim '26** by Aniq and Ainin.

## Disclaimer

QadUp helps you plan and remember. It is not a source of fatwa. For rulings about your own situation, please ask a qualified ustaz or your state mufti office.
