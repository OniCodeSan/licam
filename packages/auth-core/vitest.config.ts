import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: '@aurora/auth-core',
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: { provider: 'v8', reporter: ['text', 'lcov'] },
  },
});
