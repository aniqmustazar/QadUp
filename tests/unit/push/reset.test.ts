import { beforeEach, describe, expect, it, vi } from 'vitest';

const s = vi.hoisted(() => ({
  calls: [] as string[],
  record: null as Record<string, unknown> | null,
  cancel: 'cancelled' as 'cancelled' | 'pending' | 'failed',
  deleteFails: false,
}));
const EMPTY = { subscriptionId: null, managementToken: null, endpointHash: null, settingsRevision: null, state: 'none', lastSyncedAt: null };

vi.mock('@/lib/db/pushRepo', () => ({
  EMPTY_PUSH: EMPTY,
  getPushRecord: async () => s.record ?? EMPTY,
  putPushRecord: async (r: Record<string, unknown>) => { s.calls.push(`put:${r.state}`); s.record = r; },
}));
vi.mock('@/lib/db/open', () => ({
  deleteQadUpDb: async () => { s.calls.push('wipe'); if (s.deleteFails) throw new Error('blocked'); s.record = null; },
}));
vi.mock('@/lib/push/register', () => ({
  deleteSubscription: async () => { s.calls.push('cancel'); return s.cancel; },
  unsubscribeBrowser: async () => { s.calls.push('unsubscribe'); },
}));

const { clearLocalData, retryPendingCancellation } = await import('@/lib/reset');
const registered = { ...EMPTY, subscriptionId: 'sub', managementToken: 'tok', state: 'active' };

describe('clearLocalData', () => {
  beforeEach(() => { s.calls = []; s.record = null; s.cancel = 'cancelled'; s.deleteFails = false; });

  it('cancels push before wiping and reports both results', async () => {
    s.record = { ...registered };
    expect(await clearLocalData()).toEqual({ local: 'cleared', push: 'cancelled' });
    expect(s.calls).toEqual(['cancel', 'unsubscribe', 'wipe']);
  });

  it('reports push none and only wipes when nothing is registered', async () => {
    expect(await clearLocalData()).toEqual({ local: 'cleared', push: 'none' });
    expect(s.calls).not.toContain('cancel');
  });

  it('keeps a pendingCancellation record with only id and token after a failed cancel', async () => {
    s.record = { ...registered, controls: { quietHours: { start: '23:00', end: '05:30' } } };
    s.cancel = 'pending';
    expect(await clearLocalData()).toEqual({ local: 'cleared', push: 'pending' });
    expect(s.calls).toEqual(['cancel', 'unsubscribe', 'wipe', 'put:cancelPending']);
    expect(s.record).toEqual({ ...EMPTY, subscriptionId: 'sub', managementToken: 'tok', state: 'cancelPending' });
  });

  it('reports local failed separately when the database wipe fails', async () => {
    s.record = { ...registered };
    s.deleteFails = true;
    expect(await clearLocalData()).toEqual({ local: 'failed', push: 'cancelled' });
  });

  it('retryPendingCancellation clears the record once the cancel succeeds, and keeps it while still pending', async () => {
    s.record = { ...EMPTY, subscriptionId: 'sub', managementToken: 'tok', state: 'cancelPending' };
    s.cancel = 'pending';
    await retryPendingCancellation();
    expect(s.record.state).toBe('cancelPending');
    s.cancel = 'cancelled';
    await retryPendingCancellation();
    expect(s.record.state).toBe('none');
  });
});
