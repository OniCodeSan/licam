/**
 * Section 4 — embed-first. Tabs across React/Next/Express/HTML/curl.
 * Each tab swaps the code; right pane shows a still preview of the
 * embed iframe (we can't actually load licam.io's embed in marketing).
 */
import { Code } from '../components/design/Code';
import { SectionHeader } from '../components/design/SectionHeader';
import { Tabs } from '../components/design/Tabs';
import { SNIPPETS } from '../content/snippets';

export function EmbedFirst(): JSX.Element {
  return (
    <section className="py-16 md:py-24 border-t border-line">
      <div className="max-w-page mx-auto px-5 md:px-7">
        <SectionHeader
          label="EMBED-FIRST"
          title="Drop into any stack."
          subtitle="React, Next, Express, plain HTML, curl. Real snippets — no pseudo-code, no missing imports."
        />

        <div className="mt-12 grid lg:grid-cols-[1.4fr_1fr] gap-8">
          <Tabs
            items={SNIPPETS.map((s) => ({
              key: s.key,
              label: s.label,
              content: (
                <Code lang={s.lang} filename={s.filename}>
                  {s.code}
                </Code>
              ),
            }))}
          />

          {/* Right pane — preview frame placeholder. */}
          <div className="surface-2 overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-4 py-2">
              <span className="font-mono text-micro uppercase tracking-wide text-fg-3">
                EMBED PREVIEW · room hello-room
              </span>
              <span className="font-mono text-micro uppercase tracking-wide text-ok">
                CONNECTED
              </span>
            </div>
            <div className="aspect-[4/3] bg-bg-0 relative">
              <PreviewArt />
            </div>
            <div className="border-t border-line px-4 py-3 text-small text-fg-3">
              The embed renders chat + presence + reactions + moderation. Server-side you mint a
              5-minute token; the iframe takes it from there.
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function PreviewArt(): JSX.Element {
  return (
    <div className="absolute inset-0 p-4 flex flex-col justify-end gap-2 font-mono text-mono">
      {/* Just a few stylized chat lines so the area isn't empty. */}
      <Line kind="ok" who="ada-04" body="hello from ada-04" />
      <Line kind="info" who="hopper-19" body="thanks for the demo" />
      <Line kind="ok" who="ada-04" body="+1 from ada-04" />
      <Line kind="warn" who="moderator" body="user lovelace-08 muted" muted />
      <Line kind="info" who="curie-15" body="🔥 ×6" />
      <div className="flex items-center gap-2 mt-4 text-fg-3">
        <span className="w-1.5 h-1.5 rounded-full bg-ok" />
        <span className="text-micro uppercase tracking-wide">7 connected</span>
      </div>
    </div>
  );
}

function Line({
  who,
  body,
  kind,
  muted = false,
}: {
  who: string;
  body: string;
  kind: 'ok' | 'warn' | 'info';
  muted?: boolean;
}): JSX.Element {
  const color = kind === 'ok' ? 'text-fg-2' : kind === 'warn' ? 'text-warn' : 'text-info';
  return (
    <div className={muted ? 'opacity-60 italic' : ''}>
      <span className={color}>{who}</span> <span className="text-fg-2">{body}</span>
    </div>
  );
}
