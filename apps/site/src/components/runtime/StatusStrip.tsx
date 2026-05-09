/**
 * Horizontal subsystem strip — the band that sits below the hero. Each
 * item is a beacon + label + latency.
 */
import { Beacon } from '../design/Beacon';
import type { SimulatorState } from '../../lib/simulator';
import { cx } from '../../lib/classnames';

const ORDER: { key: keyof SimulatorState['beacons']; label: string }[] = [
  { key: 'postgres', label: 'postgres' },
  { key: 'redis', label: 'redis' },
  { key: 'workers', label: 'workers consuming' },
  { key: 'events', label: 'event stream' },
  { key: 'webhooks', label: 'webhooks' },
  { key: 'recordings', label: 'recordings' },
];

export function StatusStrip({
  beacons,
  className,
}: {
  beacons: SimulatorState['beacons'];
  className?: string;
}): JSX.Element {
  return (
    <div
      className={cx('border-y border-line bg-bg-1/40', 'overflow-x-auto scrollbar-none', className)}
    >
      <div className="max-w-page mx-auto flex items-center gap-7 md:gap-10 px-5 md:px-7 py-3 whitespace-nowrap">
        {ORDER.map((s, i) => {
          const b = beacons[s.key];
          const status = b.status === 'ok' ? 'ok' : 'warn';
          return (
            <div
              key={s.key}
              className="flex items-center gap-2 font-mono text-micro uppercase tracking-wide"
            >
              <Beacon status={status} size="sm" delayMs={i * 250} />
              <span className="text-fg-2">{s.label}</span>
              <span className="text-fg-3 tabular-nums">
                {status === 'ok' ? `${b.latencyMs}ms` : 'degraded'}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
