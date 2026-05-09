/**
 * Typed-out installer flow. Lines appear sequentially with a fixed cadence.
 * Each line lands fully typed (no per-character animation) — readability
 * over showmanship.
 *
 * Honours prefers-reduced-motion: shows everything at once.
 */
import { useEffect, useState } from 'react';
import { cx } from '../../lib/classnames';
import { TerminalFrame } from './TerminalFrame';

interface Line {
  body: string;
  tone?: 'cmd' | 'info' | 'ok' | 'plain';
}

const LINES: Line[] = [
  { body: '$ curl -fsSL https://install.licam.io | bash', tone: 'cmd' },
  { body: '[install] ✓ docker + compose v2 detected', tone: 'ok' },
  { body: '[install] ✓ ports 80, 3000, 5180 free', tone: 'ok' },
  { body: '[install] ✓ source ready at ~/aurora', tone: 'ok' },
  { body: '[install] ✓ wrote .env (auto-generated secrets)', tone: 'ok' },
  { body: '[install] building images …', tone: 'info' },
  { body: '[install] starting stack …', tone: 'info' },
  { body: '[install] ✓ bootstrap: schemas + migrations applied', tone: 'ok' },
  { body: '[install] ✓ bootstrap: bucket "aurora-recordings" ensured', tone: 'ok' },
  { body: '[install] ✓ bootstrap: demo workspace + room + api key seeded', tone: 'ok' },
  { body: '[install] ✓ api healthy', tone: 'ok' },
  { body: '', tone: 'plain' },
  { body: '  → Dashboard      http://localhost:5173', tone: 'info' },
  { body: '  → Reference apps http://localhost:5180', tone: 'info' },
  { body: '  → Webhook view   http://localhost:4040', tone: 'info' },
  { body: '  → System status  http://localhost:3000/system/status', tone: 'info' },
];

const STEP_MS = 220;

export function InstallerCast({ className }: { className?: string }): JSX.Element {
  const [shown, setShown] = useState(0);
  const reduced =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    if (reduced) {
      setShown(LINES.length);
      return;
    }
    setShown(0);
    const id = window.setInterval(() => {
      setShown((s) => {
        if (s >= LINES.length) {
          window.clearInterval(id);
          return s;
        }
        return s + 1;
      });
    }, STEP_MS);
    return () => window.clearInterval(id);
  }, [reduced]);

  return (
    <TerminalFrame className={className}>
      <div className="space-y-1 min-h-[420px]">
        {LINES.slice(0, shown).map((line, i) => (
          <div
            key={i}
            className={cx(
              'whitespace-pre',
              line.tone === 'cmd' && 'text-fg',
              line.tone === 'ok' && 'text-fg-2',
              line.tone === 'info' && 'text-info',
              line.tone === 'plain' && 'text-fg-3',
            )}
          >
            {line.body}
          </div>
        ))}
        {shown < LINES.length && (
          <span
            className="inline-block w-[7px] h-4 bg-ok align-middle ml-1 animate-pulse"
            aria-hidden="true"
          />
        )}
      </div>
    </TerminalFrame>
  );
}
