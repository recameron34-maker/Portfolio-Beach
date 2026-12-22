import { defineConfig } from 'vitest/config';

// The API is used as it was compiled (apps/api/dist), so its decorators need no transform here:
// `pnpm typecheck` builds it first, as for every package that uses another.
export default defineConfig({
  test: {
    name: 'engine',
    include: ['src/**/*.test.ts'],
    testTimeout: 120000,
    hookTimeout: 120000,
  },
});
