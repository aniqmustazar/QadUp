'use client';

import { useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import type { SunnahCard } from '@/lib/contracts/sunnah';
import { useDaybreak } from '@/components/ui/Daybreak';

const swipeThreshold = 74;

export function SwipeDeck({ card, disabled, source, choose }: {
  card: SunnahCard;
  disabled: boolean;
  source?: { title: string; url: string };
  choose: (add: boolean, animation: Promise<unknown> | undefined) => Promise<void>;
}) {
  const { t, lang } = useDaybreak();
  const surface = useRef<HTMLElement>(null);
  const pointer = useRef<{ id: number; x: number; y: number }>(null);
  const committing = useRef(false);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [leaving, setLeaving] = useState<'add' | 'skip'>();
  const direction = leaving ?? (offset > 16 ? 'add' : offset < -16 ? 'skip' : undefined);

  async function commit(add: boolean, from = 0) {
    if (disabled || committing.current) return;
    committing.current = true;
    setLeaving(add ? 'add' : 'skip');
    const element = surface.current;
    let motion: Animation | undefined;
    try {
      if (element && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const sign = add ? 1 : -1;
        const distance = (window.innerWidth + element.offsetWidth) / 2 + 80;
        motion = element.animate([
          { transform: `translateX(${from}px) rotate(${from / 14}deg)` },
          { transform: `translateX(${sign * distance}px) rotate(${sign * 24}deg)`, opacity: 0 },
        ], { duration: 240, easing: 'cubic-bezier(.37,.02,.6,1)', fill: 'forwards' });
      }
      await choose(add, motion?.finished.catch(() => undefined));
    } finally {
      motion?.cancel();
      setLeaving(undefined);
      setOffset(0);
      committing.current = false;
    }
  }

  function start(event: PointerEvent<HTMLElement>) {
    if (disabled || committing.current || !event.isPrimary || event.button !== 0 ||
      (event.target instanceof Element && event.target.closest('a, summary, button'))) return;
    pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  }

  function move(event: PointerEvent<HTMLElement>) {
    const start = pointer.current;
    if (start?.id !== event.pointerId) return;
    const x = event.clientX - start.x;
    const y = event.clientY - start.y;
    setOffset(Math.abs(x) > Math.abs(y) ? x : 0);
  }

  function finish(event: PointerEvent<HTMLElement>) {
    const start = pointer.current;
    if (start?.id !== event.pointerId) return;
    pointer.current = null;
    setDragging(false);
    const x = event.clientX - start.x;
    const y = event.clientY - start.y;
    if (event.type === 'pointerup' && Math.abs(x) >= swipeThreshold && Math.abs(x) > Math.abs(y)) {
      void commit(x > 0, x);
    } else setOffset(0);
  }

  return <>
    <div className="db-swipe-stack">
      <article ref={surface} className="db-panel db-swipe-card" tabIndex={0}
        aria-label={card.action[lang]} aria-describedby="sunnah-swipe-help"
        data-direction={direction} data-dragging={dragging}
        style={{ '--swipe-offset': `${offset}px`, '--swipe-angle': `${offset / 14}deg` } as CSSProperties}
        onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget || event.repeat || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft')) return;
          event.preventDefault();
          void commit(event.key === 'ArrowRight');
        }}>
        {direction && <span aria-hidden="true" className="db-swipe-stamp">{t(direction)}</span>}
        <div key={card.cardId} className="db-swipe-content">
          <div className="db-orb" aria-hidden="true" />
          {card.pendingReview && <span className="db-tag">{t('sunnah.pendingReview')}</span>}
          <h2>{card.action[lang]}</h2>
          <p>{card.minutes === 'variable' ? t('flexible') : `${card.minutes} min`}{card.timing ? ` · ${card.timing}` : ''}</p>
          {card.prerequisites && <p>{card.prerequisites}</p>}
          {source && <details><summary>{t('sources')}</summary><a href={source.url}>{source.title}</a></details>}
        </div>
      </article>
    </div>
    <p id="sunnah-swipe-help" className="db-swipe-help">{t('swipeHelp')}</p>
    <div className="db-swipe-actions">
      <button aria-disabled={disabled || !!leaving} onClick={() => void commit(false)}><span aria-hidden="true">← </span>{t('skip')}</button>
      <button className="db-primary" aria-disabled={disabled || !!leaving} onClick={() => void commit(true)}>{t('add')}<span aria-hidden="true"> →</span></button>
    </div>
  </>;
}
