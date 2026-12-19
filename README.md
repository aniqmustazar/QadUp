# QadUp

**A gentle companion for making up missed prayers (qada solat), built for Muslims in Malaysia.**

Many Muslims carry years of missed prayers and don't know where to start. QadUp turns that weight into a small, realistic daily plan. It helps you estimate what you owe, fits qada around your real routine, reminds you at the right time, and answers your questions with verified sources. Everything works in English and Bahasa Melayu.

Repository: https://github.com/aniqmustazar/QadUp

---

## Features

| Screen | What it does |
|---|---|
| **Today** | Your next qada action, plan progress and estimated finish date. Log a prayer in one tap, with undo. |
| **Qada** | Estimate missed prayers from what you remember (typed in plain words; AI turns it into an editable proposal). Create, edit and track a plan. See history and qada suggestions. |
| **Qada guides** | Step-by-step guides for making up Subuh, Zohor, Asar, Maghrib and Isyak. |
| **Tanya** | Ask questions about solat and qada by text or voice. Answers cite verified sources and related videos from a curated catalog. When no source covers a question, it gives a general answer and suggests confirming with an ustaz or the state mufti office. Includes a guided "journey" that builds your plan from your history and routine (you can upload a timetable image). |
| **Daily Sunnah** | A swipeable card deck of small daily sunnah practices. |
| **Reminders** | Web push reminders tied to prayer times (JAKIM timetable zones, e.g. WLY01). Includes preparation reminders, snooze and per-device settings. |
| **Settings** | Language (EN / BM), reminders, and clearing local data. |

It installs as a **PWA** (manifest and service worker), so it works like an app on your phone.

## Privacy by design

- Your prayer log and plan are stored **on your device** (IndexedDB), not in a central account.
- Voice clips and timetable images are held **only for the length of one request**. They are never written to disk, the database or logs.
- Question text and model output are never logged on the server.
- Secrets stay server-side. Nothing secret is placed in `NEXT_PUBLIC_` variables.
- Server routes have rate limits and input validation (Zod schemas at every API boundary).

---

## AI models used in the app

| Purpose | Provider | Model |
|---|---|---|
| Tanya answers, qada estimate parsing, journey (history, routine, timetable images) | **Nebius Token Factory** (default, OpenAI-compatible API) | `nvidia/Nemotron-3.5-Super-VL` (vision-language) |
| Fallback chat provider | **ILMU** | `ilmu-mini-v3.3` |
| Voice transcription (speech to text) | **ILMU** | `ilmu-asr-v4.2` |

Set `AI_PROVIDER=nebius` (default) or `AI_PROVIDER=ilmu` to switch the chat provider. Transcription always uses ILMU, because the Nebius model takes no audio input.

### How Tanya answers stay grounded

1. **Retrieve** relevant excerpts and FAQs from the curated catalog (`content/catalog/v1`: sources, FAQs, videos, speakers).
2. **Generate** a structured JSON answer with the model.
3. **Validate** the answer against a schema; if it fails, run **one repair** attempt.
4. **Resolve citations** so every reference points to a real source in the catalog. Nothing is invented.
5. If this fails, fall back to a matching FAQ or an honest "I can't answer this" message.

---

## How it was built

| Tool | Role |
|---|---|
| **Kiro** with **Claude Opus 5.5** | AI-assisted development: planning, writing and reviewing the code |
| **Mobbin** | UI/UX reference. We studied real mobile app patterns (onboarding, progress tracking, card decks, chat) to design the "Daybreak" interface |

## Tech stack

- **Framework:** Next.js 16 (App Router), React 19, TypeScript
- **Styling:** Tailwind CSS 4
- **Local storage:** IndexedDB via `idb`
- **Backend:** Next.js route handlers on Vercel; Firebase Admin / Firestore for push subscriptions and reminder scheduling
- **Push:** Web Push (VAPID) via `web-push`; an external cron calls the dispatch and sweep routes (see [docs/cron-setup.md](docs/cron-setup.md))
- **AI client:** `openai` SDK against OpenAI-compatible endpoints (Nebius, ILMU)
- **Validation:** Zod 4
- **Testing:** Vitest (unit, with `fake-indexeddb`), Playwright (end-to-end), Firestore emulator tests

## Project structure

```
app/            Pages (today, qada, tanya, sunnah, reminders, settings) and API routes
components/     UI for each screen, plus the shell and shared UI
content/        Curated catalog, qada guides, prayer timetables
lib/            Contracts (schemas), local DB, ports/adapters, qada and sunnah logic, push, server AI code
public/         Icons, PWA assets, service worker
tests/          Unit, UI and emulator tests
docs/           Setup notes (cron for push reminders)
```

---

## Getting started

**Requirements:** Node.js 20+ and npm.

```bash
npm install
cp .env.example .env.local   # then fill in your keys
npm run dev
```

Open http://localhost:3000.

With `ILMU_MODE=fixture` (the default in `.env.example`), ILMU calls use local fixtures, so you can try the app without an ILMU key. Set `NEBIUS_API_KEY` for live Nebius answers. See `.env.example` for every variable.

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run build` | Lint the content catalog, then build for production |
| `npm start` | Run the production build |
| `npm test` | Unit tests (Vitest) |
| `npm run test:e2e` | End-to-end tests (Playwright) |
| `npm run lint` | ESLint |
| `npm run lint:content` | Check the content catalog |

## Deployment

The app is deployed on **Vercel**. Add the server-only variables from `.env.example` in the Vercel project settings. To turn on push reminders, follow [docs/cron-setup.md](docs/cron-setup.md).

---

## Disclaimer

QadUp is a helper for planning and remembering. It is not a source of fatwa. For rulings about your own situation, please ask a qualified ustaz or your state mufti office.
