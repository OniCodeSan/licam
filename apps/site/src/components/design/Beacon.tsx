/**
 * Pulsing status dot. The "is this thing alive" signal that's repeated
 * across every operational widget on the page.
 */
import { cx } from '../../lib/classnames';

export type BeaconStatus = 'ok' | 'warn' | 'err' | 'idle';

const COLORS: Record<BeaconStatus, { dot: string; pulse: string }> = {
  ok: { dot: 'bg-ok', pulse: 'var(--ok-dim)' },
  warn: { dot: 'bg-warn', pulse: 'var(--warn-dim)' },
  err: { dot: 'bg-err', pulse: 'var(--err-dim)' },
  idle: { dot: 'bg-fg-3', pulse: 'transparent' },
};

interface BeaconProps {
  status?: BeaconStatus;
  size?: 'sm' | 'md';
  pulse?: boolean;
  /** Random delay so a strip of beacons doesn't pulse in lockstep. */
  delayMs?: number;
  className?: string;
  label?: string;
}

export function Beacon({
  status = 'ok',
  size = 'md',
  pulse = true,
  delayMs = 0,
  className,
  label,
}: BeaconProps): JSX.Element {
  const c = COLORS[status];
  const dim = size === 'sm' ? 'w-1.5 h-1.5' : 'w-2 h-2';
  return (
    <span
      role="status"
      aria-label={label ?? `${status} status`}
      className={cx(
        'inline-block rounded-full',
        dim,
        c.dot,
        pulse && 'animate-beacon-pulse',
        className,
      )}
      style={{
        ['--pulse' as string]: c.pulse,
        animationDelay: `${delayMs}ms`,
      }}
    />
  );
}
