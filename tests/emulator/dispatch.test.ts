// REM-04 dispatch route against the Firestore emulator, with web-push mocked (QS-03 to QS-06). Ported from the
// Firebase worker tests: same scenarios, now through app/api/push/dispatch (auth, env parsing, real handler).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearFirestore, db } from './setup';

type Send = (sub: unknown, payload: string) => Promise<{ statusCode: number }>;
const push = vi.hoisted(() => ({ send: null as Send | null }));
vi.mock('web-push', () => ({ sendNotification: (sub: unknown, payload: string) => push.send!(sub, payload) }));

const SECRET = 'test-cron-secret';
const NOW = new Date('2027-03-02T13:31:00Z');                // 21:31 in Kuala Lumpur, one minute after the 21:30 slot
const KEY = (sub: string, date = '2027-03-02') => `${sub}_s1_${date}_slot`;

const settings = (over: object = {}) => ({
  timezone: 'Asia/Kuala_Lumpur', zone: null, timetableVersion: null, locale: 'en', remindersActive: true,
  pausedUntil: null, quietHours: null,
  slots: [{ slotId: 's1', kind: 'fixed', fixedTime: '21:30', weekdays: [1, 2, 3, 4, 5, 6, 7] }], ...over,
});
const seedSub = (id: string, over: object = {}) => db.doc(`subscriptions/${id}`).set({
  tokenHash: 'h', endpoint: `https://push.example/${id}`, keys: { p256dh: 'p', auth: 'a' }, suspendedSlots: [],
  status: 'active', settingsRevision: 1, settings: settings(), createdAt: NOW, updatedAt: NOW,
  lastDispatchAt: null, consecutiveFailures: 0, ...over,
});
const seedOcc = (sub: string, over: object = {}, date = '2027-03-02') => db.doc(`occurrences/${KEY(sub, date)}`).set({
  schemaVersion: 1, subscriptionId: sub, slotId: 's1', kind: 'slot', localDate: date, settingsRevision: 1,
  timetableVersion: null, dueAt: new Date('2027-03-02T13:30:00Z'), expiresAt: new Date('2027-03-02T13:40:00Z'),
  status: 'pending', leaseUntil: null, attempts: 0, workerRunId: null, lastErrorCategory: null, sentAt: null,
  providerStatus: null, ...over,
});
const occ = async (key: string) => (await db.doc(`occurrences/${key}`).get()).data();
const recorder = () => {
  const payloads: string[] = [];
  push.send = async (_sub, payload) => { payloads.push(payload); return { statusCode: 201 }; };
  return payloads;
};

const { GET, POST } = await import('@/app/api/push/dispatch/route');
const call = (method: 'GET' | 'POST' = 'POST', auth: string | null = `Bearer ${SECRET}`) =>
  (method === 'GET' ? GET : POST)(new Request('http://localhost/api/push/dispatch', { method, headers: auth ? { authorization: auth } : {} }));

describe('POST /api/push/dispatch (emulator)', () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] });                   // only Date: real timers keep the Firestore client working
    vi.setSystemTime(NOW);
    Object.assign(process.env, {
      CRON_SECRET: SECRET, VAPID_SUBJECT: 'mailto:test@example.invalid', VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv',
    });
  });
  afterAll(() => vi.useRealTimers());
  beforeEach(async () => { push.send = null; await clearFirestore(); });

  it('a missing or wrong Authorization header gets 401 and sends nothing', async () => {
    await seedSub('sub1');
    await seedOcc('sub1');
    const payloads = recorder();
    expect((await call('POST', null)).status).toBe(401);
    expect((await call('POST', 'Bearer wrong')).status).toBe(401);
    expect((await call('POST', SECRET)).status).toBe(401);  // secret without the Bearer prefix
    expect(payloads).toHaveLength(0);
    expect((await occ(KEY('sub1')))?.status).toBe('pending');
  });

  it('an unset CRON_SECRET refuses every call with 401', async () => {
    delete process.env.CRON_SECRET;
    try {
      expect((await call('POST', 'Bearer ')).status).toBe(401);
      expect((await call('POST', 'Bearer undefined')).status).toBe(401);
    } finally {
      process.env.CRON_SECRET = SECRET;
    }
  });

  it('GET with the secret works like POST and returns the counts', async () => {
    await seedSub('sub1');
    await seedOcc('sub1');
    recorder();
    const res = await call('GET');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ sent: 1 });
  });

  it('overlapping runs send each due occurrence exactly once with a generic payload', async () => {
    const subs = Array.from({ length: 20 }, (_, i) => `sub${i}`);
    await Promise.all(subs.map(async (s) => { await seedSub(s); await seedOcc(s); }));
    const payloads = recorder();
    await Promise.all([call(), call()]);
    expect(payloads).toHaveLength(20);
    for (const s of subs) expect((await occ(KEY(s)))?.status).toBe('sent');
    expect(JSON.parse(payloads[0])).toEqual({
      v: 1, template: 'checkin', locale: 'en', title: 'QadUp', body: 'Your planned check-in is ready', url: '/today?src=push', tag: 's1',
    });
    expect(payloads.join()).not.toMatch(/subuh|zohor|asar|maghrib|isyak/i);
  });

  it('a lapsed lease is reclaimed, sent once and the next day is materialized', async () => {
    await seedSub('sub1');
    await seedOcc('sub1', { status: 'claimed', leaseUntil: new Date(NOW.getTime() - 1000), attempts: 1 });
    const payloads = recorder();
    await call();
    expect(payloads).toHaveLength(1);
    expect(await occ(KEY('sub1'))).toMatchObject({ status: 'sent', attempts: 2 });
    expect(await occ(KEY('sub1', '2027-03-03'))).toMatchObject({ status: 'pending', settingsRevision: 1, attempts: 0, schemaVersion: 1 });
  });

  it('a live lease held by another run is not reclaimed or sent', async () => {
    await seedSub('sub1');
    await seedOcc('sub1', { status: 'claimed', leaseUntil: new Date(NOW.getTime() + 60_000), attempts: 1 });
    const payloads = recorder();
    await call();
    expect(payloads).toHaveLength(0);
    expect((await occ(KEY('sub1')))?.status).toBe('claimed');
  });

  it('a superseded revision is skipped and never sent', async () => {
    await seedSub('sub1', { settingsRevision: 2 });
    await seedOcc('sub1', { settingsRevision: 1 });
    const payloads = recorder();
    await call();
    expect(payloads).toHaveLength(0);
    expect(await occ(KEY('sub1'))).toMatchObject({ status: 'skipped', lastErrorCategory: 'superseded' });
  });

  it('an occurrence past its freshness window is dropped as late and not sent', async () => {
    await seedSub('sub1');
    await seedOcc('sub1', { expiresAt: new Date(NOW.getTime() - 1000) });
    const payloads = recorder();
    await call();
    expect(payloads).toHaveLength(0);
    expect(await occ(KEY('sub1'))).toMatchObject({ status: 'failed', lastErrorCategory: 'late' });
  });

  it('an occurrence inside quiet hours is skipped without sending', async () => {
    await seedSub('sub1', { settings: settings({ quietHours: { start: '21:00', end: '05:30' } }) });
    await seedOcc('sub1');
    const payloads = recorder();
    await call();
    expect(payloads).toHaveLength(0);
    expect(await occ(KEY('sub1'))).toMatchObject({ status: 'skipped', lastErrorCategory: 'quiet_hours' });
  });

  it('a 503 from the push service is retried later while the occurrence is still fresh', async () => {
    await seedSub('sub1');
    await seedOcc('sub1');
    push.send = async () => { throw Object.assign(new Error('busy'), { statusCode: 503 }); };
    await call();
    expect(await occ(KEY('sub1'))).toMatchObject({ status: 'pending', attempts: 1, lastErrorCategory: 'provider_unavailable' });
  });

  it('a 410 from the push service expires the subscription and cancels its pending occurrences', async () => {
    await seedSub('sub1');
    await seedOcc('sub1');
    await seedOcc('sub1', { dueAt: new Date('2027-03-03T13:30:00Z'), expiresAt: new Date('2027-03-03T13:40:00Z') }, '2027-03-03');
    push.send = async () => { throw Object.assign(new Error('gone'), { statusCode: 410 }); };
    await call();
    expect((await occ(KEY('sub1')))?.status).toBe('expired');
    expect((await db.doc('subscriptions/sub1').get()).data()?.status).toBe('expired');
    expect((await occ(KEY('sub1', '2027-03-03')))?.status).toBe('cancelled');
  });

  it('the batch limit caps how many occurrences one call handles', async () => {
    process.env.DISPATCH_BATCH_LIMIT = '3';
    try {
      const subs = Array.from({ length: 5 }, (_, i) => `sub${i}`);
      await Promise.all(subs.map(async (s) => { await seedSub(s); await seedOcc(s); }));
      const payloads = recorder();
      await call();
      expect(payloads).toHaveLength(3);
    } finally {
      delete process.env.DISPATCH_BATCH_LIMIT;
    }
  });
});
