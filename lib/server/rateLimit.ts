// Fixed-window rate buckets in Firestore `rateLimits` (ADR-13, QUAL-02). Raw IPs are never stored or logged.
import 'server-only';
import { createHash } from 'node:crypto';
import { adminDb } from './firebaseAdmin';

/** Salted hash of the caller's IP. Throws when RATE_LIMIT_SALT is missing rather than storing unsalted hashes. */
export function clientKey(req: Request): string {
  const salt = process.env.RATE_LIMIT_SALT;
  if (!salt) throw new Error('RATE_LIMIT_SALT is not set');
  // Vercel overwrites x-forwarded-for with the client IP; elsewhere it is caller-controlled.
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  return createHash('sha256').update(`${salt}:${ip}`).digest('base64url').slice(0, 32);
}

export type RateResult = { ok: true } | { ok: false; retryAfterSec: number };

/** Counts one request in `rateLimits/{route:client:window}`; over the limit returns the seconds left in the window. */
export async function checkRate(route: string, client: string, rate: { limit: number; windowSec: number }, now = Date.now()): Promise<RateResult> {
  const window = Math.floor(now / 1000 / rate.windowSec);
  const windowEnd = (window + 1) * rate.windowSec * 1000;
  const db = adminDb();
  const ref = db.collection('rateLimits').doc(`${route}:${client}:${window}`);
  const count = await db.runTransaction(async (tx) => {
    const n = (((await tx.get(ref)).get('count') as number | undefined) ?? 0) + 1;
    // expiresAt = window + 1 hour (03 §9), read by the TTL policy and T4's sweep.
    tx.set(ref, { count: n, expiresAt: new Date(windowEnd + 3_600_000) });
    return n;
  });
  return count <= rate.limit ? { ok: true } : { ok: false, retryAfterSec: Math.max(1, Math.ceil((windowEnd - now) / 1000)) };
}
