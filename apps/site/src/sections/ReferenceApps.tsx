/**
 * Section 6 — reference applications grid. Each card is a category +
 * description + open/source links + highlight pills.
 */
import { ArrowUpRight, ExternalLink } from 'lucide-react';
import { SectionHeader } from '../components/design/SectionHeader';
import { Pill } from '../components/design/Pill';
import { REFERENCE_APPS } from '../content/reference-apps';

export function ReferenceApps(): JSX.Element {
  return (
    <section className="py-16 md:py-24 border-t border-line">
      <div className="max-w-page mx-auto px-5 md:px-7">
        <SectionHeader
          label="REFERENCE APPLICATIONS"
          title="Production-shaped, not template-shaped."
          subtitle="Real customer products in miniature. Each is a single HTML file you can read in three minutes."
        />

        <div className="mt-12 grid md:grid-cols-2 gap-5">
          {REFERENCE_APPS.map((app) => (
            <Card key={app.key} app={app} />
          ))}
        </div>
      </div>
    </section>
  );
}

function Card({ app }: { app: (typeof REFERENCE_APPS)[number] }): JSX.Element {
  return (
    <article className="surface flex flex-col h-full">
      <PreviewArt category={app.category} />
      <div className="p-5 flex-1 flex flex-col">
        <div className="font-mono text-micro uppercase tracking-wide text-fg-3 mb-2">
          {app.category}
        </div>
        <h3 className="text-h2 text-fg font-medium">{app.title}</h3>
        <p className="text-fg-2 text-small mt-2">{app.description}</p>
        <div className="mt-4 flex flex-wrap gap-1.5">
          {app.highlights.map((h) => (
            <Pill key={h}>{h}</Pill>
          ))}
        </div>
        <div className="mt-5 flex items-center gap-4 text-small">
          <a
            href={app.demoHref}
            className="inline-flex items-center gap-1.5 text-fg hover:text-ok transition-colors"
          >
            Open demo <ArrowUpRight size={13} />
          </a>
          <a
            href={app.sourceHref}
            className="inline-flex items-center gap-1.5 text-fg-3 hover:text-fg transition-colors"
          >
            View source <ExternalLink size={12} />
          </a>
        </div>
      </div>
    </article>
  );
}

/**
 * Stylized SVG mock per category. Cheap, predictable, on-brand —
 * better than carrying real screenshots in the repo.
 */
function PreviewArt({ category }: { category: string }): JSX.Element {
  return (
    <div className="aspect-[16/9] border-b border-line bg-bg-2 relative overflow-hidden">
      {category === 'webinar' && <WebinarArt />}
      {category === 'lms' && <LmsArt />}
      {category === 'support' && <SupportArt />}
      {category === 'creator' && <CreatorArt />}
    </div>
  );
}

function WebinarArt(): JSX.Element {
  return (
    <div className="absolute inset-0 p-4 flex gap-3">
      <div className="flex-1 surface p-3">
        <div className="text-micro uppercase tracking-wide text-ok">LIVE WEBINAR</div>
        <div className="mt-1 text-fg text-small font-medium">Realtime infra for B2B</div>
        <div className="mt-3 grid grid-cols-3 gap-1.5">
          {Array.from({ length: 9 }).map((_, i) => (
            <div key={i} className="h-6 surface-2 rounded" />
          ))}
        </div>
      </div>
      <div className="w-28 surface p-2.5">
        <div className="text-micro uppercase tracking-wide text-fg-3">JOIN</div>
        <div className="mt-2 h-2 bg-bg-3 rounded" />
        <div className="mt-1.5 h-2 bg-bg-3 rounded" />
        <div className="mt-3 h-7 bg-ok rounded" />
      </div>
    </div>
  );
}
function LmsArt(): JSX.Element {
  return (
    <div className="absolute inset-0 p-4 flex gap-3">
      <div className="flex-1 surface relative overflow-hidden">
        <div className="absolute top-2 left-3 text-micro uppercase tracking-wide text-ok">
          ✋ ada-04
        </div>
        <div className="absolute bottom-3 left-3 right-3 flex gap-2">
          <div className="flex-1 h-6 surface-2 rounded" />
          <div className="w-12 h-6 bg-ok-dim rounded" />
        </div>
      </div>
      <div className="w-24 surface p-2 space-y-1">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="flex items-center gap-1.5 text-mono font-mono">
            <span className="w-1.5 h-1.5 rounded-full bg-ok" />
            <span className="text-fg-3 text-[10px]">student-{i + 1}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
function SupportArt(): JSX.Element {
  return (
    <div className="absolute inset-0 flex">
      <div className="flex-1 p-4">
        <div className="h-2 w-24 bg-bg-3 rounded" />
        <div className="mt-3 h-2 w-40 bg-bg-3 rounded" />
        <div className="mt-2 h-2 w-32 bg-bg-3 rounded" />
      </div>
      <div className="absolute bottom-3 right-3 surface-2 w-44 p-3">
        <div className="text-micro uppercase tracking-wide text-ok">CHAT</div>
        <div className="mt-2 text-mono font-mono text-fg-2">Hi! How can we help?</div>
        <div className="mt-2 h-6 surface rounded" />
      </div>
    </div>
  );
}
function CreatorArt(): JSX.Element {
  return (
    <div className="absolute inset-0 p-4 flex gap-3">
      <div
        className="flex-1 surface relative"
        style={{ background: 'linear-gradient(135deg, #2a1d54 0%, #6e3ad2 100%)' }}
      >
        <div className="absolute top-2 left-2 text-micro uppercase tracking-wide text-fg bg-err/80 px-1.5 py-0.5 rounded">
          LIVE
        </div>
      </div>
      <div className="w-24 surface p-2 space-y-1.5">
        <div className="text-micro uppercase tracking-wide text-fg-3">CHAT</div>
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-2 surface-2 rounded" />
        ))}
      </div>
    </div>
  );
}
