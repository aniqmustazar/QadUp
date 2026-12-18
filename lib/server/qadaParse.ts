// POST /api/qada/parse pipeline (QAD-03, 04 §5): description text → editable proposal. Never saved here.
// Only the text and today's local date go to ILMU. Nothing is logged.
import 'server-only';
import { z } from 'zod';
import { LocalDateSchema } from '@/lib/contracts/common';
import { ParseProposalSchema, PRAYERS, PrayerTypeSchema, type ParseProposal } from '@/lib/contracts/qada';
import { chatWithRepair, type ChatFn, type IlmuFailure, type JsonFormat } from './ilmu';
import { parseJson, type Checked } from './validator';

export const PARSE_TIMEOUT_MS = 20_000;

// A calendar-valid date (2027-02-30 is rejected), so bad dates trigger the repair retry, not a silent fix.
const RealDate = LocalDateSchema.refine((d) => new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d, 'not a calendar date');
const nullableCount = z.number().int().min(0).max(100_000).nullable();

// Period shape from 04 §5; T1 maps it to an EstimateEntry. Reversed dates stay as given (shown as field errors).
const IlmuProposalSchema = z.object({
  periods: z.array(z.object({
    mode: z.enum(['dates', 'approx']),
    from: RealDate.nullable(), to: RealDate.nullable(),
    years: z.number().int().min(0).max(100).nullable(), extraDays: z.number().int().min(0).max(36_500).nullable(),
    prayers: z.array(PrayerTypeSchema).min(1),
    pattern: z.enum(['all', 'weekdays', 'custom']), weekdays: z.array(z.number().int().min(1).max(7)),
  })).max(10),
  quickCounts: z.object({ subuh: nullableCount, zohor: nullableCount, asar: nullableCount, maghrib: nullableCount, isyak: nullableCount }),
  ambiguities: z.array(z.object({ field: z.string().max(60), phrase: z.string().max(200), question: z.string().max(300) })).max(10),
});

const FORMAT: JsonFormat = { name: 'qada_parse', schema: z.toJSONSchema(IlmuProposalSchema) as Record<string, unknown> };

export function validateProposal(raw: string): Checked<ParseProposal> {
  const json = parseJson(raw);
  if (!json.ok) return json;
  const parsed = IlmuProposalSchema.safeParse(json.value);
  if (!parsed.success) return { ok: false, problem: `schema mismatch at ${parsed.error.issues[0]?.path.join('.') || 'root'}` };
  const { periods, quickCounts, ambiguities } = parsed.data;
  const counts = Object.fromEntries(PRAYERS.flatMap((p) => quickCounts[p] == null ? [] : [[p, quickCounts[p]]]));  // null = not mentioned, never 0
  return { ok: true, value: ParseProposalSchema.parse({ periods, quickCounts: counts, ambiguities }) };
}

function systemPrompt(today: string): string {
  return [
    `Today is ${today} (Asia/Kuala_Lumpur). The user describes obligatory prayers they missed, in Bahasa Melayu, English or both.`,
    'Reply with one JSON object that matches the given schema. Prayer names: subuh, zohor, asar, maghrib, isyak.',
    'periods: spans of days when prayers were missed. Use mode "dates" with inclusive from/to (YYYY-MM-DD) when dates are known, or mode "approx" with years and extraDays.',
    'pattern "weekdays" with weekdays as ISO numbers (1 = Monday … 7 = Sunday) when only some days apply; otherwise "all" with [].',
    'quickCounts: separate counts the user states directly; null when not mentioned.',
    'Never guess. When a date, count or prayer is unclear, still fill your best reading and add an ambiguity with the field path (e.g. "periods[0].to"), the exact phrase and a short question in the language the user wrote in.',
  ].join('\n');
}

export async function parseQadaDescription(text: string, today: string, chat: ChatFn, timeoutMs = PARSE_TIMEOUT_MS):
  Promise<{ ok: true; value: ParseProposal } | { ok: false; category: IlmuFailure | 'provider_invalid_output' }> {
  return chatWithRepair(chat, [{ role: 'system', content: systemPrompt(today) }, { role: 'user', content: text }], FORMAT, AbortSignal.timeout(timeoutMs), validateProposal);
}
