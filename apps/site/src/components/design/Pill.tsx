/**
 * Mono micro-label pill. Used for status (`OPERATIONAL`), versions (`v0.6.0`),
 * scope tags (`SDK`), and similar labels. Optional Beacon prefix.
 */
import { type ReactNode } from 'react';
import { cx } from '../../lib/classnames';
import { Beacon, type BeaconStatus } from './Beacon';

interface PillProps {
  children: ReactNode;
  status?: BeaconStatus;
  showBeacon?: boolean;
  className?: string;
  as?: 'span' | 'a';
  href?: string;
}

export function Pill({
  children,
  status,
  showBeacon = false,
  className,
  as = 'span',
  href,
}: PillProps): JSX.Element {
  const Tag = as as 'span';
  const baseClasses = cx(
    'inline-flex items-center gap-2 px-2.5 py-1 rounded-full',
    'border border-line text-fg-2',
    'font-mono text-micro uppercase tracking-wide',
    as === 'a' && 'hover:bg-bg-2 hover:text-fg transition-colors',
    className,
  );
  if (as === 'a') {
    return (
      <a href={href} className={baseClasses}>
        {showBeacon && status && <Beacon status={status} size="sm" />}
        {children}
      </a>
    );
  }
  return (
    <Tag className={baseClasses}>
      {showBeacon && status && <Beacon status={status} size="sm" />}
      {children}
    </Tag>
  );
}
