import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'calc',
    include: ['src/**/*.test.ts'],
    testTimeout: 20000,
    coverage: {
      // Helpers of the tests alone (the IRR solver as it was before issue 91): nothing that ships.
      exclude: ['**/test-kit/**'],
      thresholds: { branches: 100, lines: 100, functions: 100, statements: 100 },
    },
  },
});
