// AI_PROVIDER=nebius|ilmu (default nebius). Fixture mode always reads the ILMU fixtures, whichever provider is set.
// Transcription always uses ILMU: the Nebius model (Nemotron VL) takes text and images, not audio.
import 'server-only';
import { ilmuChat, ilmuMode, ilmuTranscribe, type ChatFn } from './ilmu';
import { nebiusChat } from './nebius';

const nebiusOn = () => process.env.AI_PROVIDER !== 'ilmu' && ilmuMode() === 'live';

export const aiChat: ChatFn = (messages, format, signal) => (nebiusOn() ? nebiusChat : ilmuChat)(messages, format, signal);
export const aiTranscribe = ilmuTranscribe;
