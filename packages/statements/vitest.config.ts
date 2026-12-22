import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { name: 'statements', include: ['src/**/*.test.ts'] },
});
