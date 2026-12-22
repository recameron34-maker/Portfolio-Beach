// Package the private page with the same XLSX parser and bounded browser inflater as the app.
// Only this checked-in text asset is needed at Worker runtime.
import { createRequire } from 'node:module';
import { realpathSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const require = createRequire(
  realpathSync(new URL('../../../apps/site/node_modules/wrangler/package.json', import.meta.url)),
);
const { build } = require('esbuild');
const result = await build({
  entryPoints: [fileURLToPath(new URL('view.mjs', import.meta.url))],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  legalComments: 'inline',
  write: false,
  charset: 'utf8',
});
writeFileSync(new URL('../portfolio.txt', import.meta.url), result.outputFiles[0].contents);
