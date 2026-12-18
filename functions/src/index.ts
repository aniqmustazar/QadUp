// Firebase Functions entry: the two scheduled jobs of REM-04. Logs carry counts and run IDs only (06 §11).
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { defineInt, defineSecret, defineString } from 'firebase-functions/params';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import type { TimetableSnapshot } from '../../lib/contracts/schedule';
import { localDate } from '../../lib/clock';
import { dispatchDueReminders as dispatch, type SendPush } from './dispatch';
import { sweepReminderData as sweep } from './sweep';

const VAPID_PRIVATE_KEY = defineSecret('VAPID_PRIVATE_KEY');
const VAPID_PUBLIC_KEY = defineString('VAPID_PUBLIC_KEY');
const VAPID_SUBJECT = defineString('VAPID_SUBJECT');
const DISPATCH_BATCH_LIMIT = defineInt('DISPATCH_BATCH_LIMIT', { default: 200 });
const DISPATCH_LEASE_SECONDS = defineInt('DISPATCH_LEASE_SECONDS', { default: 90 });
const DISPATCH_FRESHNESS_SECONDS = defineInt('DISPATCH_FRESHNESS_SECONDS', { default: 600 });

const REGION = 'asia-southeast1';                            // Q-05
const TIME_ZONE = 'Asia/Kuala_Lumpur';

initializeApp();

// The build copies content/timetables next to dist/ (ADR-03). Only verified snapshots are ever used (G-01).
const TIMETABLE_DIR = join(__dirname, '../../content/timetables/WLY01');
const snapshots: { n: number; s: TimetableSnapshot }[] = existsSync(TIMETABLE_DIR)
  ? readdirSync(TIMETABLE_DIR).flatMap((f) => {
      const m = /^\d{4}\.v(\d+)\.json$/.exec(f);
      if (!m) return [];
      const s = JSON.parse(readFileSync(join(TIMETABLE_DIR, f), 'utf8')) as TimetableSnapshot;
      return s.source?.verifiedAt ? [{ n: Number(m[1]), s }] : [];
    })
  : [];
/** Highest verified version covering the date, or null (anchored and prep slots then suspend). */
const snapshotFor = (d: string) =>
  snapshots.filter(({ s }) => s.coveredFrom <= d && d <= s.coveredTo).sort((a, b) => b.n - a.n)[0]?.s ?? null;

export const dispatchDueReminders = onSchedule(
  { schedule: 'every 1 minutes', timeZone: TIME_ZONE, region: REGION, secrets: [VAPID_PRIVATE_KEY], timeoutSeconds: 60, retryCount: 0 },
  async () => {
    const webPush = await import('web-push');                // ESM-only package
    const vapidDetails = { subject: VAPID_SUBJECT.value(), publicKey: VAPID_PUBLIC_KEY.value(), privateKey: VAPID_PRIVATE_KEY.value() };
    const send: SendPush = (sub, payload) => webPush.sendNotification(sub, payload, { TTL: 900, urgency: 'high', vapidDetails });
    const runId = randomUUID();
    const started = Date.now();
    const counts = await dispatch({
      db: getFirestore(), send, snapshotFor, now: () => new Date(), runId,
      batchLimit: DISPATCH_BATCH_LIMIT.value(), leaseSec: DISPATCH_LEASE_SECONDS.value(), freshnessSec: DISPATCH_FRESHNESS_SECONDS.value(),
    });
    logger.info('dispatch', { runId, durationMs: Date.now() - started, ...counts });
  },
);

export const sweepReminderData = onSchedule(
  { schedule: '0 3 * * *', timeZone: TIME_ZONE, region: REGION, timeoutSeconds: 300 },
  async () => {
    const now = new Date();
    const deleted = await sweep(getFirestore(), now);
    const today = localDate(now);
    const coveredTo = snapshots.map(({ s }) => s.coveredTo).sort().at(-1);
    const daysToExpiry = coveredTo ? Math.round((Date.parse(coveredTo) - Date.parse(today)) / 86_400_000) : null;
    logger.info('sweep', { ...deleted, timetableDaysToExpiry: daysToExpiry });   // metric timetable.days_to_expiry
  },
);
