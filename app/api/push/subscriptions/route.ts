// POST /api/push/subscriptions (04 §6, REM-03). Creates the subscription and its first occurrences in one transaction.
import { CreateSubscriptionRequestSchema, type CreateSubscriptionResponse } from '@/lib/contracts/schedule';
import { errorResponse, guardJson } from '@/lib/server/guard';
import { inTransaction, randomId, reschedule, sha256, type SubscriptionDoc } from '@/lib/push/server';

const ROUTE = 'push.create';

export async function POST(req: Request): Promise<Response> {
  const g = await guardJson(req, { route: ROUTE, maxBytes: 8_192, rate: { limit: 5, windowSec: 3_600 }, schema: CreateSubscriptionRequestSchema });
  if (!g.ok) return g.response;
  const { subscription, settings } = g.body;
  const subscriptionId = randomId(16);
  const managementToken = randomId(32);                     // returned once; only its hash is stored (ADR-02)
  const now = new Date();

  return inTransaction(ROUTE, async (db, tx) => {
    const { nextDue, suspendedSlots } = await reschedule(db, tx, subscriptionId, settings, 1, now);
    // Every slot outside coverage: nothing could ever send, so no subscription is created (offer fixed time).
    if (settings.slots.length > 0 && suspendedSlots.length === settings.slots.length) return errorResponse('coverage_unavailable');
    const doc: SubscriptionDoc = {
      tokenHash: sha256(managementToken), status: 'active', endpoint: subscription.endpoint, keys: subscription.keys,
      settingsRevision: 1, settings, suspendedSlots, createdAt: now, updatedAt: now, lastDispatchAt: null, consecutiveFailures: 0,
    };
    tx.create(db.collection('subscriptions').doc(subscriptionId), doc);
    const body: CreateSubscriptionResponse = { subscriptionId, managementToken, settingsRevision: 1, nextDue };
    return Response.json(body, { status: 201 });
  });
}
