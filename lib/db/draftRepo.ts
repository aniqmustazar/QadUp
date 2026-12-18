// QAD-03/QAD-04: best-effort IndexedDB mirror of the tab-memory draft (03 §2). confirm deletes it in planRepo.
import { openQadUpDb } from './open';
import type { DraftRecord } from './schema';

export async function get(draftId: string): Promise<DraftRecord | undefined> {
  return (await openQadUpDb()).get('drafts', draftId);
}

export async function put(draft: DraftRecord): Promise<void> {
  await (await openQadUpDb()).put('drafts', draft);
}

export async function remove(draftId: string): Promise<void> {
  await (await openQadUpDb()).delete('drafts', draftId);
}
