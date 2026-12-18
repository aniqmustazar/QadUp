// POST /api/tanya/answer (04 §5, TAN-01, TAN-03–TAN-05). Question and answer text are never logged.
import manifest from '@/content/manifest.json';
import faqs from '@/content/catalog/v1/faqs.json';
import routes from '@/content/catalog/v1/routes.json';
import sources from '@/content/catalog/v1/sources.json';
import speakers from '@/content/catalog/v1/speakers.json';
import videos from '@/content/catalog/v1/videos.json';
import { TanyaAnswerRequestSchema } from '@/lib/contracts/tanya';
import { errorResponse, guardJson } from '@/lib/server/guard';
import { ilmuChat } from '@/lib/server/ilmu';
import type { Catalog } from '@/lib/server/resolver';
import { answerTanya } from '@/lib/server/tanyaAnswer';

export const maxDuration = 30;

// shortcut: catalog folder is pinned to v1; move the five imports when T6 publishes v2 (content files are T6's).
const catalog = { version: manifest.catalogVersion, sources, faqs, routes, videos, speakers } as Catalog;

export async function POST(req: Request): Promise<Response> {
  // 1,000-char question + 6,000 chars of context, up to 4 bytes per char in UTF-8, plus JSON overhead.
  const guard = await guardJson(req, { route: 'tanya.answer', maxBytes: 32 * 1024, rate: { limit: 20, windowSec: 60 }, schema: TanyaAnswerRequestSchema });
  if (!guard.ok) return guard.response;
  try {
    const outcome = await answerTanya(guard.body, catalog, ilmuChat);
    return outcome.ok ? Response.json(outcome.value) : errorResponse(outcome.category, { retryAfterSec: 60 });
  } catch {
    return errorResponse('internal');
  }
}
