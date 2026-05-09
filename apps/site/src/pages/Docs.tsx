/**
 * Docs viewer. Left sidebar (categorized index) + content pane.
 *
 * Markdown is fetched at runtime from /docs-raw/<rawPath>. In dev, Vite
 * serves the repo's /docs as a public directory via a custom plugin
 * configured in vite.config.ts (see infrastructure/docker for the
 * production aliasing).
 */
import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { DOCS, findDoc, type DocEntry } from '../content/docs-index';
import { renderMarkdown } from '../lib/markdown';
import { navigate, useRoute } from '../lib/router';
import { cx } from '../lib/classnames';

const CATEGORY_LABEL: Record<DocEntry['category'], string> = {
  portal: 'Getting started',
  architecture: 'Architecture',
  sdk: 'SDK',
  commercial: 'Commercial',
};

export function Docs(): JSX.Element {
  const route = useRoute();
  const slug = route.replace(/^\/docs\/?/, '') || 'one-command-deploy';
  const doc = findDoc(slug);

  return (
    <div className="max-w-page mx-auto px-5 md:px-7 py-10 grid md:grid-cols-[240px_1fr] gap-10">
      <DocSidebar activeSlug={slug} />
      <div className="min-w-0">{doc ? <DocContent doc={doc} /> : <NotFound slug={slug} />}</div>
    </div>
  );
}

function DocSidebar({ activeSlug }: { activeSlug: string }): JSX.Element {
  const grouped = DOCS.reduce<Record<string, DocEntry[]>>((acc, d) => {
    (acc[d.category] = acc[d.category] ?? []).push(d);
    return acc;
  }, {});
  return (
    <nav className="border-r border-line md:pr-6 md:sticky md:top-20 self-start max-h-[calc(100vh-6rem)] overflow-y-auto">
      {(['portal', 'architecture', 'sdk', 'commercial'] as const).map((cat) => (
        <div key={cat} className="mb-6">
          <div className="font-mono text-micro uppercase tracking-wide text-fg-3 mb-2">
            {CATEGORY_LABEL[cat]}
          </div>
          <ul className="space-y-1">
            {(grouped[cat] ?? []).map((d) => (
              <li key={d.slug}>
                <a
                  href={`#/docs/${d.slug}`}
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(`/docs/${d.slug}`);
                  }}
                  className={cx(
                    'block py-1 text-small transition-colors',
                    activeSlug === d.slug ? 'text-fg' : 'text-fg-3 hover:text-fg-2',
                  )}
                >
                  {d.title}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function DocContent({ doc }: { doc: DocEntry }): JSX.Element {
  const [md, setMd] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setMd(null);
    setErr(null);
    fetch(`/docs-raw/${doc.rawPath}`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.text();
      })
      .then((t) => {
        if (!cancelled) setMd(t);
      })
      .catch((e: Error) => {
        if (!cancelled) setErr(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [doc.rawPath]);

  return (
    <article>
      <div className="flex items-center justify-between mb-2">
        <span className="font-mono text-micro uppercase tracking-wide text-fg-3">
          {CATEGORY_LABEL[doc.category]}
        </span>
        <a
          href={`https://github.com/OniCodeSan/licam/blob/main/${doc.rawPath}`}
          className="inline-flex items-center gap-1 text-small text-fg-3 hover:text-fg"
        >
          Edit on GitHub <ExternalLink size={11} />
        </a>
      </div>
      {err && (
        <div className="surface p-5 text-err">
          Couldn't load <code>{doc.rawPath}</code>: {err}
        </div>
      )}
      {!md && !err && <div className="text-fg-3">Loading…</div>}
      {md && (
        <div className="prose-licam" dangerouslySetInnerHTML={{ __html: renderMarkdown(md) }} />
      )}
    </article>
  );
}

function NotFound({ slug }: { slug: string }): JSX.Element {
  return (
    <div className="surface-2 p-8">
      <div className="font-mono text-micro uppercase tracking-wide text-err">DOC NOT FOUND</div>
      <div className="mt-2 text-h2">
        No doc with slug <code>{slug}</code>.
      </div>
      <p className="mt-3 text-fg-2">Pick one from the sidebar, or open the docs root.</p>
    </div>
  );
}
