import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * Serve the monorepo's /docs tree at /docs-raw/* in dev so the site's
 * Docs viewer can fetch markdown directly without a copy step. The build
 * step copies the same directory into dist/docs-raw via the writeBundle
 * hook.
 */
function docsRawPlugin(): Plugin {
  const repoRoot = resolve(__dirname, '..', '..');
  const docsDir = resolve(repoRoot, 'docs');

  return {
    name: 'licam-docs-raw',
    configureServer(server) {
      server.middlewares.use('/docs-raw', (req, res, next) => {
        const url = (req.url ?? '').split('?')[0]!;
        const safe = url.replace(/^\/+/, '').replace(/\.\./g, '');
        const file = resolve(docsDir, safe);
        if (!file.startsWith(docsDir)) {
          res.statusCode = 403;
          res.end();
          return;
        }
        import('node:fs')
          .then(({ readFile }) => {
            readFile(file, 'utf8', (err, content) => {
              if (err) {
                res.statusCode = 404;
                res.end();
                return;
              }
              res.setHeader('content-type', 'text/markdown; charset=utf-8');
              res.end(content);
            });
          })
          .catch(() => next());
      });
    },
    async writeBundle() {
      const { cp } = await import('node:fs/promises');
      try {
        await cp(docsDir, resolve(__dirname, 'dist', 'docs-raw'), { recursive: true });
      } catch {
        /* docs absent — fine */
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), docsRawPlugin()],
  server: {
    host: '0.0.0.0',
    port: 5181,
    strictPort: true,
    watch: { usePolling: process.env.CHOKIDAR_USEPOLLING === 'true' },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
