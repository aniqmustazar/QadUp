// Request guard for every route (QUAL-02, 05 §4): origin, size, rate, strict Zod. Signatures fixed by T0; T5 imports these.
import 'server-only';
import type { z } from 'zod';
import { errorResponse, internalError } from './errors';
import { checkRate, clientKey } from './rateLimit';

export { errorResponse } from './errors';

export interface GuardOptions {
  route: string;                                   // rate bucket name, e.g. 'tanya.answer'
  maxBytes: number;                                // request body limit
  rate: { limit: number; windowSec: number };
}

/** Successful guard. `clientKey` is the salted hash used for rate buckets; never log raw IPs. */
export type GuardResult<T> = { ok: true; body: T; clientKey: string } | { ok: false; response: Response };

/** Same-origin only. Browsers omit Origin on same-origin GET/HEAD, so only those may arrive without it. */
function originAllowed(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return req.method === 'GET' || req.method === 'HEAD';
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  try { return new URL(origin).host === host; } catch { return false; }
}

/**
 * Origin check, declared-size limit and rate limit, without reading the body (multipart routes).
 * A chunked body has no Content-Length: the caller must still cap what it reads.
 */
export async function guardRequest(req: Request, opts: GuardOptions): Promise<GuardResult<null>> {
  if (!originAllowed(req)) return { ok: false, response: errorResponse('unauthorized') };
  if (Number(req.headers.get('content-length') ?? 0) > opts.maxBytes) return { ok: false, response: errorResponse('payload_too_large') };
  try {
    const key = clientKey(req);
    const rate = await checkRate(opts.route, key, opts.rate);
    if (!rate.ok) return { ok: false, response: errorResponse('rate_limited', { retryAfterSec: rate.retryAfterSec }) };
    return { ok: true, body: null, clientKey: key };
  } catch (e) {
    return { ok: false, response: internalError(opts.route, e) };
  }
}

/** Reads at most `max` bytes; null when the body is larger (413 before the full read, QUAL-02). */
async function readCapped(req: Request, max: number): Promise<string | null> {
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** guardRequest + JSON parse + strict Zod validation (unknown fields rejected by the strict schemas in lib/contracts). */
export async function guardJson<S extends z.ZodType>(req: Request, opts: GuardOptions & { schema: S }): Promise<GuardResult<z.infer<S>>> {
  const guard = await guardRequest(req, opts);
  if (!guard.ok) return guard;
  const text = await readCapped(req, opts.maxBytes);
  if (text === null) return { ok: false, response: errorResponse('payload_too_large') };
  let json: unknown;
  try { json = JSON.parse(text); } catch { return { ok: false, response: errorResponse('validation_failed') }; }
  const parsed = opts.schema.safeParse(json);
  // Zod issues are not echoed: they can quote the submitted values (04 §1.3).
  if (!parsed.success) return { ok: false, response: errorResponse('validation_failed') };
  return { ok: true, body: parsed.data, clientKey: guard.clientKey };
}
