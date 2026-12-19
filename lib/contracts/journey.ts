// Tanya "My Journey" (POST /api/tanya/journey). The model only extracts; every number it gives is checked here.
import { z } from 'zod';
import { LangSchema } from './common';

export const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:MM, 00:00–23:59');
export const BusySchema = z.object({ weekday: z.number().int().min(1).max(7), start: HHMM, end: HHMM })
  .refine((b) => b.end > b.start, 'end must be after start');
export type Busy = z.infer<typeof BusySchema>;
export const RoutineSchema = z.object({ busy: z.array(BusySchema).max(80), unclearCells: z.array(z.string().max(200)).max(20) });
export type Routine = z.infer<typeof RoutineSchema>;

const perWeek = z.number().int().min(0).max(7).nullable();   // misses of one prayer in one week; null = not said
const span = z.number().int().min(0).max(5000).nullable();
// What the model returns: the period as the user said it (years/months/weeks), never a computed total.
export const HistoryExtractSchema = z.object({
  periodLabel: z.string().max(80).nullable(),
  period: z.object({ years: span, months: span, weeks: span }),
  missedPerWeek: z.object({ subuh: perWeek, zohor: perWeek, asar: perWeek, maghrib: perWeek, isyak: perWeek }),
  needsConfirmation: z.boolean(),
  questions: z.array(z.string().min(1).max(300)).max(3),
});
export type HistoryExtract = z.infer<typeof HistoryExtractSchema>;
/** Route reply: the extract plus approximateWeeks, computed on the server from `period`. */
export type HistoryResult = HistoryExtract & { approximateWeeks: number | null };

export const IMAGE_MAX_BYTES = 4 * 1024 * 1024;
export const JourneyRequestSchema = z.discriminatedUnion('step', [
  z.strictObject({
    step: z.literal('history'), lang: LangSchema,
    turns: z.array(z.strictObject({ role: z.enum(['user', 'assistant']), text: z.string().trim().min(1).max(1000) })).min(1).max(8),
  }),
  z.strictObject({
    step: z.literal('routine'), lang: LangSchema,
    image: z.string().regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/).max(Math.ceil(IMAGE_MAX_BYTES * 4 / 3) + 40).optional(),
    text: z.string().trim().min(1).max(1000).optional(),
  }),
]);
export type JourneyRequest = z.infer<typeof JourneyRequestSchema>;
