import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

const root = document.getElementById('root');
if (!root) throw new Error('root element missing');

createRoot(root).render(
  <StrictMode>
    <main style={{ fontFamily: 'system-ui', padding: '2rem' }}>
      <h1>Aurora Realtime — Viewer</h1>
      <p>Phase 0 placeholder.</p>
    </main>
  </StrictMode>,
);
