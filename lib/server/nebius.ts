// Nebius Token Factory (OpenAI-compatible) behind the provider-neutral ChatFn. Server only.
// Never log question text or model output here (06 §11).
import 'server-only';
import OpenAI from 'openai';
import { classify, type ChatFn } from './ilmu';

let client: OpenAI | null = null;
const nebius = () => client ??= new OpenAI({
  baseURL: process.env.NEBIUS_BASE_URL || 'https://api.tokenfactory.us-north1.nebius.com/v1/',
  apiKey: process.env.NEBIUS_API_KEY,
  maxRetries: 0,   // the caller owns the single repair retry and the 20 s budget
});

export const nebiusChat: ChatFn = async (messages, format, signal) => {
  try {
    const res = await nebius().chat.completions.create({
      model: process.env.NEBIUS_MODEL || 'nvidia/Nemotron-3.5-Super-VL',
      messages,
      temperature: 0.2,
      response_format: { type: 'json_schema', json_schema: { name: format.name, schema: format.schema } },
    }, { signal });
    return res.choices[0]?.message?.content ?? '';
  } catch (e) {
    throw classify(e);
  }
};
