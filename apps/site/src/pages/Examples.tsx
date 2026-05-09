/**
 * Reference apps + integration kits browser. Filter pills on the side.
 */
import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { REFERENCE_APPS } from '../content/reference-apps';
import { Pill } from '../components/design/Pill';
import { cx } from '../lib/classnames';

interface IntegrationEntry {
  key: string;
  title: string;
  description: string;
  href: string;
}

const INTEGRATIONS: IntegrationEntry[] = [
  {
    key: 'nextjs',
    title: 'Next.js',
    description: 'App Router route handler + room page.',
    href: 'https://github.com/OniCodeSan/licam/tree/main/integrations/nextjs',
  },
  {
    key: 'react',
    title: 'React (Vite)',
    description: 'Token provider hook + SDK-react.',
    href: 'https://github.com/OniCodeSan/licam/tree/main/integrations/react',
  },
  {
    key: 'express',
    title: 'Express',
    description: 'Single-file backend + static page.',
    href: 'https://github.com/OniCodeSan/licam/tree/main/integrations/express',
  },
  {
    key: 'html',
    title: 'Plain HTML',
    description: 'Zero-build iframe page.',
    href: 'https://github.com/OniCodeSan/licam/tree/main/integrations/html',
  },
  {
    key: 'wordpress',
    title: 'WordPress',
    description: '[aurora_room] shortcode + transient cache.',
    href: 'https://github.com/OniCodeSan/licam/tree/main/integrations/wordpress',
  },
  {
    key: 'laravel',
    title: 'Laravel',
    description: 'Controller + blade view.',
    href: 'https://github.com/OniCodeSan/licam/tree/main/integrations/laravel',
  },
];

const FILTERS: { key: string; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'reference', label: 'Reference apps' },
  { key: 'integration', label: 'Integration kits' },
];

export function ExamplesPage(): JSX.Element {
  const [filter, setFilter] = useState<string>('all');
  const showReference = filter === 'all' || filter === 'reference';
  const showIntegration = filter === 'all' || filter === 'integration';

  return (
    <div className="max-w-page mx-auto px-5 md:px-7 py-12">
      <header className="max-w-prose">
        <div className="font-mono text-micro uppercase tracking-wide text-ok">EXAMPLES</div>
        <h1 className="mt-3 text-h1 md:text-display text-fg font-medium tracking-tight-2">
          Production-shaped, paste-ready.
        </h1>
        <p className="mt-4 text-fg-2">
          Four reference applications and six integration starter kits. Clone any of them, replace
          the API key, and ship.
        </p>
      </header>

      <div className="mt-8 flex gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={cx(
              'px-3 py-1.5 rounded-full border text-small transition-colors',
              filter === f.key
                ? 'border-ok bg-ok-dim text-fg'
                : 'border-line text-fg-3 hover:text-fg hover:bg-bg-2',
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      {showReference && (
        <section className="mt-10">
          <h2 className="text-h2 text-fg-2 mb-4">Reference applications</h2>
          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
            {REFERENCE_APPS.map((app) => (
              <a
                key={app.key}
                href={app.demoHref}
                className="surface p-5 hover:bg-bg-2 transition-colors block"
              >
                <Pill className="mb-3">{app.category}</Pill>
                <div className="text-h2 text-fg font-medium">{app.title}</div>
                <p className="mt-2 text-fg-2 text-small">{app.description}</p>
                <div className="mt-3 inline-flex items-center gap-1 text-small text-fg-3">
                  Open demo <ArrowUpRight size={12} />
                </div>
              </a>
            ))}
          </div>
        </section>
      )}

      {showIntegration && (
        <section className="mt-10">
          <h2 className="text-h2 text-fg-2 mb-4">Integration kits</h2>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {INTEGRATIONS.map((it) => (
              <a
                key={it.key}
                href={it.href}
                className="surface p-5 hover:bg-bg-2 transition-colors block"
              >
                <div className="font-mono text-micro uppercase tracking-wide text-fg-3 mb-2">
                  STARTER · {it.key}
                </div>
                <div className="text-h2 text-fg font-medium">{it.title}</div>
                <p className="mt-2 text-fg-2 text-small">{it.description}</p>
                <div className="mt-3 inline-flex items-center gap-1 text-small text-fg-3">
                  View source <ArrowUpRight size={12} />
                </div>
              </a>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
