import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: ['esm', 'cjs', 'iife'],
  globalName: 'AuroraRealtime',
  dts: true,
  sourcemap: true,
  clean: true,
  minify: true,
  // Keep socket.io-client bundled into the IIFE/UMD build for CDN
  // consumers; ESM/CJS leave it as an external for tree-shaking.
  external: [],
  // `platform: 'browser'` makes tsup pick browser entry points of
  // socket.io-client / engine.io-client.
  platform: 'browser',
  // Leave target unset — modern browsers natively support every feature
  // socket.io uses, and an explicit target makes esbuild attempt
  // transforms it can't handle on third-party destructuring patterns.
});
