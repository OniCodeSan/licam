/**
 * Underline tabs. Keyboard-navigable via arrow keys, aria-selected on the
 * active tab. Used for the embed snippets section + deployment modes.
 */
import { useId, useState, type ReactNode } from 'react';
import { cx } from '../../lib/classnames';

export interface TabItem {
  key: string;
  label: string;
  content: ReactNode;
}

interface TabsProps {
  items: TabItem[];
  initialKey?: string;
  className?: string;
}

export function Tabs({ items, initialKey, className }: TabsProps): JSX.Element {
  const idBase = useId();
  const [active, setActive] = useState(initialKey ?? items[0]?.key ?? '');
  const activeIdx = items.findIndex((i) => i.key === active);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    const next = (activeIdx + dir + items.length) % items.length;
    setActive(items[next]!.key);
  };

  return (
    <div className={className}>
      <div role="tablist" onKeyDown={onKeyDown} className="flex gap-6 border-b border-line">
        {items.map((item) => {
          const isActive = item.key === active;
          return (
            <button
              key={item.key}
              role="tab"
              id={`${idBase}-tab-${item.key}`}
              aria-selected={isActive}
              aria-controls={`${idBase}-panel-${item.key}`}
              tabIndex={isActive ? 0 : -1}
              onClick={() => setActive(item.key)}
              className={cx(
                'pb-3 -mb-[1px] px-0.5 text-small transition-colors',
                'border-b-[1.5px] border-transparent',
                'focus-visible:outline-none focus-visible:text-fg',
                isActive ? 'text-fg border-ok' : 'text-fg-3 hover:text-fg-2',
              )}
            >
              {item.label}
            </button>
          );
        })}
      </div>
      <div className="pt-6">
        {items.map((item) => (
          <div
            key={item.key}
            role="tabpanel"
            id={`${idBase}-panel-${item.key}`}
            aria-labelledby={`${idBase}-tab-${item.key}`}
            hidden={item.key !== active}
          >
            {item.content}
          </div>
        ))}
      </div>
    </div>
  );
}
