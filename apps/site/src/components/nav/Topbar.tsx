/**
 * Sticky topbar. Minimal: brand + nav + Cmd+K hint + GitHub.
 *
 * The blur backdrop is the only "fancy" effect we permit — it earns its
 * keep by making content underneath legible without occluding it.
 */
import { Github, Search } from 'lucide-react';
import { Pill } from '../design/Pill';
import { Button } from '../design/Button';
import { navigate, useRoute } from '../../lib/router';
import { cx } from '../../lib/classnames';

const NAV: { route: string; label: string }[] = [
  { route: '/docs', label: 'Docs' },
  { route: '/architecture', label: 'Architecture' },
  { route: '/examples', label: 'Examples' },
  { route: '/deployment', label: 'Deployment' },
  { route: '/changelog', label: 'Changelog' },
];

export function Topbar({ onOpenPalette }: { onOpenPalette: () => void }): JSX.Element {
  const route = useRoute();
  return (
    <header
      className={cx('sticky top-0 z-40', 'border-b border-line', 'bg-bg-0/70 backdrop-blur-md')}
    >
      <div className="max-w-page mx-auto h-14 flex items-center gap-6 px-5 md:px-7">
        <a
          href="#/"
          onClick={(e) => {
            e.preventDefault();
            navigate('/');
          }}
          className="flex items-center gap-2 group"
          aria-label="Licam home"
        >
          <BrandMark />
          <span className="font-medium tracking-tight-2 text-fg">licam</span>
        </a>

        <nav className="hidden md:flex items-center gap-5 text-small">
          {NAV.map((n) => {
            const isActive = route === n.route || route.startsWith(`${n.route}/`);
            return (
              <a
                key={n.route}
                href={`#${n.route}`}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(n.route);
                }}
                className={cx(
                  'transition-colors',
                  isActive ? 'text-fg' : 'text-fg-3 hover:text-fg',
                )}
              >
                {n.label}
              </a>
            );
          })}
        </nav>

        <div className="flex items-center gap-3 ml-auto">
          <button
            onClick={onOpenPalette}
            aria-label="Open command palette"
            className={cx(
              'hidden md:flex items-center gap-2 h-8 px-2.5 rounded-md',
              'border border-line text-fg-3 text-small hover:text-fg hover:bg-bg-2 transition-colors',
            )}
          >
            <Search size={13} />
            <span>Search</span>
            <Pill className="!py-0 !px-1.5 text-fg-3">⌘K</Pill>
          </button>
          <Button
            variant="ghost"
            size="sm"
            asLink
            href="https://github.com/OniCodeSan/licam"
            iconLeft={<Github size={14} />}
          >
            GitHub
          </Button>
          <Button variant="primary" size="sm" asLink href="#/docs">
            Start
          </Button>
        </div>
      </div>
    </header>
  );
}

function BrandMark(): JSX.Element {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 22 22"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="text-ok"
      aria-hidden="true"
    >
      <rect x="2" y="2" width="18" height="18" rx="4" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M6 11h4l2-3 2 6 2-3h2"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
