// POST /api/tanya/answer pipeline (04 §5, TAN-01, TAN-03–TAN-05): retrieve → ILMU → validate (one repair) → resolve,
// else FAQ or limitation. Server only; nothing here is persisted or logged.
import 'server-only';
import { z } from 'zod';
import type { Lang } from '@/lib/contracts/common';
import { IlmuAnswerSchema, type TanyaAnswer, type TanyaAnswerRequest } from '@/lib/contracts/tanya';
import { chatWithRepair, type ChatFn, type ChatMessage, type JsonFormat } from './ilmu';
import { resolveCitations, resolveVideos, routesFor, toSourceRef, type Catalog, type CatalogSource, type CatalogVideo } from './resolver';
import { candidateVideos, findFaq, questionTopics, retrieve } from './retriever';
import { parseJson, validateIlmuAnswer, type Checked } from './validator';

export const ANSWER_TIMEOUT_MS = 20_000;   // 04 §5: one budget for the first try and the repair retry

const FORMAT: JsonFormat = { name: 'tanya_answer', schema: z.toJSONSchema(IlmuAnswerSchema) as Record<string, unknown> };
const GeneralSchema = z.object({ answer: z.string().trim().min(1).max(4000) });
const GENERAL_FORMAT: JsonFormat = { name: 'tanya_general', schema: z.toJSONSchema(GeneralSchema) as Record<string, unknown> };

function generalMessages(req: TanyaAnswerRequest): ChatMessage[] {
  const system = [
    'You are Tanya, a gentle assistant for Muslims in Malaysia. No verified source excerpt covers this question, so answer from general, mainstream Islamic knowledge (Shafi\'i practice is common in Malaysia).',
    `Reply with one JSON object {"answer": "..."}. Write the answer in ${LANGUAGE_NAME[req.answerLanguage]} as plain text: no markdown, no URLs, at most about 150 words.`,
    'Be helpful and encouraging. Where scholars differ, say so briefly. Do not issue a ruling on the user\'s own personal case and do not invent quotations, hadith numbers or sources.',
    'End with one short line suggesting they confirm with an ustaz or the state mufti office.',
  ].join('\n');
  return [{ role: 'system', content: system }, ...req.context.map((t): ChatMessage => ({ role: t.role, content: t.text })), { role: 'user', content: req.question }];
}

function validateGeneral(raw: string): Checked<string> {
  const json = parseJson(raw);
  if (!json.ok) return json;
  const parsed = GeneralSchema.safeParse(json.value);
  return parsed.success ? { ok: true, value: parsed.data.answer } : { ok: false, problem: 'expected {"answer": string}' };
}
const LANGUAGE_NAME: Record<Lang, string> = { ms: 'Bahasa Melayu', en: 'English' };

type LimitationReason = Extract<TanyaAnswer, { status: 'limitation' }>['reason'];
export type AnswerOutcome = { ok: true; value: TanyaAnswer } | { ok: false; category: 'rate_limited' };

function buildMessages(req: TanyaAnswerRequest, hits: CatalogSource[], videos: CatalogVideo[]): ChatMessage[] {
  const lang = req.answerLanguage;
  const excerpts = hits.map((s) => {
    const ref = toSourceRef(s, lang);
    return `[${s.sourceId}] ${s.publisher} (${s.authorityType}${s.jurisdiction ? `, ${s.jurisdiction}` : ''}): ${ref.excerpt}`;
  }).join('\n');
  const system = [
    'You are Tanya, an assistant that answers questions about Islam for Muslims in Malaysia.',
    'Answer ONLY from the excerpts below. Reply with one JSON object that matches the given schema.',
    `Write "answer" in ${LANGUAGE_NAME[lang]} as plain text: no markdown, no HTML, no URLs, no source titles.`,
    'Put a marker such as [1] after every substantive claim, numbered from 1 in order. For each marker add one claimSourceIds entry listing the excerpt IDs that support it.',
    'If the excerpts do not answer the question, set status "insufficient_evidence".',
    'If the user asks for a ruling on their own personal case (for example their own divorce, inheritance shares or a dispute), set status "personal_ruling".',
    'If the question is not about Islam or asks for something harmful, set status "out_of_scope".',
    'When the answer depends on the state or school of thought, say so in the answer and summarise it in "reason"; otherwise set "reason" to "".',
    'videoIds: up to 3 IDs from the allowed video list when relevant, else [].',
    `Allowed source IDs: ${hits.map((s) => s.sourceId).join(', ')}`,
    `Allowed video IDs: ${videos.map((v) => `${v.videoId} (${v.title})`).join(', ') || 'none'}`,
    `Excerpts:\n${excerpts}`,
  ].join('\n');
  return [
    { role: 'system', content: system },
    ...req.context.map((t): ChatMessage => ({ role: t.role, content: t.text })),
    { role: 'user', content: req.question },
  ];
}

function fallback(messageId: string, reason: LimitationReason, topics: ReadonlySet<string>, catalog: Catalog, lang: Lang): TanyaAnswer {
  // A personal case goes to an authority, never to a general FAQ.
  const faq = reason === 'personal_ruling' ? null : findFaq(topics, catalog);
  if (faq) {
    const byId = new Map(catalog.sources.map((s) => [s.sourceId, s]));
    const citations = faq.sourceIds.flatMap((id, i) => { const s = byId.get(id); return s ? [{ marker: i + 1, sources: [toSourceRef(s, lang)] }] : []; });
    return { status: 'faq', messageId, faq: { faqId: faq.faqId, question: faq.question[lang] || faq.question.ms, answer: faq.answer[lang] || faq.answer.ms, citations }, reportIssue: true };
  }
  return { status: 'limitation', messageId, reason, routes: routesFor(topics, catalog), reportIssue: true };
}

export async function answerTanya(req: TanyaAnswerRequest, catalog: Catalog, chat: ChatFn, timeoutMs = ANSWER_TIMEOUT_MS): Promise<AnswerOutcome> {
  const messageId = `${req.requestId}:a`;   // TAN-07: retries replace the same assistant message
  const lang = req.answerLanguage;
  const hits = retrieve(req.question, catalog);
  const topics = questionTopics(req.question, hits, catalog);
  const signal = AbortSignal.timeout(timeoutMs);   // one budget for every model call in this request

  // Nothing in the catalog answers it: a verified FAQ first, else a labelled general AI answer, else the limitation.
  async function unverified(): Promise<AnswerOutcome> {
    const faq = fallback(messageId, 'insufficient_evidence', topics, catalog, lang);
    if (faq.status === 'faq') return { ok: true, value: faq };
    const g = await chatWithRepair(chat, generalMessages(req), GENERAL_FORMAT, signal, validateGeneral);
    if (g.ok) return { ok: true, value: { status: 'general', messageId, label: 'AI-general', text: g.value, routes: routesFor(topics, catalog), reportIssue: true } };
    return g.category === 'rate_limited' ? { ok: false, category: 'rate_limited' } : { ok: true, value: faq };
  }
  if (hits.length === 0) return unverified();

  const videos = candidateVideos(topics, catalog);
  const allowed = { sources: new Set(hits.map((s) => s.sourceId)), videos: new Set(videos.map((v) => v.videoId)) };
  const result = await chatWithRepair(chat, buildMessages(req, hits, videos), FORMAT, signal, (raw) => validateIlmuAnswer(raw, allowed));

  if (!result.ok) {
    if (result.category === 'rate_limited') return { ok: false, category: 'rate_limited' };
    const reason = result.category === 'provider_invalid_output' ? 'invalid_output' : 'provider_unavailable';
    return { ok: true, value: fallback(messageId, reason, topics, catalog, lang) };
  }

  const a = result.value;
  if (a.status === 'personal_ruling') return { ok: true, value: fallback(messageId, 'personal_ruling', topics, catalog, lang) };
  // shortcut: out_of_scope has no limitation reason in the contract yet, so it shows as insufficient_evidence (request to T0).
  if (a.status === 'insufficient_evidence') return unverified();
  if (a.status !== 'answered') return { ok: true, value: fallback(messageId, 'insufficient_evidence', topics, catalog, lang) };

  const citations = resolveCitations(a.claimSourceIds, catalog, lang);
  const cited = new Set(a.claimSourceIds.flatMap((c) => c.sourceIds));
  const jurisdictions = [...new Set(hits.filter((s) => cited.has(s.sourceId) && s.jurisdiction).map((s) => s.jurisdiction as string))];
  const authority = a.reason.trim() && jurisdictions.length ? { jurisdiction: jurisdictions.join(', '), note: a.reason.trim() } : undefined;
  return {
    ok: true,
    value: { status: 'answered', messageId, label: 'AI-assisted', text: a.answer, citations, ...(authority ? { authority } : {}), videos: resolveVideos(a.videoIds, catalog), reportIssue: true },
  };
}
