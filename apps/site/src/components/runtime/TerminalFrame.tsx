/**
 * Mac-window terminal frame. The shell of the install-cast component.
 * Three traffic lights, a compact title strip, then a child slot that
 * the caller fills with content (typed-out installer lines, code, etc.).
 */
import { type ReactNode } from 'react';
import { cx } from '../../lib/classnames';

interface TerminalFrameProps {
  title?: string;
  children: ReactNode;
  className?: string;
}

export function TerminalFrame({
  title = '~/aurora — bash',
  children,
  className,
}: TerminalFrameProps): JSX.Element {
  return (
    <div className={cx('surface-2 overflow-hidden font-mono text-mono', className)}>
      <div className="flex items-center gap-2 border-b border-line px-3.5 py-2">
        <span className="w-2.5 h-2.5 rounded-full bg-err/70" />
        <span className="w-2.5 h-2.5 rounded-full bg-warn/70" />
        <span className="w-2.5 h-2.5 rounded-full bg-ok/70" />
        <span className="ml-3 text-micro uppercase tracking-wide text-fg-3 truncate">{title}</span>
      </div>
      <div className="p-5 leading-relaxed">{children}</div>
    </div>
  );
}
