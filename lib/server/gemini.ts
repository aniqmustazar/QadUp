// Gemini REST API (generateContent) behind the provider-neutral ChatFn. Server only.
// Never log question text, transcripts or model output here (06 §11).
import 'server-only';
import { IlmuError, type ChatFn } from './ilmu';

const url = () => `https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_MODEL || 'gemini-2.5-flash'}:generateContent`;

async function generate(body: unknown, signal: AbortSignal): Promise<string> {
  let res: Response;
  try {
    res = await fetch(url(), {
      method: 'POST', signal, body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' },
    });
  } catch (e) {
    const name = (e as Error)?.name;
    throw new IlmuError(name === 'AbortError' || name === 'TimeoutError' ? 'provider_timeout' : 'provider_unavailable');
  }
  if (res.status === 429) throw new IlmuError('rate_limited');
  if (!res.ok) throw new IlmuError('provider_unavailable');   // 4xx config errors are an outage to the user too
  const json = await res.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  // A safety block has no text: '' fails validation, so the caller's repair/invalid-output path handles it.
  return json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
}

export const geminiChat: ChatFn = (messages, format, signal) => {
  const schema = { ...format.schema };
  delete schema.$schema;   // responseJsonSchema rejects the meta-schema key
  return generate({
    systemInstruction: { parts: messages.filter((m) => m.role === 'system').map((m) => ({ text: m.content })) },
    contents: messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
    generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseJsonSchema: schema },
  }, signal);
};

/** Audio goes inline in the request only; nothing is written to disk or logged. */
export async function geminiTranscribe(file: File, signal: AbortSignal): Promise<string> {
  const data = Buffer.from(await file.arrayBuffer()).toString('base64');
  return generate({
    contents: [{ role: 'user', parts: [
      { text: 'Transcribe this speech verbatim (Bahasa Melayu, English or both). Reply with the transcript only; reply with nothing if no speech is clear.' },
      { inlineData: { mimeType: file.type.split(';')[0], data } },
    ] }],
    generationConfig: { temperature: 0 },
  }, signal);
}
