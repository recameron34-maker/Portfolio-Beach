import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));

/**
 * The live Team holdings page (decision 0034, slice A6): team-holdings.html alone, with relative
 * paths so the site can serve it from any folder, and none of the portal (no API proxy, no
 * preview). `build:live` builds it once the clearance file opens the read's gates; the preview's
 * build and the end-to-end walk build it into folders of their own to check it.
 */
export default defineConfig({
  root,
  plugins: [react()],
  base: './',
  publicDir: false,
  build: {
    sourcemap: false,
    manifest: true,
    chunkSizeWarningLimit: 1500,
    rolldownOptions: { input: fileURLToPath(new URL('team-holdings.html', import.meta.url)) },
  },
});
