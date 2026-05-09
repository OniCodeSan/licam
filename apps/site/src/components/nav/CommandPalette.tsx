/**
 * Cmd+K command palette. Fuzzy-matches across page navigation + key
 * doc headings. Trapping the focus and keyboard nav are the only "real"
 * a11y bits — the rest is layout.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { navigate } from '../../lib/router';
import { cx } from '../../lib/classnames';

interface PaletteItem {
  label: string;
  hint?: string;
  href: string;
  group: 'navigation' | 'docs' | 'actions';
}

const ITEMS: PaletteItem[] = [
  { label: 'Home', href: '/', group: 'navigation' },
  { label: 'Docs', href: '/docs', group: 'navigation' },
  { label: 'Architecture', href: '/architecture', group: 'navigation' },
  { label: 'Examples', href: '/examples', group: 'navigation' },
  { label: 'Deployment modes', href: '/deployment', group: 'navigation' },
  { label: 'Changelog', href: '/changelog', group: 'navigation' },

  {
    label: 'One-command deploy',
    hint: 'Quickstart',
    href: '/docs/one-command-deploy',
    group: 'docs',
  },
  { label: 'Architecture overview', hint: '00-overview', href: '/docs/00-overview', group: 'docs' },
  {
    label: 'Event lifecycle',
    hint: '01-event-lifecycle',
    href: '/docs/01-event-lifecycle',
    group: 'docs',
  },
  {
    label: 'WebSocket lifecycle',
    hint: '02-websocket-lifecycle',
    href: '/docs/02-websocket-lifecycle',
    group: 'docs',
  },
  {
    label: 'Plans and entitlements',
    hint: '19-plans-and-entitlements',
    href: '/docs/19-plans-and-entitlements',
    group: 'docs',
  },
  { label: 'Self-hosting', hint: '21-self-hosting', href: '/docs/21-self-hosting', group: 'docs' },
  {
    label: 'Production hardening',
    hint: '22-production-hardening',
    href: '/docs/22-production-hardening',
    group: 'docs',
  },
  { label: 'SDK — JS', href: '/docs/sdk-js', group: 'docs' },
  { label: 'SDK — React', href: '/docs/sdk-react', group: 'docs' },

  { label: 'Open GitHub', href: 'https://github.com/OniCodeSan/licam', group: 'actions' },
];

interface PaletteProps {
  open: boolean;
  onClose: () => void;
}

export function CommandPalette({ open, onClose }: PaletteProps): JSX.Element | null {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  // Close on Escape, navigate on Enter, arrows on up/down.
  const filtered = useMemo(() => filter(ITEMS, query), [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActive((a) => Math.min(filtered.length - 1, a + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActive((a) => Math.max(0, a - 1));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const item = filtered[active];
        if (item) {
          if (item.href.startsWith('http')) {
            window.open(item.href, '_blank', 'noreferrer');
          } else {
            navigate(item.href);
          }
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, filtered, active, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4"
    >
      <div
        className="absolute inset-0 bg-bg-0/70 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative w-full max-w-xl surface-2 overflow-hidden">
        <input
          ref={inputRef}
          type="text"
          placeholder="Search docs, sections, actions…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          className="w-full bg-transparent border-0 px-5 h-12 text-fg placeholder-fg-3 outline-none border-b border-line"
          aria-autocomplete="list"
          aria-controls="palette-listbox"
        />
        <ul id="palette-listbox" role="listbox" className="max-h-[50vh] overflow-y-auto">
          {filtered.length === 0 ? (
            <li className="px-5 py-6 text-fg-3 text-small">No results.</li>
          ) : (
            filtered.map((item, idx) => (
              <li
                key={`${item.group}-${item.href}`}
                role="option"
                aria-selected={idx === active}
                onMouseEnter={() => setActive(idx)}
                onClick={() => {
                  if (item.href.startsWith('http')) {
                    window.open(item.href, '_blank', 'noreferrer');
                  } else {
                    navigate(item.href);
                  }
                  onClose();
                }}
                className={cx(
                  'px-5 py-2.5 cursor-pointer flex items-center justify-between',
                  idx === active ? 'bg-bg-3 text-fg' : 'text-fg-2',
                )}
              >
                <span className="flex items-center gap-3">
                  <span className="font-mono text-micro uppercase tracking-wide text-fg-3 w-16">
                    {item.group}
                  </span>
                  <span>{item.label}</span>
                  {item.hint && <span className="text-fg-3 text-small font-mono">{item.hint}</span>}
                </span>
                {idx === active && <ArrowRight size={14} className="text-fg-3" />}
              </li>
            ))
          )}
        </ul>
        <div className="border-t border-line px-5 py-2 flex items-center justify-between text-micro text-fg-3 font-mono uppercase tracking-wide">
          <span>↑↓ navigate</span>
          <span>↵ open</span>
          <span>esc close</span>
        </div>
      </div>
    </div>
  );
}

/**
 * Cheap fuzzy matcher: every char in query must appear in label, in order.
 * Score = number of consecutive matches.
 */
function filter(items: PaletteItem[], q: string): PaletteItem[] {
  if (!q.trim()) return items;
  const lq = q.toLowerCase();
  const scored: { item: PaletteItem; score: number }[] = [];
  for (const item of items) {
    const text = (item.label + ' ' + (item.hint ?? '')).toLowerCase();
    let i = 0;
    let score = 0;
    let prevMatch = -2;
    for (let k = 0; k < text.length; k++) {
      if (text[k] === lq[i]) {
        score += k === prevMatch + 1 ? 3 : 1;
        prevMatch = k;
        i++;
        if (i === lq.length) break;
      }
    }
    if (i === lq.length) scored.push({ item, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.item);
}
