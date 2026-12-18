// Browser side of push (REM-03): permission, subscribe, the /api/push calls and settings sync. Browser only.
import type { AppError, ErrorBody, Result } from '@/lib/contracts/common';
import {
  PushSettingsSchema, type CreateSubscriptionResponse, type PushSettings, type SubscriptionStatusResponse, type TimetableSnapshot,
} from '@/lib/contracts/schedule';
import { localDate, systemClock } from '@/lib/clock';
import { openQadUpDb } from '@/lib/db/open';
import { DEFAULT_CONTROLS, EMPTY_PUSH, getPushRecord, putPushRecord, type PushControls, type PushRecord } from '@/lib/db/pushRepo';
import { PLAN_KEY, PREFS_KEY, type PreferencesRecord, type QadaPlanRecord } from '@/lib/db/schema';

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (category: AppError['category'], messageKey: string): Result<never> =>
  ({ ok: false, error: { category, retryable: category === 'internal', messageKey } });

export const pushSupported = (): boolean =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const NETWORK: AppError = { category: 'internal', retryable: true, messageKey: 'error.network' };

/** Same-origin JSON call. The token travels only in the Authorization header (04 §6). */
export async function api<T>(method: string, path: string, token: string | null, body?: unknown): Promise<Result<T>> {
  try {
    const res = await fetch(path, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.ok) return ok((res.status === 204 ? undefined : await res.json()) as T);
    const err = (await res.json().catch(() => null)) as ErrorBody | null;
    return { ok: false, error: err?.error ?? { category: 'internal', retryable: true, messageKey: 'error.internal' } };
  } catch {
    return { ok: false, error: NETWORK };
  }
}

const subPath = (id: string, tail = '') => `/api/push/subscriptions/${encodeURIComponent(id)}${tail}`;

const base64UrlToBytes = (s: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Registers the one root service worker and subscribes with the public VAPID key. */
export async function subscribeBrowser(): Promise<PushSubscription> {
  const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!key) throw new Error('NEXT_PUBLIC_VAPID_PUBLIC_KEY is not set');
  await navigator.serviceWorker.register('/sw.js');
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(key) });
}

export async function unsubscribeBrowser(): Promise<void> {
  if (!pushSupported()) return;
  const reg = await navigator.serviceWorker.getRegistration();
  await (await reg?.pushManager.getSubscription())?.unsubscribe();
}

/** DELETE with the stored token. 404 means already gone. Retryable failures stay 'pending'; a rejected token is 'failed'. */
export async function deleteSubscription(rec: PushRecord): Promise<'cancelled' | 'pending' | 'failed'> {
  if (!rec.subscriptionId || !rec.managementToken) return 'cancelled';
  const r = await api<void>('DELETE', subPath(rec.subscriptionId), rec.managementToken);
  if (r.ok || r.error.category === 'not_found') return 'cancelled';
  return r.error.retryable ? 'pending' : 'failed';
}

// TODO(contract): read through T1's planRepo/prefsRepo and T2's timetableRepo once merged (Phase C). Read-only here.
export async function readLocal(): Promise<{ plan: QadaPlanRecord | null; prefs: PreferencesRecord | null; timetable: TimetableSnapshot | null }> {
  const db = await openQadUpDb();
  const [plan, prefs, all] = await Promise.all([db.get('qadaPlan', PLAN_KEY), db.get('preferences', PREFS_KEY), db.getAll('timetables')]);
  const today = localDate(systemClock.now());
  const wly = all.filter((t) => t.zone === 'WLY01').sort((a, b) => b.coveredTo.localeCompare(a.coveredTo));
  return { plan: plan ?? null, prefs: prefs ?? null, timetable: wly.find((t) => t.coveredFrom <= today && today <= t.coveredTo) ?? wly[0] ?? null };
}

/** Server settings: slot times only, never counts, logs or qada prayer types (REM-03, ADR-15). */
function buildSettings(local: Awaited<ReturnType<typeof readLocal>>, controls: PushControls): Result<PushSettings> {
  const slots = (local.plan?.schedule.slots ?? []).filter((s) => s.active).map((s) => s.kind === 'fixed'
    ? { slotId: s.slotId, kind: s.kind, fixedTime: s.fixedTime, weekdays: s.weekdays }
    : { slotId: s.slotId, kind: s.kind, anchor: s.anchor, offsetMinutes: s.offsetMinutes ?? 0, weekdays: s.weekdays });
  const parsed = PushSettingsSchema.safeParse({
    timezone: 'Asia/Kuala_Lumpur', zone: local.plan?.zone ?? null, timetableVersion: local.timetable?.version ?? null,
    locale: local.prefs?.language ?? 'ms', ...controls, slots,
  });
  return parsed.success ? ok(parsed.data) : fail('validation_failed', 'error.validationFailed');
}

/**
 * Enable push. Call directly from the click handler: the permission request is the first await, because Safari
 * keeps user activation only for a request made straight from the gesture.
 */
export async function enable(): Promise<Result<void>> {
  const permission = await Notification.requestPermission();
  const rec = await getPushRecord();
  if (permission !== 'granted') {
    await putPushRecord({ ...rec, state: permission === 'denied' ? 'denied' : 'none' });
    return ok(undefined);
  }
  if (rec.state === 'active' && rec.subscriptionId) return ok(undefined);

  const settings = buildSettings(await readLocal(), { ...DEFAULT_CONTROLS, ...rec.controls });
  if (!settings.ok) return settings;
  let sub: PushSubscription;
  try { sub = await subscribeBrowser(); } catch {
    await putPushRecord({ ...rec, state: 'setupFailed' });
    return fail('internal', 'error.pushSetupFailed');
  }
  const json = sub.toJSON();
  const subscription = { endpoint: json.endpoint, keys: { p256dh: json.keys?.p256dh, auth: json.keys?.auth } };
  const res = await api<CreateSubscriptionResponse>('POST', '/api/push/subscriptions', null, { subscription, settings: settings.value });
  if (!res.ok) {
    await sub.unsubscribe().catch(() => false);          // no orphan endpoint (REM-03 failure table)
    await putPushRecord({ ...rec, state: 'setupFailed' });
    return res;
  }
  const active: PushRecord = {
    ...rec, subscriptionId: res.value.subscriptionId, managementToken: res.value.managementToken,
    settingsRevision: res.value.settingsRevision, state: 'active', lastSyncedAt: systemClock.now().toISOString(),
  };
  try {
    await putPushRecord(active);
  } catch (e) {
    // The token exists only in memory now: cancel the server side rather than leave an unmanageable subscription.
    await deleteSubscription(active);
    await sub.unsubscribe().catch(() => false);
    throw e;
  }
  return ok(undefined);
}

/** Disable: DELETE, then unsubscribe. A failed DELETE keeps the token as 'cancelFailed' for the user's Retry. */
export async function disable(): Promise<Result<void>> {
  const rec = await getPushRecord();
  const result = await deleteSubscription(rec);
  await unsubscribeBrowser().catch(() => {});             // the old endpoint then answers 410 and the worker expires it
  await putPushRecord(result === 'cancelled' ? { ...EMPTY_PUSH, controls: rec.controls } : { ...rec, state: 'cancelFailed' });
  return result === 'cancelled' ? ok(undefined) : fail('internal', 'error.pushCancelFailed');
}

/**
 * Store control changes and, when push is active, PUT the rebuilt settings (REM-04 "Changes").
 * T1 calls this after updateSchedule, setLanguage and when the plan target is reached ({ remindersActive: false }, ADR-15).
 */
export async function syncPushSettings(patch: Partial<PushControls> = {}): Promise<Result<void>> {
  const rec = await getPushRecord();
  const controls = { ...DEFAULT_CONTROLS, ...rec.controls, ...patch };
  const settings = buildSettings(await readLocal(), controls);
  if (!settings.ok) return settings;
  const next: PushRecord = { ...rec, controls };
  if (rec.state !== 'active' || !rec.subscriptionId || !rec.managementToken) {
    await putPushRecord(next);                             // kept for when push is enabled
    return ok(undefined);
  }
  const put = (expectedRevision: number | null) =>
    api<{ settingsRevision: number }>('PUT', subPath(rec.subscriptionId!, '/settings'), rec.managementToken, { expectedRevision, settings: settings.value });
  let res = await put(rec.settingsRevision);
  if (!res.ok && res.error.category === 'stale_revision') {
    // Another tab changed settings: refetch the revision and reapply this change once (REM-03 concurrency).
    const status = await api<SubscriptionStatusResponse>('GET', subPath(rec.subscriptionId), rec.managementToken);
    if (status.ok) res = await put(status.value.settingsRevision);
  }
  if (res.ok) {
    await putPushRecord({ ...next, settingsRevision: res.value.settingsRevision, lastSyncedAt: systemClock.now().toISOString() });
    return ok(undefined);
  }
  // 401/404: the server no longer knows this token; clear the registration and offer re-enable (04 §2).
  if (res.error.category === 'unauthorized') await putPushRecord({ ...EMPTY_PUSH, controls, state: 'setupFailed' });
  else if (res.error.category === 'not_found') await putPushRecord({ ...EMPTY_PUSH, controls });
  else await putPushRecord(next);
  return res;
}

export async function snooze(slotId: string, minutes: 10 | 15 | 30): Promise<Result<{ dueAt: string }>> {
  const rec = await getPushRecord();
  if (rec.state !== 'active' || !rec.subscriptionId) return fail('not_found', 'error.notFound');
  return api<{ dueAt: string }>('POST', subPath(rec.subscriptionId, '/snooze'), rec.managementToken, { slotId, minutes });
}
