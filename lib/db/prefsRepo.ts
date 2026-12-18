// NAV-02 language and TAN-06 tanyaSave: the single `app` preferences record (03 §3.2).
import type { Lang } from '@/lib/contracts/common';
import { openQadUpDb } from './open';
import { PREFS_KEY, type PreferencesRecord } from './schema';

/** BM when any browser locale has primary subtag `ms` (ms, ms-MY), else English (NAV-02). */
export function detectLanguage(languages: readonly string[]): Lang {
  return languages.some((t) => t.toLowerCase().split('-')[0] === 'ms') ? 'ms' : 'en';
}

function browserLanguages(): readonly string[] {
  const nav = globalThis.navigator;
  return nav?.languages?.length ? nav.languages : nav?.language ? [nav.language] : [];
}

export function defaults(): PreferencesRecord {
  return { language: detectLanguage(browserLanguages()), languageSource: 'browser', tanyaSave: null, answerLanguage: null, localStorageNoticeSeenAt: null };
}

export async function get(): Promise<PreferencesRecord | undefined> {
  return (await openQadUpDb()).get('preferences', PREFS_KEY);
}

/** Read-merge-write in one transaction; a first write starts from detected defaults. */
export async function update(patch: Partial<PreferencesRecord>): Promise<PreferencesRecord> {
  const tx = (await openQadUpDb()).transaction('preferences', 'readwrite');
  const next = { ...((await tx.store.get(PREFS_KEY)) ?? defaults()), ...patch };
  await tx.store.put(next, PREFS_KEY);
  await tx.done;
  return next;
}
