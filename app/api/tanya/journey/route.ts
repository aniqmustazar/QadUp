// POST /api/tanya/journey: step "history" (what the user remembers) or "routine" (timetable image or typed busy times).
// The image is held only for this request: never logged, stored or saved in a chat.
import { IMAGE_MAX_BYTES, JourneyRequestSchema } from '@/lib/contracts/journey';
import { aiChat } from '@/lib/server/ai';
import { errorResponse, guardJson } from '@/lib/server/guard';
import { extractHistory, extractRoutine } from '@/lib/server/journey';

export const maxDuration = 30;

export async function POST(req: Request): Promise<Response> {
  const guard = await guardJson(req, { route: 'tanya.journey', maxBytes: Math.ceil(IMAGE_MAX_BYTES * 4 / 3) + 16 * 1024, rate: { limit: 10, windowSec: 60 }, schema: JourneyRequestSchema });
  if (!guard.ok) return guard.response;
  const body = guard.body;
  try {
    if (body.step === 'history') {
      const out = await extractHistory(body.turns, body.lang, aiChat);
      return out.ok ? Response.json({ history: out.value }) : errorResponse(out.category, out.category === 'rate_limited' ? { retryAfterSec: 60 } : undefined);
    }
    if (!body.image === !body.text) return errorResponse('validation_failed');   // exactly one of image or text
    if (body.image && Buffer.byteLength(body.image.slice(body.image.indexOf(',') + 1), 'base64') > IMAGE_MAX_BYTES) return errorResponse('payload_too_large');
    const out = await extractRoutine(body, body.lang, aiChat);
    return out.ok ? Response.json({ routine: out.value }) : errorResponse(out.category, out.category === 'rate_limited' ? { retryAfterSec: 60 } : undefined);
  } catch {
    return errorResponse('internal');
  }
}
