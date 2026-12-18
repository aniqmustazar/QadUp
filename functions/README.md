> **DEPRECATED (2026-12-19).** No Blaze plan: dispatch now runs in the Next.js route `app/api/push/dispatch`
> (and the daily sweep in `app/api/push/sweep`), called by a free external cron (see `docs/cron-setup.md`).
> The logic moved to `lib/push/dispatch.ts`, `lib/push/sweep.ts` and `lib/push/occurrences.ts`. This folder is kept,
> frozen, only until the route is proven, then it will be deleted. Do not deploy it or change it.

# QadUp reminder worker (REM-04)

Two scheduled Firebase Functions in `asia-southeast1`:

- `dispatchDueReminders` runs every minute. It claims due occurrences in a transaction with a 90 s lease. It checks that the subscription is active, that the revision is current, and that the occurrence is not paused or in quiet hours. Then it sends the generic payload through `web-push` (TTL 900, urgency high). A 404 or 410 expires the subscription. A 429, 5xx or network error is retried while the occurrence is still fresh. Each finished occurrence materializes the next one.
- `sweepReminderData` runs daily at 03:00 Asia/Kuala_Lumpur. It deletes occurrences 7 days after `expiresAt`, subscriptions that have been expired for more than 30 days, and stale rate buckets. It also logs `timetableDaysToExpiry`.

The build compiles the shared `lib/schedule` (and `lib/clock`) together with `src/` into `dist/`, then copies `content/timetables/`. No hand-kept copy exists (ADR-03). The worker uses only snapshots that have `source.verifiedAt` set.

Nothing here has been run, built or deployed. Run these yourself, from the repository root unless noted. Check the commands against current Firebase docs first.

## One-time install

```powershell
npm install
```

```powershell
npm --prefix functions install firebase-functions@latest
```

```powershell
npm --prefix functions install
```

The first command installs the root packages. The build type-checks `lib/contracts` against the root `zod`, and the emulator tests use the root `vitest` and `firebase-admin`.

## Build (also runs automatically before deploy)

```powershell
npm --prefix functions run build
```

Expected: `functions/dist/functions/src/index.js` exists, and so does `functions/dist/content/timetables/WLY01/` once T6 or G-01 adds a snapshot.

## Emulator tests

```powershell
firebase emulators:exec --only firestore --project qadup-staging "npx vitest run --config tests/emulator/vitest.config.ts"
```

Expected: 12 tests pass (6 rules and 6 dispatch). The dispatch tests need T1's `lib/clock` and T2's `lib/schedule` merged, not the stubs.

## Deploy (only when Aniq authorises; guide §11.2)

1. Set the secret. Paste the private key at the prompt:

   ```powershell
   firebase functions:secrets:set VAPID_PRIVATE_KEY --project qadup-staging
   ```

2. Fill `functions/.env.qadup-staging` with **public** values: `VAPID_PUBLIC_KEY` and `VAPID_SUBJECT` (`mailto:`).
3. Deploy the rules and indexes:

   ```powershell
   firebase deploy --only firestore:rules,firestore:indexes --project qadup-staging
   ```

4. Deploy the functions:

   ```powershell
   firebase deploy --only functions --project qadup-staging
   ```

5. Check Cloud Scheduler. There should be a job that runs every minute for `dispatchDueReminders` and a daily job for `sweepReminderData`.
6. Turn on the TTL policies on `occurrences.expiresAt` and `rateLimits.expiresAt` in the Firestore **TTL** tab (Proposed).

For production, use `--project qadup-prod` with its own `functions/.env.qadup-prod` and its own VAPID pair.
