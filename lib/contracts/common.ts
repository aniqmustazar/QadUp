// Guide §6.1 / design 04 §2. Names are shared with Ainin's guide: change both together.
import { z } from 'zod';

export const LangSchema = z.enum(['ms', 'en']);
export type Lang = z.infer<typeof LangSchema>;

export type ErrorCategory =
  | 'validation_failed' | 'consent_required' | 'payload_too_large' | 'unsupported_media'
  | 'rate_limited' | 'unauthorized' | 'not_found' | 'stale_revision' | 'coverage_unavailable'
  | 'provider_timeout' | 'provider_unavailable' | 'provider_invalid_output' | 'internal'
  | 'local_write_failed' | 'local_quota_exceeded' | 'overlap_unresolved' | 'ambiguity_unresolved'
  | 'not_in_plan' | 'nothing_remaining';   // local: logCompletion refused by the plan

export interface AppError { category: ErrorCategory; retryable: boolean; messageKey: string; retryAfterSec?: number }
export type Result<T> = { ok: true; value: T } | { ok: false; error: AppError };

// Presentation state every screen section uses. Copy comes from messageKey, never from category.
export type ViewStatus = 'empty' | 'loading' | 'success' | 'stale' | 'unsupported' | 'error';
export interface View<T> { status: ViewStatus; data?: T; error?: AppError }

// Error body every route returns (04 §1.4).
export interface ErrorBody { error: AppError }

export const LocalDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const LocalTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
