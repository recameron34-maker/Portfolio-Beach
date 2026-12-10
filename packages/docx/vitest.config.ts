import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { name: 'docx', include: ['src/**/*.test.ts'] },
});
