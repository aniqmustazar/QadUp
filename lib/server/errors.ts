// Stable error JSON for every route (04 §1.4, §2). Copy comes from messageKey in Ainin's lib/i18n catalogs.
import 'server-only';
import type { AppError, ErrorBody, ErrorCategory } from '@/lib/contracts/common';

// HTTP status and retryability per 04 §2. Local-only categories never leave the browser; they fall back to 500.
const HTTP: Partial<Record<ErrorCategory, [status: number, retryable: boolean]>> = {
  validation_failed: [400, false],
  consent_required: [400, false],
  payload_too_large: [413, false],
  unsupported_media: [415, false],
  rate_limited: [429, true],
  unauthorized: [401, false],
  not_found: [404, false],
  stale_revision: [409, true],
  coverage_unavailable: [422, false],
  provider_timeout: [504, true],
  provider_unavailable: [503, true],
  provider_invalid_output: [502, true],
  internal: [500, true],
};

/** `rate_limited` → `error.rateLimited`. Ainin's catalogs must hold one key per category. */
export const messageKey = (category: ErrorCategory): string =>
  `error.${category.replace(/_(\w)/g, (_, c: string) => c.toUpperCase())}`;

export function errorResponse(category: ErrorCategory, init?: { retryAfterSec?: number }): Response {
  const [status, retryable] = HTTP[category] ?? [500, true];
  const error: AppError = { category, retryable, messageKey: messageKey(category) };
  if (init?.retryAfterSec !== undefined) error.retryAfterSec = init.retryAfterSec;
  const headers = init?.retryAfterSec !== undefined ? { 'Retry-After': String(init.retryAfterSec) } : undefined;
  return Response.json({ error } satisfies ErrorBody, { status, headers });
}

/** Last-resort handler: logs only the allowlisted route and error code (06 §11), never bodies or messages. */
export function internalError(route: string, e: unknown): Response {
  console.error('route failed', { route, code: (e as { code?: unknown })?.code ?? null });
  return errorResponse('internal');
}
