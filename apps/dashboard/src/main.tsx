/**
 * Dashboard root.
 *
 * Routing logic:
 *   - if no session token AND first-run state exists  → /onboarding
 *   - else                                            → resolved route or /home
 *
 * Hash-based router; no react-router dep. Inspector pages live under
 * /inspector/* and bypass the placeholder.
 */
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { getToken } from './api/client';
import { Shell } from './components/Shell';
import { navigate, useRoute } from './lib/router';
import { Home } from './pages/Home';
import { Onboarding } from './pages/Onboarding';
import { PresenceInspector } from './pages/inspector/Presence';
import { QueuesInspector } from './pages/inspector/Queues';
import { ReplayInspector } from './pages/inspector/Replay';
import { RuntimeInspector } from './pages/inspector/Runtime';
import { WorkersInspector } from './pages/inspector/Workers';

function App(): JSX.Element {
  const route = useRoute();
  const [hasToken] = useState(() => getToken() !== null);

  useEffect(() => {
    if (route === '/' || route === '') {
      navigate(hasToken ? '/home' : '/onboarding');
    }
  }, [route, hasToken]);

  if (route === '/onboarding') return <Onboarding />;

  return <Shell>{renderPage(route)}</Shell>;
}

function renderPage(route: string): JSX.Element {
  if (route === '/home') return <Home />;
  if (route === '/inspector/runtime') return <RuntimeInspector />;
  if (route === '/inspector/queues') return <QueuesInspector />;
  if (route === '/inspector/replay') return <ReplayInspector />;
  if (route === '/inspector/workers') return <WorkersInspector />;
  if (route === '/inspector/presence') return <PresenceInspector />;
  return <Placeholder route={route} />;
}

function Placeholder({ route }: { route: string }): JSX.Element {
  return (
    <div style={{ maxWidth: 720, margin: '40px auto', color: 'var(--muted)' }}>
      <h2 style={{ marginTop: 0, color: 'var(--fg)' }}>{route}</h2>
      <p>
        This view ships in the next iteration. For now use the operator console at{' '}
        <a href="http://localhost:3000/admin/" target="_blank" rel="noreferrer">
          /admin/
        </a>
        .
      </p>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('root element missing');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
