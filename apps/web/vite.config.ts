import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';

const api = process.env.PB_API_URL ?? 'http://localhost:3001';

/** The demo is a page of the website: nobody keeps it on a home screen, so it has no manifest. */
const demo = process.env.VITE_PB_PREVIEW === 'true';
const notKept: Plugin = {
  name: 'pb-demo-not-kept',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) => html.replaceAll(/<(?:link|meta) data-keep [^>]*>/g, ''),
  },
};

export default defineConfig({
  plugins: [react(), ...(demo ? [notKept] : [])],
  publicDir: demo ? false : 'public',
  server: {
    proxy: {
      '/api': { target: api, changeOrigin: true },
      '/health': { target: api, changeOrigin: true },
    },
  },
  preview: {
    proxy: {
      '/api': { target: api, changeOrigin: true },
      '/health': { target: api, changeOrigin: true },
    },
  },
  build: { sourcemap: true, chunkSizeWarningLimit: 1500 },
});
