/**
 * Hash-based router. Same pattern as the dashboard. The marketing site
 * doesn't need SSR or pretty URLs; the hash gives us shareable links and
 * zero server-side config.
 */
import { useEffect, useState } from 'react';

function readHash(): string {
  const h = window.location.hash;
  return h.startsWith('#') ? h.slice(1) : h;
}

export function useRoute(): string {
  const [route, setRoute] = useState<string>(readHash() || '/');
  useEffect(() => {
    const onHash = (): void => {
      setRoute(readHash() || '/');
      // Restore scroll-to-top on route change.
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return route;
}

export function navigate(path: string): void {
  window.location.hash = path;
}
