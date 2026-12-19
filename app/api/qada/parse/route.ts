// POST /api/qada/parse (QAD-03, 04 §5). Returns an editable proposal; nothing is saved or logged.
import { QadaParseRequestSchema } from '@/lib/contracts/qada';
import { localDate, systemClock } from '@/lib/clock';
import { errorResponse, guardJson } from '@/lib/server/guard';
import { aiChat, type ChatFn } from '@/lib/server/ai';
import { parseQadaDescription } from '@/lib/server/qadaParse';

export const maxDuration = 30;

export async function POST(req: Request): Promise<Response> {
  const guard = await guardJson(req, { route: 'qada.parse', maxBytes: 8 * 1024, rate: { limit: 10, windowSec: 60 }, schema: QadaParseRequestSchema });
  if (!guard.ok) return guard.response;
  // Timing only: sizes and durations, never the description or model output (06 §11).
  const m = { id: crypto.randomUUID().slice(0, 8), start: performance.now(), calls: 0, providerMs: 0, promptChars: 0, outputChars: 0 };
  const metered: ChatFn = async (messages, format, signal) => {
    m.calls++;
    m.promptChars += messages.reduce((n, msg) => n + (typeof msg.content === 'string' ? msg.content.length : 0), 0);
    const t = performance.now();
    try { const raw = await aiChat(messages, format, signal); m.outputChars += raw.length; return raw; }
    finally { m.providerMs += performance.now() - t; }
  };
  const log = (outcome: string) => console.info('qada.parse', { req: m.id, outcome, totalMs: Math.round(performance.now() - m.start),
    providerMs: Math.round(m.providerMs), calls: m.calls, promptChars: m.promptChars, outputChars: m.outputChars });
  try {
    // The app serves Malaysia only, so "today" is the Asia/Kuala_Lumpur date (03 §5).
    const result = await parseQadaDescription(guard.body.text, localDate(systemClock.now()), metered);
    log(result.ok ? (m.calls ? 'ok' : 'fast_path') : result.category);
    if (result.ok) return Response.json({ proposal: result.value });
    return errorResponse(result.category, result.category === 'rate_limited' ? { retryAfterSec: 60 } : undefined);
  } catch {
    log('internal');
    return errorResponse('internal');
  }
}
