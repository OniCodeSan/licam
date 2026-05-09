/**
 * The hero. Split layout: pitch + CTAs on the left, the live dashboard
 * mock on the right. The right side is the proof — visitors should
 * understand "this is real software" before reading a single sentence.
 */
import { ArrowRight, Github, Terminal } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../components/design/Button';
import { Pill } from '../components/design/Pill';
import { DashboardMock } from '../components/runtime/DashboardMock';
import { copy } from '../lib/copy';

export function Hero(): JSX.Element {
  const [copied, setCopied] = useState(false);

  const onStart = async (): Promise<void> => {
    const ok = await copy(
      'git clone https://github.com/OniCodeSan/licam.git aurora && cd aurora && make up',
    );
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <section className="relative">
      <div className="max-w-page mx-auto px-5 md:px-7 pt-16 md:pt-20 pb-12 md:pb-16">
        <div className="grid md:grid-cols-[1.05fr_0.95fr] gap-10 md:gap-12 items-start">
          {/* LEFT — pitch */}
          <div>
            <Pill showBeacon status="ok" className="mb-6">
              LICAM RUNTIME · v0.6.0
            </Pill>
            <h1 className="text-fg font-medium text-display tracking-tight-3 max-w-[16ch]">
              Embedded realtime infrastructure that runs in minutes.
            </h1>
            <p className="mt-6 text-fg-2 max-w-prose text-body">
              Licam is the operational runtime between your application and realtime infrastructure.
              Auth, presence, recordings, webhooks, replay, observability — bundled, deployable in
              one command.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button
                variant="primary"
                onClick={onStart}
                iconLeft={<Terminal size={14} />}
                aria-label="Copy local install command"
              >
                {copied ? 'Copied — paste in your terminal' : 'Start locally'}
              </Button>
              <Button
                variant="secondary"
                asLink
                href="#/examples"
                iconRight={<ArrowRight size={14} />}
              >
                Open live demo
              </Button>
              <Button variant="ghost" asLink href="#/architecture">
                View architecture
              </Button>
            </div>
            <div className="mt-6 flex items-center gap-5 text-fg-3 text-small">
              <a
                href="https://github.com/OniCodeSan/licam"
                className="inline-flex items-center gap-1.5 hover:text-fg transition-colors"
              >
                <Github size={14} /> GitHub
              </a>
              <a href="#/docs" className="hover:text-fg transition-colors">
                Docs →
              </a>
              <span className="hidden md:inline-flex items-center gap-2 font-mono text-micro uppercase tracking-wide">
                <span className="w-1.5 h-1.5 rounded-full bg-ok" /> mit license · oss-ready
              </span>
            </div>
          </div>

          {/* RIGHT — live dashboard mock */}
          <div className="md:pt-2">
            <DashboardMock variant="compact" />
          </div>
        </div>
      </div>
    </section>
  );
}
