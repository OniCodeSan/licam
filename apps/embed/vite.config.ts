import { defineConfig } from 'vite';

// Embed bundle stays minimal on purpose — no React, no router. Phase 5 adds the SDK.
export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 5175,
    strictPort: true,
    watch: { usePolling: process.env.CHOKIDAR_USEPOLLING === 'true' },
  },
});
