// Tanya journey "Apply plan": two writes (plan, then schedule). A double tap shares one run; after a saved plan,
// a retry repeats only the schedule write.
import type { AppError } from '@/lib/contracts/common';
import type { QadaDraft } from '@/lib/contracts/qada';
import type { ScheduleSlot } from '@/lib/contracts/schedule';
import type { QadaPort } from '@/lib/ports';

export type ApplyResult = { stage: 'done' } | { stage: 'plan' | 'schedule'; error: AppError };

export function createApplier(qada: Pick<QadaPort, 'loadToday' | 'confirmQadaPlan' | 'updateSchedule'>) {
  let inflight: Promise<ApplyResult> | null = null;
  let revision: number | null = null;   // set once the plan is saved
  async function run(draft: QadaDraft, slots: ScheduleSlot[]): Promise<ApplyResult> {
    if (revision === null) {
      const plan = await qada.confirmQadaPlan(draft);
      if (!plan.ok) return { stage: 'plan', error: plan.error };
      revision = plan.value.revision;
    }
    const schedule = await qada.updateSchedule(slots, revision);
    if (schedule.ok) return { stage: 'done' };
    if (schedule.error.category === 'stale_revision') {   // another tab edited: take its revision; the user reviews, then retries
      const today = await qada.loadToday();
      if (today.ok && today.value.kind !== 'setup') revision = today.value.plan.revision;
    }
    return { stage: 'schedule', error: schedule.error };
  }
  return (draft: QadaDraft, slots: ScheduleSlot[]) => inflight ??= run(draft, slots).finally(() => { inflight = null; });
}
