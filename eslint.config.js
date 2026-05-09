// Aurora Realtime — ESLint flat config (eslint 9 / typescript-eslint 8).
// Single source of truth for the whole monorepo. Per-package configs are
// avoided to keep behavior consistent.

import js from '@eslint/js';
import importPlugin from 'eslint-plugin-import-x';
import promisePlugin from 'eslint-plugin-promise';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/build/**',
      '**/.turbo/**',
      '**/node_modules/**',
      '**/coverage/**',
      'packages/db/drizzle/**',
      // Standalone copy-paste starters for customers — they are not part of
      // the monorepo's tsconfig project graph and depend on packages we
      // don't install (next, laravel, etc.).
      'integrations/**',
      // macOS extended-attribute companion files created on some filesystems.
      '**/._*',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,

  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      'import-x': importPlugin,
      promise: promisePlugin,
    },
    rules: {
      // ---- TypeScript ----
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-misused-promises': [
        'error',
        { checksVoidReturn: { arguments: false, variables: false } },
      ],
      '@typescript-eslint/no-explicit-any': 'warn',
      // Allow async functions that satisfy a Promise-returning interface
      // without using await internally (e.g. `IdempotencyStore.acquire`).
      '@typescript-eslint/require-await': 'off',

      // ---- Imports ----
      'import-x/order': [
        'error',
        {
          groups: ['builtin', 'external', 'internal', 'parent', 'sibling', 'index'],
          'newlines-between': 'never',
        },
      ],
      'import-x/no-default-export': 'off', // vite/drizzle configs use default exports
      'import-x/no-cycle': 'error',

      // ---- Promises ----
      'promise/no-return-wrap': 'error',
      'promise/param-names': 'error',
    },
  },

  // Config files — opt out of typed linting (they aren't in any tsconfig).
  {
    files: [
      'eslint.config.js',
      'vitest.workspace.ts',
      '**/vite.config.ts',
      '**/vitest.config.ts',
      '**/drizzle.config.ts',
      '**/tsup.config.ts',
      '**/tailwind.config.ts',
      '**/postcss.config.js',
      'scripts/**',
      'docs/examples/node-mint-token.ts',
    ],
    ...tseslint.configs.disableTypeChecked,
  },

  // Frontend apps — relax some Node-flavoured rules.
  {
    files: ['apps/dashboard/**', 'apps/viewer/**', 'apps/embed/**', 'apps/site/**'],
    rules: {
      '@typescript-eslint/no-misused-promises': 'off',
    },
  },

  // Tests — allow looser typing.
  {
    files: ['**/*.test.ts', '**/*.test.tsx'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
    },
  },
);
