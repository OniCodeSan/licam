// Aurora Realtime — ESLint flat config (eslint 9 / typescript-eslint 8).
// Single source of truth for the whole monorepo. Per-package configs are
// avoided to keep behavior consistent.

import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import importPlugin from 'eslint-plugin-import-x';
import promisePlugin from 'eslint-plugin-promise';
import unicornPlugin from 'eslint-plugin-unicorn';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/build/**',
      '**/.turbo/**',
      '**/node_modules/**',
      '**/coverage/**',
      'packages/db/drizzle/**',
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
      unicorn: unicornPlugin,
    },
    rules: {
      // ---- TypeScript ----
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { arguments: false } }],
      '@typescript-eslint/no-explicit-any': 'warn',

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

      // ---- Unicorn (selectively enabled — it's opinionated) ----
      'unicorn/no-process-exit': 'off', // entrypoints exit on fatal
      'unicorn/prefer-top-level-await': 'off',
      'unicorn/filename-case': ['error', { cases: { kebabCase: true, camelCase: true } }],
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
    ],
    ...tseslint.configs.disableTypeChecked,
  },

  // Frontend apps — relax some Node-flavoured rules.
  {
    files: ['apps/dashboard/**', 'apps/viewer/**', 'apps/embed/**'],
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
    },
  },
);
