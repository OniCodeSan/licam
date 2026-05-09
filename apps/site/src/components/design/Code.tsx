/**
 * Code block with copy-to-clipboard. The visible weight of the homepage
 * comes from these — they need to feel substantial, paste-ready, and trustworthy.
 *
 * No syntax highlighter dep. We tag specific tokens with classes via the
 * `lang` prop for a hint of color, but keep it deliberately minimal —
 * Linear-style, not VS Code dark plus.
 */
import { Check, Copy as CopyIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { copy } from '../../lib/copy';
import { cx } from '../../lib/classnames';

interface CodeProps {
  children: string;
  lang?: 'sh' | 'ts' | 'tsx' | 'html' | 'json';
  filename?: string;
  copyable?: boolean;
  className?: string;
}

export function Code({
  children,
  lang = 'sh',
  filename,
  copyable = true,
  className,
}: CodeProps): JSX.Element {
  const [copied, setCopied] = useState(false);

  const onCopy = async (): Promise<void> => {
    const ok = await copy(children);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <div className={cx('surface-2 overflow-hidden font-mono text-mono', className)}>
      {(filename || copyable) && (
        <div className="flex items-center justify-between border-b border-line px-4 py-2">
          <span className="text-fg-3 text-micro uppercase tracking-wide">{filename ?? lang}</span>
          {copyable && (
            <button
              onClick={onCopy}
              aria-label="Copy code"
              className="text-fg-3 hover:text-fg transition-colors p-1 rounded"
            >
              {copied ? (
                <span className="flex items-center gap-1.5 text-ok text-micro">
                  <Check size={12} /> COPIED
                </span>
              ) : (
                <CopyIcon size={14} />
              )}
            </button>
          )}
        </div>
      )}
      <pre className="px-4 py-4 overflow-x-auto whitespace-pre text-fg leading-relaxed">
        {applyHighlight(children, lang)}
      </pre>
    </div>
  );
}

/**
 * Lightweight tokenization. We tint only the bits a developer's eye lands
 * on first: shell prompts, keywords, strings. Everything else stays plain.
 */
function applyHighlight(src: string, lang: 'sh' | 'ts' | 'tsx' | 'html' | 'json'): ReactNode {
  if (lang === 'sh') {
    return src.split('\n').map((line, i) => (
      <span key={i} className="block">
        {line.startsWith('$ ') ? (
          <>
            <span className="text-fg-3">$ </span>
            <span>{line.slice(2)}</span>
          </>
        ) : line.startsWith('#') ? (
          <span className="text-fg-3">{line}</span>
        ) : (
          line
        )}
      </span>
    ));
  }
  if (lang === 'ts' || lang === 'tsx') {
    const keywords =
      /\b(import|from|export|const|let|var|async|await|return|new|class|interface|type|function|if|else|for|of|in|while|break|continue|true|false|null|undefined|extends|implements)\b/g;
    return tokenize(src, [
      { re: /(`[^`]*`|'[^']*'|"[^"]*")/g, cls: 'text-info' },
      { re: keywords, cls: 'text-warn' },
      { re: /\/\/[^\n]*/g, cls: 'text-fg-3' },
    ]);
  }
  if (lang === 'json') {
    return tokenize(src, [
      { re: /"[^"]*"/g, cls: 'text-info' },
      { re: /\b(true|false|null)\b/g, cls: 'text-warn' },
    ]);
  }
  return src;
}

function tokenize(src: string, rules: Array<{ re: RegExp; cls: string }>): ReactNode {
  // Combine into a single ordered match list, then walk left-to-right.
  type Match = { start: number; end: number; cls: string };
  const matches: Match[] = [];
  for (const r of rules) {
    const re = new RegExp(r.re.source, r.re.flags.replace('g', '') + 'g');
    let m;
    while ((m = re.exec(src)) !== null) {
      matches.push({ start: m.index, end: m.index + m[0].length, cls: r.cls });
    }
  }
  matches.sort((a, b) => a.start - b.start);
  const out: ReactNode[] = [];
  let cursor = 0;
  for (const m of matches) {
    if (m.start < cursor) continue; // overlap
    if (m.start > cursor) out.push(src.slice(cursor, m.start));
    out.push(
      <span key={`${m.start}-${m.end}`} className={m.cls}>
        {src.slice(m.start, m.end)}
      </span>,
    );
    cursor = m.end;
  }
  if (cursor < src.length) out.push(src.slice(cursor));
  return out;
}
