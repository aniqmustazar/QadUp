// Suggestion card: up to 3 next steps from the plan and log, computed on the device. Pure; the UI words them.
import { PRAYERS, entryCount, type PrayerType, type QadaLogEntry, type QadaPlanSummary } from '@/lib/contracts/qada';
import { dayNumber } from '@/lib/clock';

export type Suggestion =
  | { key: 'sugNext'; prayer: PrayerType; after: PrayerType }   // most-remaining prayer, after the current one
  | { key: 'sugStreak'; n: number }
  | { key: 'sugRestart' }
  | { key: 'sugPace'; months: number }
  | { key: 'sugSetCounts' };

export function suggest(plan: QadaPlanSummary, logs: QadaLogEntry[], current: PrayerType, today: string): Suggestion[] {
  const out: Suggestion[] = [];
  const open = PRAYERS.filter((p) => (plan.remaining[p] ?? 0) > 0);
  if (open.length) {
    const most = open.reduce((a, b) => (plan.remaining[b]! > plan.remaining[a]! ? b : a));
    out.push({ key: 'sugNext', prayer: most, after: current });
  } else if (PRAYERS.every((p) => plan.remaining[p] === null)) out.push({ key: 'sugSetCounts' });

  const active = logs.filter((l) => l.state === 'active');
  const days = new Set(active.map((l) => dayNumber(l.localDate)));
  const t = dayNumber(today);
  let streak = 0;
  for (let d = days.has(t) ? t : t - 1; days.has(d); d--) streak++;   // yesterday still counts until today ends
  if (streak >= 2) out.push({ key: 'sugStreak', n: streak });
  else if (active.length && streak === 0) out.push({ key: 'sugRestart' });

  const left = open.reduce((sum, p) => sum + plan.remaining[p]!, 0);
  const recent = active.filter((l) => t - dayNumber(l.localDate) < 14).reduce((n, l) => n + entryCount(l), 0);   // pace over the last 14 days
  if (left > 0 && recent > 0) out.push({ key: 'sugPace', months: Math.max(1, Math.round(left / (recent / 14) / 30)) });
  return out.slice(0, 3);
}
