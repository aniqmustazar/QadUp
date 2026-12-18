// STUB — owned by T5. Keep these signatures; replace the bodies.
// Client fetch helpers for the Tanya and assisted-entry routes. Real failures return real ErrorCategory results.
import type { Result } from '@/lib/contracts/common';
import type { ParseProposal } from '@/lib/contracts/qada';
import type { TanyaAnswer, TanyaAnswerRequest, TranscribeResult } from '@/lib/contracts/tanya';

const notImplemented = (): never => { throw new Error('not implemented: owned by T5'); };

/** POST /api/qada/parse. Used by T1's qada adapter. Never saves. */
export async function parseDescription(text: string): Promise<Result<ParseProposal>> {
  void text;
  return notImplemented();
}

/** POST /api/tanya/answer. */
export async function postTanyaAnswer(req: TanyaAnswerRequest): Promise<Result<TanyaAnswer>> {
  void req;
  return notImplemented();
}

/** POST /api/tanya/transcribe (multipart, consent=true). */
export async function postTranscribe(audio: Blob, durationSec: number): Promise<Result<TranscribeResult>> {
  void audio; void durationSec;
  return notImplemented();
}
