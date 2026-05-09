import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { index: 'src/index.ts', media: 'src/media.ts' },
  format: ['esm', 'cjs', 'iife'],
  globalName: 'AuroraRealtime',
  dts: true,
  sourcemap: true,
  clean: true,
  minify: true,
  // socket.io-client is bundled into the IIFE/UMD build for CDN consumers.
  // livekit-client is ALWAYS external — it's heavy and only consumers that
  // opt into `@aurora/sdk-js/media` need it.
  external: ['livekit-client'],
  // `platform: 'browser'` makes tsup pick browser entry points of
  // socket.io-client / engine.io-client.
  platform: 'browser',
  // Leave target unset — modern browsers natively support every feature
  // socket.io uses; explicit targets make esbuild attempt unsupported
  // transforms on third-party destructuring patterns.
});
