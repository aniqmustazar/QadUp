// Guide §6.3 / design 03 §3.1–§3.2 and §3.6, 04 §6.
import { z } from 'zod';
import { LangSchema, LocalTimeSchema } from './common';
import { PrayerTypeSchema, type PrayerType } from './qada';

export type PushState = 'none' | 'active' | 'paused' | 'denied' | 'unsupported'
  | 'setupFailed' | 'cancelPending' | 'cancelFailed';            // 03 §3.2 pushRegistration.state

export type TimetableAvailability =
  | { status: 'covered'; zone: 'WLY01'; version: string; coveredTo: string }
  | { status: 'notConfirmed' | 'expired' | 'missing' | 'zoneMismatch' };

export interface ScheduleSlot {                                   // 03 §3.1 slot
  slotId: string; kind: 'anchored' | 'fixed' | 'prep'; anchor?: PrayerType; offsetMinutes?: number;
  fixedTime?: string; weekdays: number[]; prayersPerSlot: number; active: boolean;
}

export interface NextReminder { slotId: string; kind: ScheduleSlot['kind']; localDate: string; localTime: string; suspended: boolean }

export type ReminderSetupStep = 'coverage' | 'routine' | 'preview' | 'pushOptIn' | 'iosInstallHint' | 'done';

export interface ReminderState {
  timetable: TimetableAvailability; slots: ScheduleSlot[]; next: NextReminder | null;
  suspendedSlots: string[]; push: PushState; quietHours: { start: string; end: string } | null; pausedUntil: string | null;
}

// 03 §3.2 / guide §11.2 step 14: content/timetables/WLY01/<year>.v<n>.json and the IndexedDB `timetables` copy.
export interface TimetableDay { imsak: string; subuh: string; syuruk: string; zohor: string; asar: string; maghrib: string; isyak: string }
export interface TimetableSnapshot {
  zone: 'WLY01'; version: string;
  source: { publisher: 'JAKIM e-Solat'; url: string; importedAt: string; verifiedAt: string | null; verifiedBy: string | null };
  coveredFrom: string; coveredTo: string;
  days: Record<string, TimetableDay>;                            // key: local YYYY-MM-DD, values local HH:mm
}

// ---- Push routes (04 §6). Strict: unknown fields are rejected. ----

const WeekdaysSchema = z.array(z.number().int().min(1).max(7)).min(1);

// Server-side slot: minimum needed for delivery (03 §3.6), no qada prayer or counts.
export const PushSlotSchema = z.discriminatedUnion('kind', [
  z.strictObject({ slotId: z.string().min(1).max(40), kind: z.literal('anchored'), anchor: PrayerTypeSchema, offsetMinutes: z.number().int().min(-120).max(240), weekdays: WeekdaysSchema }),
  z.strictObject({ slotId: z.string().min(1).max(40), kind: z.literal('prep'), anchor: PrayerTypeSchema, offsetMinutes: z.number().int().min(-120).max(240), weekdays: WeekdaysSchema }),
  z.strictObject({ slotId: z.string().min(1).max(40), kind: z.literal('fixed'), fixedTime: LocalTimeSchema, weekdays: WeekdaysSchema }),
]);

export const PushSettingsSchema = z.strictObject({
  timezone: z.literal('Asia/Kuala_Lumpur'),
  zone: z.literal('WLY01').nullable(),
  timetableVersion: z.string().max(40).nullable(),
  locale: LangSchema,
  remindersActive: z.boolean(),
  pausedUntil: z.iso.datetime().nullable(),
  quietHours: z.strictObject({ start: LocalTimeSchema, end: LocalTimeSchema }).nullable(),
  slots: z.array(PushSlotSchema).max(10),
});
export type PushSettings = z.infer<typeof PushSettingsSchema>;

export const PushSubscriptionSchema = z.strictObject({
  endpoint: z.url({ protocol: /^https$/ }).max(2048),
  keys: z.strictObject({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

export const CreateSubscriptionRequestSchema = z.strictObject({ subscription: PushSubscriptionSchema, settings: PushSettingsSchema });
export const UpdateSettingsRequestSchema = z.strictObject({ expectedRevision: z.number().int().nonnegative(), settings: PushSettingsSchema });
export const SnoozeRequestSchema = z.strictObject({ slotId: z.string().min(1).max(40), minutes: z.union([z.literal(10), z.literal(15), z.literal(30)]) });
export const UpdateEndpointRequestSchema = z.strictObject({ subscription: PushSubscriptionSchema });

export interface NextDue { slotId: string; localDate: string; dueAt: string }
export interface CreateSubscriptionResponse { subscriptionId: string; managementToken: string; settingsRevision: number; nextDue: NextDue[] }
export interface SubscriptionStatusResponse { status: string; settingsRevision: number; nextDue: NextDue[]; suspendedSlots: string[] }

// Generic notification payload (REM-04): no qada content.
export interface PushPayload { v: 1; template: string; locale: 'ms' | 'en'; title: string; body: string; url: string; tag: string }
