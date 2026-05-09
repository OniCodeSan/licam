import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: '@aurora/realtime-core',
    environment: 'node',
    include: ['src/**/*.test.ts'],
    exclude: ['**/._*', '**/node_modules/**', '**/dist/**'],
    coverage: { provider: 'v8', reporter: ['text', 'lcov'] },
  },
});
