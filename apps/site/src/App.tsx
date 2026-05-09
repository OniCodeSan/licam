/**
 * Root component. Hash-based router → renders the right page; mounts
 * topbar, footer, command palette globally.
 */
import { useEffect, useState } from 'react';
import { Topbar } from './components/nav/Topbar';
import { Footer } from './components/nav/Footer';
import { CommandPalette } from './components/nav/CommandPalette';
import { useRoute } from './lib/router';
import { Home } from './pages/Home';
import { Docs } from './pages/Docs';
import { ArchitecturePage } from './pages/Architecture';
import { ExamplesPage } from './pages/Examples';
import { DeploymentPage } from './pages/Deployment';
import { ChangelogPage } from './pages/Changelog';
import { NotFound } from './pages/NotFound';

export default function App(): JSX.Element {
  const route = useRoute();
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Cmd+K opens the palette anywhere on the site.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const isMeta = e.metaKey || e.ctrlKey;
      if (isMeta && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <Topbar onOpenPalette={() => setPaletteOpen(true)} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <main id="main">{renderPage(route)}</main>
      <Footer />
    </>
  );
}

function renderPage(route: string): JSX.Element {
  if (route === '' || route === '/') return <Home />;
  if (route.startsWith('/docs')) return <Docs />;
  if (route.startsWith('/architecture')) return <ArchitecturePage />;
  if (route.startsWith('/examples')) return <ExamplesPage />;
  if (route.startsWith('/deployment')) return <DeploymentPage />;
  if (route.startsWith('/changelog')) return <ChangelogPage />;
  return <NotFound />;
}
