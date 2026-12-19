import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeFirestore } from './fakeFirestore';

const db = fakeFirestore();
vi.mock('@/lib/server/firebaseAdmin', () => ({ adminDb: () => db }));
vi.mock('@/lib/server/rateLimit', () => ({ clientKey: () => 'client', checkRate: async () => ({ ok: true }) }));
vi.mock('@/lib/clock', () => ({
  localDate: (d: Date) => d.toISOString().slice(0, 10),
  localTime: (d: Date) => d.toISOString().slice(11, 16),
}));
// Fixed slots resolve (UTC stands in for local time); anchored slots are outside coverage.
vi.mock('@/lib/schedule', () => ({
  nextEligibleDate: (_s: unknown, d: string) => d,
  isInQuietHours: () => false,
  resolveSlot: (s: { slotId: string; kind: string; fixedTime?: string }, date: string) => s.kind === 'fixed'
    ? { suspended: false, slotId: s.slotId, kind: s.kind, localDate: date, localTime: s.fixedTime, dueAt: `${date}T${s.fixedTime}:00Z` }
    : { suspended: true, slotId: s.slotId, reason: 'coverage_unavailable' },
}));

const { POST: create } = await import('@/app/api/push/subscriptions/route');
const { DELETE: remove } = await import('@/app/api/push/subscriptions/[id]/route');
const { PUT: putSettings } = await import('@/app/api/push/subscriptions/[id]/settings/route');

const fixed = { slotId: 's3', kind: 'fixed', fixedTime: '21:30', weekdays: [1, 2, 3, 4, 5, 6, 7] };
const anchored = { slotId: 's1', kind: 'anchored', anchor: 'maghrib', offsetMinutes: 20, weekdays: [1, 2, 3, 4, 5, 6, 7] };
const settings = (slots: unknown[]) => ({
  timezone: 'Asia/Kuala_Lumpur', zone: null, timetableVersion: null, locale: 'en',
  remindersActive: true, pausedUntil: null, quietHours: null, slots,
});
const subscription = { endpoint: 'https://push.example.test/fictional', keys: { p256dh: 'p256', auth: 'auth' } };

function request(method: string, path: string, body?: unknown, token?: string): Request {
  return new Request(`http://localhost${path}`, {
    method,
    headers: {
      origin: 'http://localhost', 'x-forwarded-host': 'localhost',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) }) as never;

async function subscribe(): Promise<{ subscriptionId: string; managementToken: string }> {
  const res = await create(request('POST', '/api/push/subscriptions', { subscription, settings: settings([fixed]) }));
  expect(res.status).toBe(201);
  return res.json();
}

describe('push subscription routes', () => {
  beforeEach(() => db.store.clear());

  it('creates a subscription, returns the token once and stores only its hash', async () => {
    const { subscriptionId, managementToken } = await subscribe();
    expect(managementToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const stored = db.store.get(`subscriptions/${subscriptionId}`)!;
    expect(JSON.stringify(stored)).not.toContain(managementToken);
    expect([...db.store.keys()].some((k) => k.startsWith(`occurrences/${subscriptionId}_s3_`))).toBe(true);
  });

  it('rejects unknown fields with 400 validation_failed', async () => {
    const res = await create(request('POST', '/api/push/subscriptions', { subscription, settings: settings([fixed]), counts: 14 }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.category).toBe('validation_failed');
  });

  it('returns 422 coverage_unavailable and creates nothing when every slot is outside coverage', async () => {
    const res = await create(request('POST', '/api/push/subscriptions', { subscription, settings: settings([anchored]) }));
    expect(res.status).toBe(422);
    expect((await res.json()).error.category).toBe('coverage_unavailable');
    expect(db.store.size).toBe(0);
  });

  it('returns 401 without a token, and with a wrong token', async () => {
    const { subscriptionId } = await subscribe();
    const body = { expectedRevision: 1, settings: settings([fixed]) };
    expect((await putSettings(request('PUT', `/x/${subscriptionId}/settings`, body), ctx(subscriptionId))).status).toBe(401);
    expect((await putSettings(request('PUT', `/x/${subscriptionId}/settings`, body, 'A'.repeat(43)), ctx(subscriptionId))).status).toBe(401);
  });

  it('never accepts the token from the query string (401)', async () => {
    const { subscriptionId, managementToken } = await subscribe();
    const req = request('PUT', `/x/${subscriptionId}/settings?token=${managementToken}`, { expectedRevision: 1, settings: settings([fixed]) });
    expect((await putSettings(req, ctx(subscriptionId))).status).toBe(401);
  });

  it('returns 404 for an unknown subscription', async () => {
    const id = 'B'.repeat(22);
    const res = await putSettings(request('PUT', `/x/${id}/settings`, { expectedRevision: 1, settings: settings([fixed]) }, 'A'.repeat(43)), ctx(id));
    expect(res.status).toBe(404);
  });

  it('returns 409 stale_revision on an old expectedRevision, and 200 with revision 2 on the current one', async () => {
    const { subscriptionId, managementToken } = await subscribe();
    const stale = await putSettings(request('PUT', `/x/${subscriptionId}/settings`, { expectedRevision: 0, settings: settings([fixed]) }, managementToken), ctx(subscriptionId));
    expect(stale.status).toBe(409);
    const fresh = await putSettings(request('PUT', `/x/${subscriptionId}/settings`, { expectedRevision: 1, settings: settings([fixed]) }, managementToken), ctx(subscriptionId));
    expect(fresh.status).toBe(200);
    expect((await fresh.json()).settingsRevision).toBe(2);
  });

  it('DELETE cancels pending occurrences and stays 204 when repeated', async () => {
    const { subscriptionId, managementToken } = await subscribe();
    expect((await remove(request('DELETE', `/x/${subscriptionId}`, undefined, managementToken), ctx(subscriptionId))).status).toBe(204);
    expect((await remove(request('DELETE', `/x/${subscriptionId}`, undefined, managementToken), ctx(subscriptionId))).status).toBe(204);
    const occ = [...db.store.entries()].filter(([k]) => k.startsWith('occurrences/')).map(([, v]) => v.status);
    expect(occ.length).toBeGreaterThan(0);
    expect(occ.every((s) => s === 'cancelled')).toBe(true);
    expect(db.store.get(`subscriptions/${subscriptionId}`)!.endpoint).toBeUndefined();
  });
});
