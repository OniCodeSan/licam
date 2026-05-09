/**
 * Scrolling event log. The visual heartbeat of the dashboard mock.
 *
 * Lines fade in at the bottom, older lines scroll off the top. We don't
 * use animation libraries — the auto-scroll is just a CSS transform on
 * the list, and React handles the list state.
 */
import { useEffect, useRef } from 'react';
import type { SimEvent } from '../../lib/simulator';
import { cx } from '../../lib/classnames';

const KIND_COLOR: Partial<Record<SimEvent['kind'], string>> = {
  'viewer.joined': 'text-info',
  'viewer.left': 'text-fg-3',
  'chat.received': 'text-fg-2',
  'reaction.batch': 'text-warn',
  'recording.started': 'text-accent',
  'recording.completed': 'text-accent',
  'webhook.delivered': 'text-ok',
  'webhook.retrying': 'text-warn',
  'mod.hide': 'text-err',
  'mod.kick': 'text-err',
};

interface EventLogStreamProps {
  events: SimEvent[];
  /** Visible row count. Shorter lists feel calmer; longer lists feel busy. */
  visible?: number;
  className?: string;
}

export function EventLogStream({
  events,
  visible = 8,
  className,
}: EventLogStreamProps): JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null);
  const lastIdRef = useRef<number>(events[events.length - 1]?.id ?? 0);

  // When a new event arrives, briefly highlight it.
  useEffect(() => {
    const last = events[events.length - 1];
    if (last && last.id !== lastIdRef.current) {
      lastIdRef.current = last.id;
    }
  }, [events]);

  const slice = events.slice(-visible);

  return (
    <div
      ref={containerRef}
      className={cx('font-mono text-mono leading-relaxed', className)}
      role="log"
      aria-live="polite"
      aria-atomic="false"
    >
      {slice.map((e, idx) => {
        const isNewest = idx === slice.length - 1;
        return (
          <div
            key={e.id}
            className={cx(
              'flex items-baseline gap-3 px-4 py-1 whitespace-nowrap',
              'transition-opacity duration-200',
              idx < 2 && 'opacity-40',
              idx === 2 && 'opacity-70',
              isNewest && 'animate-[fade-in_300ms_ease-out]',
            )}
          >
            <span className="text-fg-3 tabular-nums">{e.ts}</span>
            <span className={cx('w-44 truncate', KIND_COLOR[e.kind] ?? 'text-fg-2')}>{e.kind}</span>
            <span className="text-fg-3 truncate flex-1">
              {[e.identity, e.room, e.meta].filter(Boolean).join('  ')}
            </span>
          </div>
        );
      })}
      <style>{`@keyframes fade-in { from { opacity: 0; transform: translateY(2px); } to { opacity: 1; transform: none; } }`}</style>
    </div>
  );
}
