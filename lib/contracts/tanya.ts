// Guide §6.4 / design 04 §5.
import { z } from 'zod';
import { LangSchema, type Lang } from './common';

export type TanyaSavePreference = 'save' | 'noSave' | null;      // null = not chosen yet; Send disabled
export interface SourceRef { sourceId: string; title: string; publisher: string; excerpt: string; url: string; language: string; publishedAt?: string; withdrawn: boolean }
export interface Citation { marker: number; sources: SourceRef[] }
export interface ClipRef { videoId: string; platform: 'youtube' | 'tiktok' | 'x'; title: string; speaker: { speakerId: string; name: string }; language: string; durationSec: number; startSec?: number; withdrawn?: boolean }
export interface ConsultationRouteRef { routeId: string; name: string; url: string }

export type TanyaAnswer =
  | { status: 'answered'; messageId: string; label: 'AI-assisted'; text: string; citations: Citation[]; authority?: { jurisdiction: string; note: string }; videos: ClipRef[]; reportIssue: true }
  // No catalog source covers the question: a plain AI answer, labelled unverified, with consultation routes.
  | { status: 'general'; messageId: string; label: 'AI-general'; text: string; routes: ConsultationRouteRef[]; reportIssue: true }
  | { status: 'faq'; messageId: string; faq: { faqId: string; question: string; answer: string; citations: Citation[] }; reportIssue: true }
  | { status: 'limitation'; messageId: string; reason: 'insufficient_evidence' | 'personal_ruling' | 'provider_unavailable' | 'invalid_output'; routes: ConsultationRouteRef[]; reportIssue: true };

export interface TanyaAskInput { messageId: string; question: string; answerLanguage: Lang; appLanguage: Lang; threadId: string }
export interface TranscribeResult { transcript: string; detectedLanguage: 'ms' | 'en' | 'mixed' }
export type RecorderState = 'idle' | 'recording' | 'consent' | 'uploading' | 'transcript' | 'error';
export interface TanyaThreadSummary { threadId: string; title: string; lastActivityAt: string; saved: boolean }

// ---- Routes (04 §5). Strict: unknown fields are rejected. ----

// POST /api/tanya/answer: question ≤ 1,000 chars; ≤ 6 prior turns; ≤ 6,000 chars context.
export const TanyaAnswerRequestSchema = z.strictObject({
  requestId: z.uuid(),
  question: z.string().trim().min(1).max(1000),
  context: z.array(z.strictObject({ role: z.enum(['user', 'assistant']), text: z.string().max(6000) })).max(6)
    .refine((turns) => turns.reduce((n, t) => n + t.text.length, 0) <= 6000, 'context too long'),
  answerLanguage: LangSchema,
  appLanguage: LangSchema,
  catalogVersion: z.string().max(40),
});
export type TanyaAnswerRequest = z.infer<typeof TanyaAnswerRequestSchema>;

// POST /api/tanya/transcribe (multipart): the non-file fields. Audio ≤ 3 MB is checked by the route.
export const TranscribeFieldsSchema = z.strictObject({
  consent: z.literal('true'),
  durationSec: z.coerce.number().positive().max(30),
});
export const TRANSCRIBE_MAX_BYTES = 3 * 1024 * 1024;

// ILMU structured output (04 §5). The model never supplies URLs or titles.
export const IlmuAnswerSchema = z.object({
  status: z.enum(['answered', 'insufficient_evidence', 'personal_ruling', 'out_of_scope']),
  answer: z.string().max(4000),
  claimSourceIds: z.array(z.object({ marker: z.number().int().min(1).max(20), sourceIds: z.array(z.string()).min(1).max(3) })).max(20),
  reason: z.string().max(500),
  videoIds: z.array(z.string()).max(3),
});
export type IlmuAnswer = z.infer<typeof IlmuAnswerSchema>;
