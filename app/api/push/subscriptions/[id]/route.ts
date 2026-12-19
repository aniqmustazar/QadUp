// GET and DELETE /api/push/subscriptions/{id} (04 §6). Token in the Authorization header only.
import type { SubscriptionStatusResponse } from '@/lib/contracts/schedule';
import { errorResponse, guardRequest } from '@/lib/server/guard';
import { authorize, cancelPending, inTransaction, pendingDue, TOKEN_ROUTE, type SubscriptionDoc } from '@/lib/push/server';

type Ctx = RouteContext<'/api/push/subscriptions/[id]'>;

export async function GET(req: Request, ctx: Ctx): Promise<Response> {
  const g = await guardRequest(req, { route: 'push.status', ...TOKEN_ROUTE });
  if (!g.ok) return g.response;
  const { id } = await ctx.params;
  return inTransaction('push.status', async (db, tx) => {
    const a = await authorize(db, tx, id, req);
    if ('error' in a) return errorResponse(a.error);
    if (a.sub.status === 'deleted') return errorResponse('not_found');
    const body: SubscriptionStatusResponse = {
      status: a.sub.status, settingsRevision: a.sub.settingsRevision,
      nextDue: a.sub.status === 'active' ? await pendingDue(db, tx, id) : [], suspendedSlots: a.sub.suspendedSlots,
    };
    return Response.json(body);
  });
}

/** Disable or reset: cancels pending delivery and leaves a hash-only tombstone, so a repeated DELETE is still 204. */
export async function DELETE(req: Request, ctx: Ctx): Promise<Response> {
  const g = await guardRequest(req, { route: 'push.delete', ...TOKEN_ROUTE });
  if (!g.ok) return g.response;
  const { id } = await ctx.params;
  return inTransaction('push.delete', async (db, tx) => {
    const a = await authorize(db, tx, id, req);
    if ('error' in a) return errorResponse(a.error);
    if (a.sub.status !== 'deleted') {
      await cancelPending(db, tx, id);
      const tombstone: SubscriptionDoc = {
        tokenHash: a.sub.tokenHash, status: 'deleted', settingsRevision: a.sub.settingsRevision, suspendedSlots: [],
        createdAt: a.sub.createdAt, updatedAt: new Date(), lastDispatchAt: null, consecutiveFailures: 0,
      };
      tx.set(a.ref, tombstone);                              // full overwrite drops endpoint, keys and settings
    }
    return new Response(null, { status: 204 });
  });
}
