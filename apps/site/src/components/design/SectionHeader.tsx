/**
 * Standard section header. Tiny label + h2 + optional one-line subhead.
 * Repeated across every homepage section so layouts feel consistent.
 */
import type { ReactNode } from 'react';

interface SectionHeaderProps {
  label: string;
  title: ReactNode;
  subtitle?: ReactNode;
  align?: 'left' | 'center';
}

export function SectionHeader({
  label,
  title,
  subtitle,
  align = 'left',
}: SectionHeaderProps): JSX.Element {
  return (
    <div className={align === 'center' ? 'text-center mx-auto max-w-prose' : 'max-w-prose'}>
      <div className="font-mono text-micro uppercase tracking-wide text-ok">{label}</div>
      <h2 className="mt-3 text-h1 text-fg font-medium">{title}</h2>
      {subtitle && <p className="mt-3 text-fg-2">{subtitle}</p>}
    </div>
  );
}
