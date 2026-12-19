// PUT /api/push/subscriptions/{id}/endpoint (04 §6, §8): the service worker reports a rotated push endpoint.
import { UpdateEndpointRequestSchema } from '@/lib/contracts/schedule';
import { errorResponse, guardJson } from '@/lib/server/guard';
import { authorize, inTransaction, TOKEN_ROUTE } from '@/lib/push/server';

const ROUTE = 'push.endpoint';

export async function PUT(req: Request, ctx: RouteContext<'/api/push/subscriptions/[id]/endpoint'>): Promise<Response> {
  const g = await guardJson(req, { route: ROUTE, ...TOKEN_ROUTE, schema: UpdateEndpointRequestSchema });
  if (!g.ok) return g.response;
  const { id } = await ctx.params;
  const { subscription } = g.body;
  return inTransaction(ROUTE, async (db, tx) => {
    const a = await authorize(db, tx, id, req);
    if ('error' in a) return errorResponse(a.error);
    if (a.sub.status !== 'active') return errorResponse('not_found');
    tx.update(a.ref, { endpoint: subscription.endpoint, keys: subscription.keys, consecutiveFailures: 0, updatedAt: new Date() });
    return Response.json({});
  });
}
