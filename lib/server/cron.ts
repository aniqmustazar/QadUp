// Auth for the external-cron routes (app/api/push/dispatch, app/api/push/sweep).
import 'server-only';
import { createHash, timingSafeEqual } from 'node:crypto';

/** True only for `Authorization: Bearer <CRON_SECRET>`. An unset secret refuses every call instead of running open. */
export function cronAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error('cron route refused: CRON_SECRET is not set');
    return false;
  }
  // Hash both sides so timingSafeEqual always gets equal lengths and the length of the secret does not leak.
  const digest = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(digest(req.headers.get('authorization') ?? ''), digest(`Bearer ${secret}`));
}
