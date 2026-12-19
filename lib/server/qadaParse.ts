// POST /api/qada/parse pipeline (QAD-03, 04 §5): description text → editable proposal. Never saved here.
// Only the text and today's local date go to the AI provider. Nothing is logged.
import 'server-only';
import { z } from 'zod';
import { LocalDateSchema } from '@/lib/contracts/common';
import { ParseProposalSchema, PRAYERS, PrayerTypeSchema, type ParseProposal, type PrayerType } from '@/lib/contracts/qada';
import { chatWithRepair, type ChatFn, type AiFailure, type JsonFormat } from './ai';
import { parseJson, type Checked } from './validator';

export const PARSE_TIMEOUT_MS = 12_000; // without reasoning a parse takes ~1 s; a hung call falls back to manual entry

// A calendar-valid date (2027-02-30 is rejected), so bad dates trigger the repair retry, not a silent fix.
const RealDate = LocalDateSchema.refine((d) => new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d, 'not a calendar date');
const nullableCount = z.number().int().min(0).max(100_000).nullable();

// Period shape from 04 §5; T1 maps it to an EstimateEntry. Reversed dates stay as given (shown as field errors).
const AiProposalSchema = z.object({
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

// Measured replies are ~150–300 tokens; 1000 leaves room for 10 periods and still bounds a runaway reply.
const FORMAT: JsonFormat = { name: 'qada_parse', schema: z.toJSONSchema(AiProposalSchema) as Record<string, unknown>, maxTokens: 1000 };

export function validateProposal(raw: string): Checked<ParseProposal> {
  const json = parseJson(raw);
  if (!json.ok) return json;
  const parsed = AiProposalSchema.safeParse(json.value);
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

const NAMES: Record<string, PrayerType> = {
  subuh: 'subuh', suboh: 'subuh', fajr: 'subuh', zohor: 'zohor', zuhur: 'zohor', zuhr: 'zohor', dhuhr: 'zohor',
  asar: 'asar', asr: 'asar', maghrib: 'maghrib', isyak: 'isyak', isya: 'isyak', isha: 'isyak',
};

/**
 * Plain counts only ("Subuh 30, Zohor 20", "30 subuh dan 20 isyak") are read here, with no AI call.
 * Anything else (periods, "selalu", "kadang-kadang", a repeated prayer) returns null and goes to the AI.
 */
export function localCounts(text: string): ParseProposal | null {
  const parts = text.toLowerCase().trim().replace(/[.!]+$/, '').split(/\s*(?:,|;|&|\+|\bdan\b|\band\b)\s*/).filter(Boolean);
  const quickCounts: Partial<Record<PrayerType, number>> = {};
  for (const part of parts) {
    const m = part.match(/^(?:solat\s+)?(?:([a-z]+)\s+(\d{1,5})|(\d{1,5})\s+([a-z]+))(?:\s+(?:kali|times|waktu))?$/);
    const prayer = m ? NAMES[m[1] ?? m[4]] : undefined;
    if (!m || !prayer || prayer in quickCounts) return null;
    quickCounts[prayer] = Number(m[2] ?? m[3]);
  }
  return parts.length ? { periods: [], quickCounts, ambiguities: [] } : null;
}

export async function parseQadaDescription(text: string, today: string, chat: ChatFn, timeoutMs = PARSE_TIMEOUT_MS):
  Promise<{ ok: true; value: ParseProposal } | { ok: false; category: AiFailure | 'provider_invalid_output' }> {
  const local = localCounts(text);
  if (local) return { ok: true, value: local };
  return chatWithRepair(chat, [{ role: 'system', content: systemPrompt(today) }, { role: 'user', content: text }], FORMAT, AbortSignal.timeout(timeoutMs), validateProposal);
}
