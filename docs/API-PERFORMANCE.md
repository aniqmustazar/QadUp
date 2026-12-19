# Qada "Describe what you remember": API performance

Path: client (`components/qada/QadaScreen.tsx`) → `POST /api/qada/parse` → `lib/server/qadaParse.ts` → `lib/server/ai.ts` (`chatWithRepair`) → `lib/server/nebius.ts` → Nebius Token Factory.

## How it was measured

- The route logs one `console.info('qada.parse', …)` line per request: request id, outcome (`ok`, `fast_path`, `provider_timeout`, `rate_limited`, `provider_unavailable`, `provider_invalid_output`, `internal`), total ms, provider ms, provider calls (repairs included), prompt chars and output chars. The description and model output are never logged.
- Local runs: `next dev` on a laptop in Malaysia, against the live Nebius endpoint (`us-north1`), with the same 5 phrases before and after (plain counts, "3 kali seminggu selama 2 tahun", "tak solat 2 tahun", "kadang-kadang tinggal Asar", a 346-character story). One run each, so the numbers are indicative, not statistics.
- Model comparison: direct calls with the same prompt and schema, reading `usage` from the API.

## Bottleneck found

The provider was ~100% of the request time. The cause was **reasoning ("thinking") mode** of `Nemotron-3.5-Super-VL`. On a 37-character phrase it produced 1,805 output tokens, 1,560 of them reasoning, and 2 of 5 baseline requests hit the 20 s timeout with a single call. No repair call happened in the baseline, so repairs were not the problem.

| Model (same prompt) | Thinking | Latency | Output tokens | Valid JSON |
|---|---|---|---|---|
| Nemotron-3.5-Super-VL | on (default) | 3.9 s, 2 of 3 > 30 s | 1,805 (1,560 reasoning) | yes when it finished |
| Nemotron-3.5-Super-VL | `enable_thinking: false` | 0.8–1.4 s | 238–282 | 3 of 3 |
| DeepSeek-V4.1-Flash | off | 0.9–1.2 s | 154–208 | 3 of 3 |
| DeepSeek-V4.1-Flash | on, 600-token cap | 2.2–2.7 s | 600, all reasoning | 0 of 3 (cut off) |
| GLM-5.3-Flash | off requested | 3.3–16 s | 600, all reasoning | 0 of 3 (ignores the switch) |

With thinking off, the VL model is as fast as the smaller text model, so switching model is **not** needed.

## Changes

| Area | Change |
|---|---|
| Reasoning | `chat_template_kwargs: { enable_thinking: false }` for `qada_parse` only (`lib/server/nebius.ts`). Tanya and My Journey are unchanged until measured. |
| Output size | `max_tokens: 1000` and temperature 0.1 for `qada_parse` (measured replies are 150–300 tokens). |
| Time budget | 20 s → 12 s (`PARSE_TIMEOUT_MS`, a parameter of `parseQadaDescription`). One signal bounds the call and its repair; a timeout is never retried. |
| Local fast path | Plain counts only (`Subuh 30, Zohor 20`, `30 subuh dan 20 isyak`, `Fajr 5 times and Isha 2`) are read in TS with no AI call (`localCounts`). Anything else, including periods, "selalu", "kadang-kadang" or a repeated prayer, goes to the AI, which asks a follow-up question. |
| Model choice | `NEBIUS_TEXT_MODEL` (optional) serves text-only calls; unset falls back to `NEBIUS_MODEL`; images always use `NEBIUS_MODEL`. Leave it unset unless a model that honours `enable_thinking: false` is measured faster. |
| Client | Cancel button (AbortController), "Still working… or fill in the counts yourself" after 6 s with a **Fill in manually** button, the same button after any error, and the text kept. The request is cancelled when the user leaves the screen. |
| Duplicates / stale | The submit button is replaced by the progress state while running, and the text box is read-only, so there is no second request and no stale reply to ignore. |

## Before / after

**Measured local latency** (client wall time; route `totalMs` in brackets):

| Phrase | Before | After |
|---|---|---|
| "Subuh 30, Zohor 20, Asar 10" | 3,576 ms (3,592) | 285 ms (0: fast path, no AI call) |
| "…Subuh 3 kali seminggu selama 2 tahun" | 20,251 ms, **timeout** | 3,031 ms (2,755, 2 calls: one repair) |
| "Saya tak solat 2 tahun masa universiti" | 4,144 ms (3,904) | 1,020 ms (762) |
| "Kadang-kadang tinggal Asar masa kerja" | 20,263 ms, **timeout** | 1,042 ms (800) |
| 346-character story | 14,174 ms (13,938) | 2,009 ms (1,785) |

**Deterministic reductions:** plain-count input makes 0 provider calls instead of 1; output tokens per parse drop from ~1,800 to ~150–300; the worst case is bounded by 12 s instead of 20 s, and a timeout now leads to manual entry, not a dead end.

**Expected but not verified in production:** similar gains on Vercel, because the provider dominated the time; production latency adds the network path from Malaysia to the US region.

## Left unchanged, and why

- **Prompt and schema:** ~830 characters (~200 tokens); trimming would save little and every field is used.
- **Repair cap:** already at most one repair (`chatWithRepair`); kept, and covered by a test.
- **Connection reuse:** the OpenAI client is a module-level singleton, reused across requests on a warm function. No custom pool.
- **Caching:** not added. A repeat of the exact same text in one session is rare, and server/CDN caches of AI answers would hold private data.
- **Streaming:** not needed for a ~1 s JSON reply.
- **Region:** the function runs in `iad1` (US East) and the Nebius endpoint is `us-north1` (US). Moving the AI routes to `sin1` would shorten the user→function hop but lengthen the function→Nebius hop by about the same. **No change proposed** unless Vercel logs show otherwise.

## Tests

`tests/unit/tanya/parse.test.ts`: fast path (4 BM/EN inputs read locally; 5 ambiguous or period inputs go to the AI), at most one repair, timeout gives `provider_timeout` with one call. `tests/unit/server/nebius.test.ts`: thinking off and `max_tokens` for qada parse, `NEBIUS_TEXT_MODEL` for text and `NEBIUS_MODEL` for images, fallback when unset. All of them mock `fetch` or the chat function: no paid calls.

## Production check list

1. In Vercel, leave `NEBIUS_TEXT_MODEL` unset (or add it only after measuring). Nothing else to add.
2. On https://qad-up.vercel.app → Qada → Create a qada plan → Describe what you remember, submit 3 descriptions: "Subuh 30, Zohor 20", "Saya tak solat 2 tahun masa universiti", "Kadang-kadang tinggal Asar masa kerja".
3. In Vercel → Logs, filter `qada.parse`: expect `fast_path` with 0 calls for the first, `ok` with 1 call and `providerMs` around 1,000 for the others. Repeated `calls: 2` means repairs are frequent: check the schema. Any `provider_timeout` means the model is reasoning again: check that the endpoint still honours `enable_thinking`.
