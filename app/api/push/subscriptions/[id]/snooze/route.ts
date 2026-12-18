// POST /api/push/subscriptions/{id}/snooze (04 §6, ADR-14): one-off `snooze` occurrence at now + 10/15/30 min.
import { SnoozeRequestSchema } from '@/lib/contracts/schedule';
import { localDate, localTime } from '@/lib/clock';
import { errorResponse, guardJson } from '@/lib/server/guard';
import { occurrenceDoc, occurrenceKey } from '@/lib/push/occurrences';
import { authorize, inTransaction, TOKEN_ROUTE } from '@/lib/push/server';

const ROUTE = 'push.snooze';

export async function POST(req: Request, ctx: RouteContext<'/api/push/subscriptions/[id]/snooze'>): Promise<Response> {
  const g = await guardJson(req, { route: ROUTE, ...TOKEN_ROUTE, schema: SnoozeRequestSchema });
  if (!g.ok) return g.response;
  const { id } = await ctx.params;
  const { slotId, minutes } = g.body;
  return inTransaction(ROUTE, async (db, tx) => {
    const a = await authorize(db, tx, id, req);
    if ('error' in a) return errorResponse(a.error);
    if (a.sub.status !== 'active' || !a.sub.settings) return errorResponse('not_found');
    const slot = a.sub.settings.slots.find((s) => s.slotId === slotId);
    if (!slot) return errorResponse('validation_failed');
    const dueAt = new Date(Date.now() + minutes * 60_000);
    const doc = { ...occurrenceDoc(id, slot, { localDate: localDate(dueAt), dueAt }, a.sub.settingsRevision, a.sub.settings.timetableVersion), kind: 'snooze' as const };
    // Same slot snoozed to the same minute twice → same key, one notification.
    tx.set(db.collection('occurrences').doc(occurrenceKey(doc, localTime(dueAt).replace(':', ''))), doc);
    return Response.json({ dueAt: dueAt.toISOString() });
  });
}
