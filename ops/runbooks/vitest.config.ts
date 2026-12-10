import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'runbooks',
    include: ['*/**/*.test.ts'],
    exclude: ['dist/**', 'node_modules/**'],
    testTimeout: 120000,
    hookTimeout: 120000,
  },
});
