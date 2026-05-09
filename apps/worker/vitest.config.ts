import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: '@aurora/worker',
    environment: 'node',
    include: ['src/**/*.test.ts'],
    exclude: ['**/._*', '**/node_modules/**', '**/dist/**'],
    coverage: { provider: 'v8', reporter: ['text', 'lcov'] },
  },
});
