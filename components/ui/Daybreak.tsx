'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { AppError, Lang, Result } from '@/lib/contracts/common';
import en from '@/lib/i18n/en.json';
import ms from '@/lib/i18n/ms.json';

export type Screen = 'today' | 'qada' | 'qada-guide' | 'qada-history' | 'reminders' | 'tanya' | 'sunnah' | 'settings';
type CopyKey = keyof typeof en;
export const DaybreakContext = createContext<{
  lang: Lang;
  screen: Screen;
  navigate: (screen: Screen) => void;
  changed: number;
  refresh: () => void;
}>({ lang: 'en', screen: 'today', navigate: () => {}, changed: 0, refresh: () => {} });

export function useDaybreak() {
  const context = useContext(DaybreakContext);
  return { ...context, t: (key: CopyKey) => (context.lang === 'ms' ? ms : en)[key] };
}

export function usePortResult<T>(load: () => Promise<Result<T>>) {
  const { changed } = useDaybreak();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result<T>>();
  useEffect(() => {
    let active = true;
    load().then((next) => { if (active) setResult(next); });
    return () => { active = false; };
  }, [load, changed, attempt]);
  return { result, retry: () => setAttempt((value) => value + 1) };
}

export function PortError({ error, retry }: { error: AppError; retry?: () => void }) {
  const { t } = useDaybreak();
  const key = Object.hasOwn(en, error.messageKey) ? error.messageKey as CopyKey : 'error.generic';
  return <div className="db-notice" role="alert"><p>{t(key)}</p>{error.retryable && retry && <button onClick={retry}>{t('retry')}</button>}</div>;
}

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`db-panel ${className}`}>{children}</section>;
}

export function Sheet({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const { t } = useDaybreak();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);
  return <dialog ref={dialog} aria-label={title} onCancel={(event) => { event.preventDefault(); close(); }}>
    <div className="db-row"><h2>{title}</h2><button className="db-round" aria-label={t('close')} onClick={close}>×</button></div>
    {children}
  </dialog>;
}

export const prayerNames = { subuh: 'Subuh', zohor: 'Zohor', asar: 'Asar', maghrib: 'Maghrib', isyak: 'Isyak' };
export const rakaat = { subuh: 2, zohor: 4, asar: 4, maghrib: 3, isyak: 4 };
