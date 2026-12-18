// STUB — owned by T3. Keep this signature; replace the body.
// Order (ADR-16): cancel push → wipe IndexedDB → keep pendingCancellation if the cancel failed.
import type { ClearLocalDataResult } from '@/lib/ports';

export async function clearLocalData(): Promise<ClearLocalDataResult> {
  throw new Error('not implemented: owned by T3');
}
