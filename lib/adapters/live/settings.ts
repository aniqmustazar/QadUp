// Live SettingsPort (T1). Reset ordering lives in T3's lib/reset.ts (ADR-16).
import type { Lang } from '@/lib/contracts/common';
import type { SettingsPort } from '@/lib/ports';
import * as prefsRepo from '@/lib/db/prefsRepo';
import { clearLocalData } from '@/lib/reset';

export const settingsPort: SettingsPort = {
  async setLanguage(lang) {
    try {
      await prefsRepo.update({ language: lang, languageSource: 'user' }); // a user choice is never overridden by detection
      // TODO(T3): sync `locale` to push settings when registered (NAV-02, C-10); no client sync helper exists yet.
      return { ok: true, value: undefined };
    } catch {
      // The UI still switches for this session; this tells it the choice may not persist (NAV-02).
      return { ok: false, error: { category: 'local_write_failed', retryable: true, messageKey: 'error.localWriteFailed' } };
    }
  },
  clearLocalData,
};

/**
 * Current language, detecting and storing it on first load (NAV-02).
 * TODO(contract): SettingsPort has no getter yet; T0 is asked to add `getLanguage()` and wire this.
 */
export async function getLanguage(): Promise<Lang> {
  try {
    return (await prefsRepo.get())?.language ?? (await prefsRepo.update({})).language;
  } catch {
    return prefsRepo.defaults().language; // storage blocked: detection still works for this session
  }
}
