// PUT /api/push/subscriptions/{id}/settings (04 §6, REM-04): revision check, cancel old pending, create next.
import { UpdateSettingsRequestSchema } from '@/lib/contracts/schedule';
import { errorResponse, guardJson } from '@/lib/server/guard';
import { authorize, inTransaction, reschedule, TOKEN_ROUTE } from '@/lib/push/server';

const ROUTE = 'push.settings';

export async function PUT(req: Request, ctx: RouteContext<'/api/push/subscriptions/[id]/settings'>): Promise<Response> {
  const g = await guardJson(req, { route: ROUTE, ...TOKEN_ROUTE, schema: UpdateSettingsRequestSchema });
  if (!g.ok) return g.response;
  const { id } = await ctx.params;
  const { expectedRevision, settings } = g.body;
  return inTransaction(ROUTE, async (db, tx) => {
    const a = await authorize(db, tx, id, req);
    if ('error' in a) return errorResponse(a.error);
    if (a.sub.status !== 'active') return errorResponse('not_found');
    if (expectedRevision !== a.sub.settingsRevision) return errorResponse('stale_revision');
    const settingsRevision = a.sub.settingsRevision + 1;
    const now = new Date();
    const { nextDue, suspendedSlots } = await reschedule(db, tx, id, settings, settingsRevision, now);
    tx.update(a.ref, { settings, settingsRevision, suspendedSlots, updatedAt: now });
    return Response.json({ settingsRevision, nextDue, suspendedSlots });
  });
}
