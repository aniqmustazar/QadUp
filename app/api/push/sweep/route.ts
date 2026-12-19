// GET|POST /api/push/sweep: sweepReminderData (04 §7), called once a day by an external cron (docs/cron-setup.md).
import { localDate } from '@/lib/clock';
import { sweepReminderData } from '@/lib/push/sweep';
import { cronAuthorized } from '@/lib/server/cron';
import { errorResponse, internalError } from '@/lib/server/errors';
import { adminDb } from '@/lib/server/firebaseAdmin';

const ROUTE = 'push.sweep';

export const maxDuration = 60;

async function handle(req: Request): Promise<Response> {
  if (!cronAuthorized(req)) return errorResponse('unauthorized');
  try {
    const now = new Date();
    const deleted = await sweepReminderData(adminDb(), now);
    console.info('sweep', { ...deleted, localDate: localDate(now) });
    return Response.json(deleted);
  } catch (e) {
    return internalError(ROUTE, e);
  }
}

export const GET = handle;
export const POST = handle;
