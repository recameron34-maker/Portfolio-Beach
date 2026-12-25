import { createHash } from 'node:crypto';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import { groundFirst } from './src/app/ground-first.js';
import { scaled } from './src/lib/units.js';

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

/** The ground of a dark look before the app has loaded, in a file named by what it says, as all of the app's are. */
const GROUND = groundFirst();
const GROUND_FILE = `assets/ground-${createHash('sha256').update(GROUND).digest('hex').slice(0, 8)}.js`;
let base = '/';
const ground: Plugin = {
  name: 'pb-ground-first',
  configResolved: (config) => {
    base = config.base;
  },
  transformIndexHtml: () => [
    { tag: 'script', attrs: { src: `${base}${GROUND_FILE}` }, injectTo: 'head-prepend' },
  ],
  configureServer: ({ middlewares }) => {
    middlewares.use(`/${GROUND_FILE}`, (_request, response) => {
      response.setHeader('content-type', 'text/javascript').end(GROUND);
    });
  },
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: GROUND_FILE, source: GROUND });
  },
};

/** The styles are written in the design's px; the page gets them in the reader's measure (decision 0045). */
const followsTheReader = {
  postcssPlugin: 'pb-follows-the-reader',
  Declaration(declaration: { value: string }) {
    const value = scaled(declaration.value);
    if (value !== declaration.value) declaration.value = value;
  },
};

export default defineConfig({
  plugins: [react(), demo ? notKept : ground],
  publicDir: demo ? false : 'public',
  css: { postcss: { plugins: [followsTheReader] } },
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
