// REM-04 worker against the Firestore emulator with a stub push sender (QS-03 to QS-06).
import { beforeEach, describe, expect, it } from 'vitest';
import { dispatchDueReminders, type SendPush } from '../../functions/src/dispatch';
import { clearFirestore, db } from './setup';

const NOW = new Date('2027-03-02T13:31:00Z');                // 21:31 in Kuala Lumpur, one minute after the 21:30 slot
const KEY = (sub: string, date = '2027-03-02') => `${sub}_s1_${date}_slot`;

const settings = (over: object = {}) => ({
  timezone: 'Asia/Kuala_Lumpur', zone: null, timetableVersion: null, locale: 'en', remindersActive: true,
  pausedUntil: null, quietHours: null,
  slots: [{ slotId: 's1', kind: 'fixed', fixedTime: '21:30', weekdays: [1, 2, 3, 4, 5, 6, 7] }], ...over,
});
const seedSub = (id: string, over: object = {}) => db.doc(`subscriptions/${id}`).set({
  schemaVersion: 1, tokenHash: 'h', endpoint: `https://push.example/${id}`, keys: { p256dh: 'p', auth: 'a' },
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
  const send: SendPush = async (_sub, payload) => { payloads.push(payload); return { statusCode: 201 }; };
  return { payloads, send };
};
const run = (send: SendPush, runId = 'run-1') => dispatchDueReminders({
  db, send, snapshotFor: () => null, now: () => NOW, runId, batchLimit: 200, leaseSec: 90, freshnessSec: 600,
});

describe('dispatchDueReminders (emulator)', () => {
  beforeEach(clearFirestore);

  it('overlapping runs send each due occurrence exactly once with a generic payload', async () => {
    const subs = Array.from({ length: 20 }, (_, i) => `sub${i}`);
    await Promise.all(subs.map(async (s) => { await seedSub(s); await seedOcc(s); }));
    const { payloads, send } = recorder();
    await Promise.all([run(send, 'run-a'), run(send, 'run-b')]);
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
    const { payloads, send } = recorder();
    await run(send);
    expect(payloads).toHaveLength(1);
    expect(await occ(KEY('sub1'))).toMatchObject({ status: 'sent', attempts: 2 });
    expect(await occ(KEY('sub1', '2027-03-03'))).toMatchObject({ status: 'pending', settingsRevision: 1, attempts: 0 });
  });

  it('a live lease held by another run is not reclaimed or sent', async () => {
    await seedSub('sub1');
    await seedOcc('sub1', { status: 'claimed', leaseUntil: new Date(NOW.getTime() + 60_000), attempts: 1 });
    const { payloads, send } = recorder();
    await run(send);
    expect(payloads).toHaveLength(0);
    expect((await occ(KEY('sub1')))?.status).toBe('claimed');
  });

  it('a superseded revision is skipped and never sent', async () => {
    await seedSub('sub1', { settingsRevision: 2 });
    await seedOcc('sub1', { settingsRevision: 1 });
    const { payloads, send } = recorder();
    await run(send);
    expect(payloads).toHaveLength(0);
    expect(await occ(KEY('sub1'))).toMatchObject({ status: 'skipped', lastErrorCategory: 'superseded' });
  });

  it('an occurrence inside quiet hours is skipped without sending', async () => {
    await seedSub('sub1', { settings: settings({ quietHours: { start: '21:00', end: '05:30' } }) });
    await seedOcc('sub1');
    const { payloads, send } = recorder();
    await run(send);
    expect(payloads).toHaveLength(0);
    expect(await occ(KEY('sub1'))).toMatchObject({ status: 'skipped', lastErrorCategory: 'quiet_hours' });
  });

  it('a 410 from the push service expires the subscription and cancels its pending occurrences', async () => {
    await seedSub('sub1');
    await seedOcc('sub1');
    await seedOcc('sub1', { dueAt: new Date('2027-03-03T13:30:00Z'), expiresAt: new Date('2027-03-03T13:40:00Z') }, '2027-03-03');
    const send: SendPush = async () => { throw Object.assign(new Error('gone'), { statusCode: 410 }); };
    await run(send);
    expect((await occ(KEY('sub1')))?.status).toBe('expired');
    expect((await db.doc('subscriptions/sub1').get()).data()?.status).toBe('expired');
    expect((await occ(KEY('sub1', '2027-03-03')))?.status).toBe('cancelled');
  });
});
