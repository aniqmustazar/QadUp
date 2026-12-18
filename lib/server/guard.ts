// STUB — owned by T3. Keep these signatures; replace the bodies.
import 'server-only';
import type { z } from 'zod';
import type { ErrorCategory } from '@/lib/contracts/common';

const notImplemented = (): never => { throw new Error('not implemented: owned by T3'); };

export interface GuardOptions {
  route: string;                                   // rate bucket name, e.g. 'tanya.answer'
  maxBytes: number;                                // request body limit
  rate: { limit: number; windowSec: number };
}

/** Successful guard. `clientKey` is the salted hash used for rate buckets; never log raw IPs. */
export type GuardResult<T> = { ok: true; body: T; clientKey: string } | { ok: false; response: Response };

/** Origin check, size limit and rate limit, without reading the body (multipart routes). */
export async function guardRequest(req: Request, opts: GuardOptions): Promise<GuardResult<null>> {
  void req; void opts;
  return notImplemented();
}

/** guardRequest + JSON parse + strict Zod validation (unknown fields rejected). */
export async function guardJson<S extends z.ZodType>(req: Request, opts: GuardOptions & { schema: S }): Promise<GuardResult<z.infer<S>>> {
  void req; void opts;
  return notImplemented();
}

/** Stable error JSON `{ error: { category, retryable, messageKey } }` with the HTTP status from 04 §2. */
export function errorResponse(category: ErrorCategory, init?: { retryAfterSec?: number }): Response {
  void category; void init;
  return notImplemented();
}
