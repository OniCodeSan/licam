/**
 * Primary / secondary / ghost button. No accents — Licam buttons read like
 * runtime CTAs: terse, monochrome, optional small icon.
 */
import { type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cx } from '../../lib/classnames';

type Variant = 'primary' | 'secondary' | 'ghost';
type Size = 'sm' | 'md';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  iconLeft?: ReactNode;
  iconRight?: ReactNode;
  href?: string;
  asLink?: boolean;
}

const SIZES: Record<Size, string> = {
  sm: 'h-8 px-3 text-small',
  md: 'h-10 px-4 text-small',
};

const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-ok text-bg-0 hover:bg-accent active:translate-y-[0.5px] font-medium border border-transparent',
  secondary: 'bg-bg-2 text-fg hover:bg-bg-3 border border-line',
  ghost: 'bg-transparent text-fg-2 hover:text-fg hover:bg-bg-2 border border-transparent',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  iconLeft,
  iconRight,
  className,
  children,
  href,
  asLink,
  ...rest
}: ButtonProps): JSX.Element {
  const classes = cx(
    'inline-flex items-center gap-2 rounded-lg whitespace-nowrap',
    'transition-colors duration-150',
    'tracking-tight-1',
    SIZES[size],
    VARIANTS[variant],
    'disabled:opacity-50 disabled:cursor-not-allowed',
    className,
  );
  if (asLink && href) {
    return (
      <a href={href} className={classes}>
        {iconLeft}
        {children}
        {iconRight}
      </a>
    );
  }
  return (
    <button className={classes} {...rest}>
      {iconLeft}
      {children}
      {iconRight}
    </button>
  );
}
