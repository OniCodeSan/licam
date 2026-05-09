/**
 * Section 8 — the marquee. Centered terminal cast of the install flow.
 * Reads as proof, not pitch.
 */
import { Copy } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../components/design/Button';
import { InstallerCast } from '../components/runtime/InstallerCast';
import { copy } from '../lib/copy';

export function PlugAndPlay(): JSX.Element {
  const [copied, setCopied] = useState(false);
  const onCopy = async (): Promise<void> => {
    const ok = await copy('curl -fsSL https://install.licam.io | bash');
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <section className="py-16 md:py-24 border-t border-line">
      <div className="max-w-page mx-auto px-5 md:px-7">
        <div className="text-center mb-10 md:mb-12">
          <div className="font-mono text-micro uppercase tracking-wide text-ok">
            PLUG &amp; PLAY
          </div>
          <h2 className="mt-3 text-h1 text-fg font-medium tracking-tight-2">
            From clone to live room in minutes.
          </h2>
          <p className="mt-3 text-fg-2 max-w-prose mx-auto">
            One command. The bootstrap container takes care of schemas, migrations, recording
            bucket, plan catalog, and the demo workspace — every step idempotent.
          </p>
        </div>

        <div className="mx-auto max-w-3xl">
          <InstallerCast />
        </div>

        <div className="mt-8 flex items-center justify-center gap-3">
          <Button
            variant="primary"
            iconLeft={<Copy size={14} />}
            onClick={onCopy}
            aria-label="Copy install command"
          >
            {copied ? 'Copied' : 'Copy install command'}
          </Button>
          <Button variant="secondary" asLink href="https://github.com/OniCodeSan/licam">
            View source
          </Button>
        </div>
      </div>
    </section>
  );
}
