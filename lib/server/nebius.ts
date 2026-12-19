// Nebius Token Factory (OpenAI-compatible) behind the provider-neutral ChatFn. Server only.
// Never log question text or model output here (06 §11).
import 'server-only';
import OpenAI from 'openai';
import { classify, type ChatFn, type ChatMessage, type JsonFormat } from './ai';

let client: OpenAI | null = null;
const nebius = () => client ??= new OpenAI({
  baseURL: process.env.NEBIUS_BASE_URL || 'https://api.tokenfactory.us-north1.nebius.com/v1/',
  apiKey: process.env.NEBIUS_API_KEY,
  maxRetries: 0,   // the caller owns the single repair retry and the time budget
});

/** NEBIUS_TEXT_MODEL serves text-only calls when set; images (and unset) use NEBIUS_MODEL. */
export function modelFor(messages: ChatMessage[]): string {
  const vision = process.env.NEBIUS_MODEL || 'nvidia/Nemotron-3.5-Super-VL';
  return messages.some((m) => Array.isArray(m.content)) ? vision : process.env.NEBIUS_TEXT_MODEL || vision;
}

// Reasoning made qada parse take 4–30 s instead of ~1 s (docs/API-PERFORMANCE.md). Other routes keep it until measured.
const extraction = (format: JsonFormat) => format.name === 'qada_parse';

export const nebiusChat: ChatFn = async (messages, format, signal) => {
  try {
    const res = await nebius().chat.completions.create({
      model: modelFor(messages),
      messages,
      temperature: extraction(format) ? 0.1 : 0.2,
      ...(format.maxTokens ? { max_tokens: format.maxTokens } : {}),
      ...(extraction(format) ? { chat_template_kwargs: { enable_thinking: false } } : {}),   // vLLM extra body field
      response_format: { type: 'json_schema', json_schema: { name: format.name, schema: format.schema } },
    } as OpenAI.ChatCompletionCreateParamsNonStreaming, { signal });
    return res.choices[0]?.message?.content ?? '';
  } catch (e) {
    throw classify(e);
  }
};
