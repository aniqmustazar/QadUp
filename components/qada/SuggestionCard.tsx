'use client';

import type { PrayerType, QadaPlanSummary } from '@/lib/contracts/qada';
import { localDate } from '@/lib/clock';
import { currentPrayer } from '@/lib/qada/progress';
import { suggest } from '@/lib/qada/suggest';
import { useQada } from '@/lib/ports/context';
import { Panel, prayerNames, useDaybreak, usePortResult } from '@/components/ui/Daybreak';

export function SuggestionCard({ plan, current }: { plan: QadaPlanSummary; current?: PrayerType }) {
  const { t } = useDaybreak();
  const history = usePortResult(useQada().listHistory).result;
  if (!history?.ok) return null;
  const now = new Date();
  const items = suggest(plan, history.value, current ?? currentPrayer(null, now), localDate(now));
  if (!items.length) return null;
  return <Panel><span className="db-tag">{t('sugTitle')}</span>
    <ul className="db-stack db-suggest">{items.map((item) => <li key={item.key}>{t(item.key)
      .replace('{prayer}', 'prayer' in item ? prayerNames[item.prayer] : '')
      .replace('{after}', 'after' in item ? prayerNames[item.after] : '')
      .replace('{n}', 'n' in item ? String(item.n) : 'months' in item ? String(item.months) : '')}</li>)}</ul>
    <p><small>{t('sugNote')}</small></p>
  </Panel>;
}
