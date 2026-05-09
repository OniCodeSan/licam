import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

const root = document.getElementById('root');
if (!root) throw new Error('root element missing');

createRoot(root).render(
  <StrictMode>
    <main style={{ fontFamily: 'system-ui', padding: '2rem' }}>
      <h1>Aurora Realtime — Dashboard</h1>
      <p>Phase 0 placeholder. Real dashboard arrives in Phase 1.</p>
    </main>
  </StrictMode>,
);
