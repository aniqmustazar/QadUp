// QUAL-02: browsers cannot read or write reminder data; only the Admin SDK can (firestore.rules).
import { beforeEach, describe, expect, it } from 'vitest';
import { clearFirestore, HOST, PROJECT } from './setup';

const base = `http://${HOST}/v1/projects/${PROJECT}/databases/(default)/documents`;

describe('firestore.rules', () => {
  beforeEach(clearFirestore);

  for (const collection of ['subscriptions', 'occurrences', 'rateLimits']) {
    it(`unauthenticated client read of ${collection} is denied with 403`, async () => {
      expect((await fetch(`${base}/${collection}/any`)).status).toBe(403);
    });

    it(`unauthenticated client write to ${collection} is denied with 403`, async () => {
      const res = await fetch(`${base}/${collection}?documentId=x`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: { status: { stringValue: 'pending' } } }),
      });
      expect(res.status).toBe(403);
    });
  }
});
