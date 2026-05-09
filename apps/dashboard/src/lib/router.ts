/**
 * Hash-based router. We use the location hash so the dashboard works under
 * any reverse proxy with no SSR, no server config, no react-router dep.
 *
 * Routes are flat: '#/onboarding', '#/home', '#/rooms', '#/keys', '#/settings'.
 */
import { useEffect, useState } from 'react';

function readHash(): string {
  const h = window.location.hash;
  return h.startsWith('#') ? h.slice(1) : h;
}

export function useRoute(): string {
  const [route, setRoute] = useState<string>(readHash() || '/');
  useEffect(() => {
    const onHash = (): void => setRoute(readHash() || '/');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return route;
}

export function navigate(path: string): void {
  window.location.hash = path;
}
