// MediaRecorder wiring for voice questions (TAN-02). Audio lives in memory only and is dropped by the caller
// after transcription or on Cancel. Microphone permission is requested only from startRecording (the user's tap).
import type { Result } from '@/lib/contracts/common';
import { TRANSCRIBE_MAX_BYTES } from '@/lib/contracts/tanya';
import { appError } from './api';

export const MAX_SECONDS = 30;
const AUTO_STOP_BYTES = TRANSCRIBE_MAX_BYTES * 0.95;   // stop before the last chunk can cross 3 MB
// First supported wins (Proposed; G-03 confirms what ILMU accepts from Android Chrome and iPhone Safari).
const MIME_TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg'];

interface Active { rec: MediaRecorder; stream: MediaStream; startedAt: number; stoppedAt: number | null; timer: ReturnType<typeof setTimeout>; done: Promise<Blob> }
let active: Active | null = null;
const durations = new WeakMap<Blob, number>();

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || !globalThis.navigator?.mediaDevices?.getUserMedia) return undefined;
  return MIME_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
}

/** False hides or disables `Record question` (TAN-02). */
export function recordingSupported(): boolean { return pickMimeType() !== undefined; }

/** Seconds recorded for a Blob from stopRecording, sent as `durationSec`. */
export function durationOf(blob: Blob): number | undefined { return durations.get(blob); }

function stopTracks(stream: MediaStream) { stream.getTracks().forEach((t) => t.stop()); }

export async function startRecording(): Promise<Result<void>> {
  if (active) return { ok: true, value: undefined };
  const mimeType = pickMimeType();
  if (!mimeType) return { ok: false, error: appError('unsupported_media', 'error.recorderUnsupported') };
  let stream: MediaStream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch (e) {
    const denied = (e as DOMException)?.name === 'NotAllowedError';
    return { ok: false, error: appError('unsupported_media', denied ? 'error.micPermissionDenied' : 'error.micUnavailable') };
  }
  const rec = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64_000 });
  const chunks: Blob[] = [];
  let bytes = 0;
  const state: Active = {
    rec, stream, startedAt: Date.now(), stoppedAt: null,
    timer: setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, MAX_SECONDS * 1000),
    done: new Promise<Blob>((resolve) => {
      rec.onstop = () => { state.stoppedAt = Date.now(); stopTracks(stream); resolve(new Blob(chunks, { type: mimeType })); };
    }),
  };
  rec.ondataavailable = (e) => {
    if (!e.data.size) return;
    chunks.push(e.data);
    bytes += e.data.size;
    if (bytes >= AUTO_STOP_BYTES && rec.state === 'recording') rec.stop();
  };
  rec.start(250);
  active = state;
  return { ok: true, value: undefined };
}

/** Resolves with the clip, also after an auto-stop at 30 s or near 3 MB. */
export async function stopRecording(): Promise<Result<Blob>> {
  const a = active;
  if (!a) return { ok: false, error: appError('validation_failed', 'error.notRecording') };
  active = null;
  clearTimeout(a.timer);
  if (a.rec.state !== 'inactive') a.rec.stop();
  const blob = await a.done;
  if (blob.size === 0) return { ok: false, error: appError('validation_failed', 'error.recordingEmpty') };
  if (blob.size > TRANSCRIBE_MAX_BYTES) return { ok: false, error: appError('payload_too_large') };
  durations.set(blob, Math.min(MAX_SECONDS, Math.max(0.1, ((a.stoppedAt ?? Date.now()) - a.startedAt) / 1000)));
  return { ok: true, value: blob };
}

/** Discards the recording immediately; nothing is sent (TAN-02). */
export function cancelRecording(): void {
  const a = active;
  active = null;
  if (!a) return;
  clearTimeout(a.timer);
  a.rec.ondataavailable = null;
  if (a.rec.state !== 'inactive') a.rec.stop();
  stopTracks(a.stream);
}
