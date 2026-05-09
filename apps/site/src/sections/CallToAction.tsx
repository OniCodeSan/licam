/**
 * Final CTA before the footer. One last "this thing is real" pulse.
 */
import { ArrowRight, Github } from 'lucide-react';
import { Button } from '../components/design/Button';
import { Beacon } from '../components/design/Beacon';

export function CallToAction(): JSX.Element {
  return (
    <section className="py-16 md:py-24 border-t border-line">
      <div className="max-w-page mx-auto px-5 md:px-7">
        <div className="surface-2 px-8 md:px-12 py-12 md:py-16 text-center">
          <div className="inline-flex items-center gap-2 font-mono text-micro uppercase tracking-wide text-ok mb-5">
            <Beacon status="ok" size="sm" />
            STACK READY
          </div>
          <h2 className="text-h1 md:text-display text-fg font-medium tracking-tight-2 max-w-prose mx-auto">
            Stop wiring this stuff yourself.
          </h2>
          <p className="mt-4 text-fg-2 max-w-prose mx-auto">
            Three engineer-quarters or one terminal. The codebase is open; self-hosting is a
            first-class deployment mode.
          </p>
          <div className="mt-7 flex items-center justify-center gap-3 flex-wrap">
            <Button
              variant="primary"
              asLink
              href="#/docs/one-command-deploy"
              iconRight={<ArrowRight size={14} />}
            >
              Read the quickstart
            </Button>
            <Button
              variant="secondary"
              asLink
              href="https://github.com/OniCodeSan/licam"
              iconLeft={<Github size={14} />}
            >
              Star on GitHub
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
