// IndexedDB schema, design 03 §2, §3 and §7. Database `langkah-solat` (name kept per guide §1.6).
import type { DBSchema } from 'idb';
import type { Lang } from '@/lib/contracts/common';
import type { EstimateEntry, PrayerTarget, PrayerType, QadaLogEntry } from '@/lib/contracts/qada';
import type { PushSettings, PushState, ScheduleSlot, TimetableSnapshot } from '@/lib/contracts/schedule';
import type { TanyaSavePreference } from '@/lib/contracts/tanya';
import type { SunnahFilters } from '@/lib/contracts/sunnah';

export const DB_NAME = 'langkah-solat';
export const DB_VERSION = 1;

// 03 §2: single-record stores use these out-of-line keys.
export const PLAN_KEY = 'current';
export const PREFS_KEY = 'app';
export const PUSH_KEY = 'current';

export interface QadaPlanRecord {
  planId: string; revision: number;
  targets: Record<PrayerType, PrayerTarget>;
  entries: EstimateEntry[];
  schedule: { slots: ScheduleSlot[]; nextOverride: PrayerType | null; paused: boolean };
  zone: 'WLY01' | null; coverageConfirmedAt: string | null; updatedAt: string;
}

export interface QadaLogRecord extends QadaLogEntry { undoneAt?: string }

export interface DraftRecord { draftId: string; kind: 'plan' | 'assisted'; payload: unknown; baseRevision: number | null; updatedAt: string }

export interface PreferencesRecord {
  language: Lang; languageSource: 'browser' | 'user';
  tanyaSave: TanyaSavePreference; answerLanguage: Lang | null; localStorageNoticeSeenAt: string | null;
}

export interface PushRegistrationRecord {
  subscriptionId: string | null; managementToken: string | null; endpointHash: string | null;
  settingsRevision: number | null; state: PushState; lastSyncedAt: string | null;
  controls?: Pick<PushSettings, 'quietHours' | 'pausedUntil' | 'remindersActive'>; // set before or while push is on
}

export interface TanyaThreadRecord { threadId: string; title: string; createdAt: string; lastActivityAt: string; language: Lang }

export interface TanyaMessageRecord {
  messageId: string; threadId: string; seq: number;
  role: 'user' | 'assistant'; text: string; inputMode: 'typed' | 'voice';
  status: 'pending' | 'answered' | 'fallback' | 'failed';
  answer?: unknown;                                              // 03 §3.3 answer object, owned by T5
  citations?: { marker: number; sourceIds: string[]; snapshot: { title: string; publisher: string; excerpt: string; url: string; language: string; publishedAt?: string; catalogVersion: string } }[];
  clips?: { videoId: string; speakerId: string; snapshot: { title: string; platform: string; url: string; timestamp?: number } }[];
}

export interface SunnahDayRecord {
  localDate: string; filters: SunnahFilters;
  deckSeed: string; deckOrder: string[]; cursor: number; selected: string[]; seenMilestones: number[];
  items: Record<string, { addedAt: string; doneAt: string | null }>;
  checklistStartedAt: string | null; status: 'active' | 'archived';
}

export interface QadUpDB extends DBSchema {
  qadaPlan: { key: string; value: QadaPlanRecord };
  qadaLog: { key: string; value: QadaLogRecord; indexes: { byPrayerState: [PrayerType, QadaLogEntry['state']]; byLocalDate: string } };
  drafts: { key: string; value: DraftRecord };
  preferences: { key: string; value: PreferencesRecord };
  timetables: { key: [string, string]; value: TimetableSnapshot };
  pushRegistration: { key: string; value: PushRegistrationRecord };
  tanyaThreads: { key: string; value: TanyaThreadRecord; indexes: { byLastActivity: string } };
  tanyaMessages: { key: string; value: TanyaMessageRecord; indexes: { byThreadSeq: [string, number] } };
  sunnahDays: { key: string; value: SunnahDayRecord };
  meta: { key: string; value: string };                          // SUN-01 installSalt
}

export type StoreName = 'qadaPlan' | 'qadaLog' | 'drafts' | 'preferences' | 'timetables' | 'pushRegistration' | 'tanyaThreads' | 'tanyaMessages' | 'sunnahDays' | 'meta';
