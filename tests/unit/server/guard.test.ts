import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const rate = vi.hoisted(() => ({ result: { ok: true } as { ok: true } | { ok: false; retryAfterSec: number } }));
vi.mock('@/lib/server/rateLimit', () => ({ clientKey: () => 'client', checkRate: async () => rate.result }));

const { errorResponse, guardJson } = await import('@/lib/server/guard');

const opts = { route: 'test', maxBytes: 64, rate: { limit: 5, windowSec: 60 }, schema: z.strictObject({ a: z.number() }) };
const post = (body: string, headers: Record<string, string> = {}) => new Request('http://localhost/api/test', {
  method: 'POST', body, headers: { origin: 'http://localhost', 'x-forwarded-host': 'localhost', 'content-type': 'application/json', ...headers },
});

describe('errorResponse', () => {
  it('returns the stable error JSON with status 404 and messageKey error.notFound', async () => {
    const res = errorResponse('not_found');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { category: 'not_found', retryable: false, messageKey: 'error.notFound' } });
  });
});

describe('guardJson', () => {
  beforeEach(() => { rate.result = { ok: true }; });

  it('accepts a valid same-origin body', async () => {
    const g = await guardJson(post('{"a":1}'), opts);
    expect(g.ok && g.body).toEqual({ a: 1 });
  });

  it('rejects a cross-site origin with 401', async () => {
    const g = await guardJson(post('{"a":1}', { origin: 'https://evil.example' }), opts);
    expect(!g.ok && g.response.status).toBe(401);
  });

  it('rejects a body over maxBytes with 413', async () => {
    const g = await guardJson(post(JSON.stringify({ a: 1, pad: 'x'.repeat(100) })), opts);
    expect(!g.ok && g.response.status).toBe(413);
  });

  it('rejects unknown fields and bad JSON with 400', async () => {
    expect((await guardJson(post('{"a":1,"b":2}'), opts) as { response: Response }).response.status).toBe(400);
    expect((await guardJson(post('{not json'), opts) as { response: Response }).response.status).toBe(400);
  });

  it('returns 429 with Retry-After when the bucket is full', async () => {
    rate.result = { ok: false, retryAfterSec: 42 };
    const g = await guardJson(post('{"a":1}'), opts);
    expect(!g.ok && g.response.status).toBe(429);
    expect(!g.ok && g.response.headers.get('Retry-After')).toBe('42');
  });
});
