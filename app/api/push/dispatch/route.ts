// GET|POST /api/push/dispatch: dispatchDueReminders (REM-04), called every minute by an external cron (docs/cron-setup.md).
// Replaces the Firebase scheduled function, so Firestore can stay on the free Spark plan. Logs counts and the run ID only (06 §11).
import { randomUUID } from 'node:crypto';
import { sendNotification } from 'web-push';
import { dispatchDueReminders, type SendPush } from '@/lib/push/dispatch';
import { envPositiveInt, freshnessSec } from '@/lib/push/occurrences';
import { snapshotFor } from '@/lib/push/timetables';
import { cronAuthorized } from '@/lib/server/cron';
import { errorResponse, internalError } from '@/lib/server/errors';
import { adminDb } from '@/lib/server/firebaseAdmin';

const ROUTE = 'push.dispatch';

// The dispatcher stops claiming new work after 50 s (TIME_BUDGET_MS); 60 s is within the Vercel Hobby limit.
export const maxDuration = 60;

function vapid() {
  const subject = process.env.VAPID_SUBJECT, publicKey = process.env.VAPID_PUBLIC_KEY, privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!subject || !publicKey || !privateKey) throw Object.assign(new Error('VAPID env missing'), { code: 'vapid_env_missing' });
  return { subject, publicKey, privateKey };
}

async function handle(req: Request): Promise<Response> {
  if (!cronAuthorized(req)) return errorResponse('unauthorized');
  try {
    const vapidDetails = vapid();
    const send: SendPush = (sub, payload) => sendNotification(sub, payload, { TTL: 900, urgency: 'high', vapidDetails });
    const runId = randomUUID();
    const started = Date.now();
    const counts = await dispatchDueReminders({
      db: adminDb(), send, snapshotFor, now: () => new Date(), runId,
      batchLimit: envPositiveInt('DISPATCH_BATCH_LIMIT', 200),
      leaseSec: envPositiveInt('DISPATCH_LEASE_SECONDS', 90),
      freshnessSec: freshnessSec(),
    });
    console.info('dispatch', { runId, durationMs: Date.now() - started, ...counts });
    return Response.json({ runId, ...counts });
  } catch (e) {
    return internalError(ROUTE, e);
  }
}

// Both verbs: some free cron services can only send GET.
export const GET = handle;
export const POST = handle;
