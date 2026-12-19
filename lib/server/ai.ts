// AI_PROVIDER=gemini|ilmu (default gemini). Fixture mode always reads the ILMU fixtures, whichever provider is set.
import 'server-only';
import { geminiChat, geminiTranscribe } from './gemini';
import { ilmuChat, ilmuMode, ilmuTranscribe, type ChatFn } from './ilmu';

const geminiOn = () => process.env.AI_PROVIDER !== 'ilmu' && ilmuMode() === 'live';

export const aiChat: ChatFn = (messages, format, signal) => (geminiOn() ? geminiChat : ilmuChat)(messages, format, signal);
export const aiTranscribe = (file: File, signal: AbortSignal) => (geminiOn() ? geminiTranscribe : ilmuTranscribe)(file, signal);
