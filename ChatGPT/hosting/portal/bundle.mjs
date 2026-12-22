// The private build consumes the app's portfolio page, themes and grid directly.
// Redirect its data query only in this build. No fixture or preview loader is bundled.
import { createRequire } from 'node:module';
import { realpathSync, writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { dirname, resolve } from 'node:path';
const root = dirname(fileURLToPath(import.meta.url));
const web = resolve(root, '../../../apps/web');
const require = createRequire(
  realpathSync(resolve(root, '../../../apps/site/node_modules/wrangler/package.json')),
);
const { build } = require('esbuild');
const result = await build({
  entryPoints: [resolve(root, 'app.jsx')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  jsx: 'automatic',
  nodePaths: [resolve(web, 'node_modules')],
  define: {
    'process.env.NODE_ENV': '"production"',
    'import.meta.env.VITE_PB_PREVIEW': '"false"',
    'import.meta.env.VITE_PB_PRIVATE': '"false"',
  },
  outdir: 'private-build',
  target: 'es2022',
  minify: true,
  supported: { 'template-literal': false },
  legalComments: 'inline',
  charset: 'ascii',
  write: false,
  loader: { '.woff2': 'dataurl' },
  metafile: true,
  plugins: [
    {
      name: 'shared-book',
      setup(build) {
        build.onLoad({ filter: /pages\/Portfolio\.tsx$/ }, ({ path }) => {
          let source = readFileSync(path, 'utf8');
          const update = (find, to) => {
            if (!source.includes(find))
              throw Error('Update the private portfolio adapter for ' + find);
            source = source.replaceAll(find, to);
          };
          update(
            "import { investmentsQuery } from '../app/queries.js';",
            "import { investmentsQuery, portfolioMoney, exportCell } from 'private-book';",
          );
          update('useState(true);', 'useState(false);');
          update('formatMoneyM(p.value as string | null)', 'portfolioMoney(p.value)');
          update(
            "fileName: privateMode ? 'portfolio.csv' : 'portfolio-synthetic.csv',",
            "fileName: 'PE-positions.csv', processCellCallback: exportCell,",
          );
          return { contents: source, loader: 'tsx' };
        });
        build.onResolve({ filter: /^private-book$/ }, () => ({ path: resolve(root, 'data.mjs') }));
      },
    },
  ],
});
if (
  Object.keys(result.metafile.inputs).some(
    (p) => p.includes('src/preview/') || p.includes('src/api/client.'),
  )
)
  throw Error('Unexpected data provider in private build');
for (const out of result.outputFiles) {
  const name = out.path.endsWith('css') ? 'pe-app-styles' : 'pe-app';
  // Keep vendor copyright, author and license text without personal contact addresses.
  const content = out.text.replace(/^( \* +Copyright [^\n<]+) <[^<>@\s]+@[^<>@\s]+>$/gm, '$1');
  process.stdout.write(name + ' · ' + gzipSync(content).length + ' bytes compressed\n');
  writeFileSync(resolve(root, '../' + name + '.txt'), content);
}
