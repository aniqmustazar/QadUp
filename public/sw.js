// QadUp service worker (04 §8, REM-04). The one root worker. No fetch handler: nothing is cached.
const DB_NAME = 'langkah-solat';
const PUSH_KEY = 'current';
const FALLBACK_URL = '/today?src=push';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// Only same-origin paths may be opened from a notification.
const safeUrl = (u) => (typeof u === 'string' && u.startsWith('/') && !u.startsWith('//') ? u : FALLBACK_URL);

self.addEventListener('push', (event) => {
  let p = {};
  try { p = event.data ? event.data.json() : {}; } catch { /* show the generic copy below */ }
  // Every push must show a notification (userVisibleOnly). No IndexedDB writes here.
  event.waitUntil(self.registration.showNotification(p.title || 'QadUp', {
    body: p.body || 'Your planned check-in is ready',
    tag: p.tag,                                            // slot ID: duplicates replace each other (ADR-17)
    lang: p.locale,
    data: { url: safeUrl(p.url) },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = safeUrl(event.notification.data && event.notification.data.url);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const today = windows.find((c) => new URL(c.url).pathname.startsWith('/today'));
    return today ? today.focus() : self.clients.openWindow(url);
  })());
});

// ---- Minimal IndexedDB access (the idb library is not loaded in the worker) ----

const req = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });

function openDb() {
  const r = indexedDB.open(DB_NAME);
  // The app never created its database: abort rather than create an empty one that would block its schema upgrade.
  r.onupgradeneeded = () => r.transaction.abort();
  return req(r);
}

async function readRegistration() {
  try {
    const db = await openDb();
    try { return await req(db.transaction('pushRegistration').objectStore('pushRegistration').get(PUSH_KEY)); }
    finally { db.close(); }
  } catch { return null; }
}

async function markSetupFailed() {
  try {
    const db = await openDb();
    const store = db.transaction('pushRegistration', 'readwrite').objectStore('pushRegistration');
    const rec = await req(store.get(PUSH_KEY));
    if (rec) await req(store.put({ ...rec, state: 'setupFailed' }, PUSH_KEY));
    db.close();
  } catch { /* the app shows its stored state */ }
}

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    const rec = await readRegistration();
    if (!rec || rec.state !== 'active' || !rec.subscriptionId || !rec.managementToken) return;
    try {
      const sub = event.newSubscription || await self.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: event.oldSubscription && event.oldSubscription.options.applicationServerKey,
      });
      const j = sub.toJSON();
      const res = await fetch(`/api/push/subscriptions/${encodeURIComponent(rec.subscriptionId)}/endpoint`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${rec.managementToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: { endpoint: j.endpoint, keys: { p256dh: j.keys.p256dh, auth: j.keys.auth } } }),
      });
      if (!res.ok) throw new Error(String(res.status));
    } catch {
      await markSetupFailed();
    }
  })());
});
