// Live SettingsPort (T1). Reset ordering lives in T3's lib/reset.ts (ADR-16).
import type { SettingsPort } from '@/lib/ports';
import * as prefsRepo from '@/lib/db/prefsRepo';
import { syncPushSettings } from '@/lib/push/register';
import { clearLocalData } from '@/lib/reset';

export const settingsPort: SettingsPort = {
  /** Current language, detecting and storing it on first load (NAV-02). */
  async getLanguage() {
    try {
      return (await prefsRepo.get())?.language ?? (await prefsRepo.update({})).language;
    } catch {
      return prefsRepo.defaults().language; // storage blocked: detection still works for this session
    }
  },

  async setLanguage(lang) {
    try {
      await prefsRepo.update({ language: lang, languageSource: 'user' }); // a user choice is never overridden by detection
    } catch {
      // The UI still switches for this session; this tells it the choice may not persist (NAV-02).
      return { ok: false, error: { category: 'local_write_failed', retryable: true, messageKey: 'error.localWriteFailed' } };
    }
    await syncPushSettings().catch(() => {}); // push copy locale (NAV-02, C-10); the language itself is already saved
    return { ok: true, value: undefined };
  },

  clearLocalData,
};
