// AI_PROVIDER=nebius|ilmu (default nebius). Fixture mode always reads the ILMU fixtures, whichever provider is set.
// Transcription always uses ILMU: the Nebius model (Nemotron VL) takes text and images, not audio.
import 'server-only';
import { ilmuChat, ilmuTranscribe, type ChatFn } from './ilmu';
import { nebiusChat } from './nebius';

// Nebius needs no ILMU settings; only fixture mode (tests/dev) or AI_PROVIDER=ilmu routes chat to ilmuChat.
const nebiusOn = () => process.env.AI_PROVIDER !== 'ilmu' && process.env.ILMU_MODE !== 'fixture';

export const aiChat: ChatFn = (messages, format, signal) => (nebiusOn() ? nebiusChat : ilmuChat)(messages, format, signal);
export const aiTranscribe = ilmuTranscribe;
