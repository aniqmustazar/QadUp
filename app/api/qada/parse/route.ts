// POST /api/qada/parse (QAD-03, 04 §5). Returns an editable proposal; nothing is saved or logged.
import { QadaParseRequestSchema } from '@/lib/contracts/qada';
import { localDate, systemClock } from '@/lib/clock';
import { errorResponse, guardJson } from '@/lib/server/guard';
import { ilmuChat } from '@/lib/server/ilmu';
import { parseQadaDescription } from '@/lib/server/qadaParse';

export const maxDuration = 30;

export async function POST(req: Request): Promise<Response> {
  const guard = await guardJson(req, { route: 'qada.parse', maxBytes: 8 * 1024, rate: { limit: 10, windowSec: 60 }, schema: QadaParseRequestSchema });
  if (!guard.ok) return guard.response;
  try {
    // The app serves Malaysia only, so "today" is the Asia/Kuala_Lumpur date (03 §5).
    const result = await parseQadaDescription(guard.body.text, localDate(systemClock.now()), ilmuChat);
    if (result.ok) return Response.json({ proposal: result.value });
    return errorResponse(result.category, result.category === 'rate_limited' ? { retryAfterSec: 60 } : undefined);
  } catch {
    return errorResponse('internal');
  }
}
