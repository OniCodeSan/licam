// Vitest workspace — discovers per-package vitest configs.
// Each package owns its own vitest.config.ts so it can opt into different
// environments (node vs jsdom) without contaminating the others.
export default ['packages/*/vitest.config.ts', 'apps/*/vitest.config.ts'];
