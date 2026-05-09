/**
 * Hairline card. No shadow, no glassmorphism — matte over matte.
 */
import { type HTMLAttributes, type ReactNode } from 'react';
import { cx } from '../../lib/classnames';

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  variant?: 'flat' | 'elevated';
}

export function Card({ children, className, variant = 'flat', ...rest }: CardProps): JSX.Element {
  const base = variant === 'elevated' ? 'surface-2' : 'surface';
  return (
    <div className={cx(base, 'p-5', className)} {...rest}>
      {children}
    </div>
  );
}
