# Reminder cron setup (free plans)

Push reminders are sent by two Next.js routes on Vercel. A free external cron calls them. Firestore stays on the Spark plan; there is no Firebase scheduled function.

| Route | When | What it does |
|---|---|---|
| `/api/push/dispatch` | every 1 minute | Claims due occurrences (lease), sends them, materializes the next day |
| `/api/push/sweep` | once a day, 03:00 Asia/Kuala_Lumpur | Deletes old occurrences, expired subscriptions, stale rate buckets |

Both routes accept `GET` or `POST`, and both require the header `Authorization: Bearer <CRON_SECRET>`. Anything else gets `401`.

## 1. Vercel environment variables (server-only, never `NEXT_PUBLIC_`)

| Name | Value |
|---|---|
| `CRON_SECRET` | A long random string, e.g. the output of `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` |
| `VAPID_PUBLIC_KEY` | Same value as `NEXT_PUBLIC_VAPID_PUBLIC_KEY` |
| `VAPID_PRIVATE_KEY` | The private half of that pair. Mark it **Sensitive** |
| `VAPID_SUBJECT` | `mailto:<your address>` |
| `DISPATCH_BATCH_LIMIT`, `DISPATCH_LEASE_SECONDS`, `DISPATCH_FRESHNESS_SECONDS` | Optional. Defaults: 200, 90, 600 |

You also need the existing Firebase Admin variables (`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`). Redeploy after you change any variable.

To make a VAPID pair once: `npx web-push generate-vapid-keys`.

## 2. cron-job.org (recommended)

1. Create a free account at cron-job.org → **Create cronjob**.
2. **URL:** `https://<your-app>.vercel.app/api/push/dispatch`
3. **Schedule:** every 1 minute.
4. **Advanced → Request method:** `POST`.
5. **Advanced → Headers:** add `Authorization` with the value `Bearer <CRON_SECRET>`.
6. Save, then use **Test run**. You should get a `200` response with a body like `{"runId":"…","sent":0,…}`. A `401` means the header is wrong. A `500` means an environment variable is missing; the Vercel log shows `route failed { route: 'push.dispatch', code: … }`.
7. Create a second job for `/api/push/sweep` with the same header, scheduled daily at 03:00 in the `Asia/Kuala_Lumpur` time zone.

Turn on the failure notification email so you know when calls start failing.

## 3. Alternative: Cloudflare Worker cron trigger

`wrangler.toml`:

```toml
name = "qadup-cron"
main = "worker.js"
compatibility_date = "2026-12-01"

[triggers]
crons = ["* * * * *", "0 19 * * *"]   # every minute; 19:00 UTC = 03:00 Kuala Lumpur
```

`worker.js`:

```js
export default {
  async scheduled(event, env, ctx) {
    const path = event.cron === '0 19 * * *' ? '/api/push/sweep' : '/api/push/dispatch';
    const res = await fetch(env.APP_URL + path, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.CRON_SECRET}` },
    });
    if (!res.ok) console.error(path, res.status);
  },
};
```

Then run:

```powershell
npx wrangler secret put CRON_SECRET
npx wrangler deploy --var APP_URL:https://<your-app>.vercel.app
```

## Notes

- Overlapping calls are safe. Each occurrence is claimed in a Firestore transaction with a lease, so a slow call and the next minute's call never send the same reminder twice.
- A call stops claiming new work after 50 seconds. Anything left over is picked up by the next minute's call. `maxDuration` is 60 seconds.
- Spark quota: each dispatch call runs two queries even when nothing is due, which is about 2,900 reads a day, well under the free 50,000. Each sent reminder costs about 5 to 7 reads and writes.

## Emulator tests (no Blaze needed; needs Java 21+ on PATH)

```powershell
firebase emulators:exec --only firestore --project qadup-staging "npx vitest run --config tests/emulator/vitest.config.ts"
```
