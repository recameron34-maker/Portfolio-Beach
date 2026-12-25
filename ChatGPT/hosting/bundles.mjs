/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- plain JavaScript shared by the command and its tests */
// The browser code of this folder that is made from other files is checked in as text, because the
// Worker is deployed with it as it is: portfolio.txt from portfolio/view.mjs, pe-app.txt and
// pe-app-styles.txt from portal/app.jsx.
//   node ChatGPT/hosting/bundles.mjs          builds the three files again (pnpm build:area)
//   node ChatGPT/hosting/bundles.mjs --check  builds them in memory and compares (pnpm check:area)
// Both need the packages of the repository built first (pnpm typecheck).
//
// A page here also takes the full portal's stylesheet, some of its parts and its libraries, and
// those change every week. What was built keeps the ones it was built with: that is no fault, and
// the check only says so. bundles.json keeps what each file was last built from, so the check can
// tell that apart from a change in this folder that never reached the browser.
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { scaledSheet } from '../../apps/web/src/lib/units.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '../..');
const own = 'ChatGPT/hosting/';
const hash = (text) => createHash('sha256').update(text).digest('hex');

/** Styles as the full portal's build writes them (decision 0045): larger, in the measure of whoever reads them. */
const readable = {
  name: 'for-the-reader',
  setup(build) {
    build.onLoad({ filter: /\.css$/ }, ({ path }) => ({
      contents: scaledSheet(readFileSync(path, 'utf8')),
      loader: 'css',
    }));
  },
};

const shared = {
  absWorkingDir: root,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  legalComments: 'inline',
  metafile: true,
  write: false,
};
const pages = [
  {
    ...shared,
    entryPoints: [own + 'portfolio/view.mjs'],
    outfile: 'portfolio.js',
    charset: 'utf8',
  },
  {
    ...shared,
    entryPoints: [own + 'portal/app.jsx'],
    outfile: 'pe-app.js',
    jsx: 'automatic',
    nodePaths: [resolve(root, 'apps/web/node_modules')],
    define: {
      'process.env.NODE_ENV': '"production"',
      'import.meta.env.VITE_PB_PREVIEW': '"false"',
      'import.meta.env.VITE_PB_PRIVATE': '"false"',
    },
    supported: { 'template-literal': false },
    charset: 'ascii',
    loader: { '.woff2': 'dataurl' },
    plugins: [readable],
  },
];
/** A file's name here, by the name esbuild gives it. */
const names = {
  'portfolio.js': 'portfolio.txt',
  'pe-app.js': 'pe-app.txt',
  'pe-app.css': 'pe-app-styles.txt',
};

/** Each page as its files give it now: its texts by file name, and the hash of its own sources. */
export async function build() {
  const require = createRequire(
    realpathSync(resolve(root, 'apps/site/node_modules/wrangler/package.json')),
  );
  const esbuild = require('esbuild');
  const built = [];
  for (const page of pages) {
    const { metafile, outputFiles } = await esbuild.build(page);
    const inputs = Object.keys(metafile.inputs).sort();
    // The demo's made-up records and the calls of the full portal have no place in here.
    const strange = inputs.find((i) => i.includes('src/preview/') || i.includes('src/api/client.'));
    if (strange) throw Error('Unexpected data provider in private build: ' + strange);
    built.push({
      texts: Object.fromEntries(
        outputFiles.map(({ path, text }) => [
          names[basename(path)],
          // Copyright, author and licence stay, without the authors' own addresses.
          text.replace(/^( \* +Copyright [^\n<]+) <[^<>@\s]+@[^<>@\s]+>$/gm, '$1'),
        ]),
      ),
      sources: Object.fromEntries(
        inputs
          .filter((input) => input.startsWith(own))
          .map((input) => [input.slice(own.length), hash(readFileSync(resolve(root, input)))]),
      ),
    });
  }
  return built;
}

/** What bundles.json keeps of a page. */
export const recordOf = ({ texts, sources }) => ({
  texts: Object.fromEntries(Object.entries(texts).map(([name, text]) => [name, hash(text)])),
  sources,
});

/**
 * The text of bundles.json, with one line for each page. Two branches that both built a page then
 * meet in that line, and git cannot join them into the record of a page that nobody built.
 */
export const recordText = (built) =>
  '[\n' + built.map((page) => JSON.stringify(recordOf(page))).join(',\n') + '\n]\n';

/**
 * What is wrong with the checked-in texts, and which of them only have older shared parts.
 * `built` is build(), `kept` the checked-in text by file name, `records` what bundles.json keeps.
 */
export function compare(built, kept, records) {
  const wrong = [],
    older = [];
  built.forEach(({ texts, sources }, i) => {
    const record = records[i] ?? { texts: {}, sources: {} };
    const changed = Object.keys({ ...record.sources, ...sources }).filter(
      (source) => record.sources[source] !== sources[source],
    );
    for (const [name, text] of Object.entries(texts))
      if (record.texts[name] !== hash(kept[name])) wrong.push(name + ' is not as it was built.');
      else if (changed.length)
        wrong.push(name + ' was built before a change in ' + changed.join(', ') + '.');
      else if (kept[name] !== text) older.push(name);
  });
  return { wrong, older };
}

const read = (name) => readFileSync(resolve(here, name), 'utf8');
async function check() {
  const built = await build();
  const kept = Object.fromEntries(
    built.flatMap(({ texts }) => Object.keys(texts).map((name) => [name, read(name)])),
  );
  const { wrong, older } = compare(built, kept, JSON.parse(read('bundles.json')));
  if (wrong.length) {
    process.stderr.write(wrong.join('\n') + '\nRun pnpm build:area and commit what it writes.\n');
    process.exitCode = 1;
    return;
  }
  process.stdout.write('Every page builds, and nothing of its own changed since it was built.\n');
  if (older.length)
    process.stdout.write(
      'Shared parts of the full portal, or a library, changed after ' +
        older.join(', ') +
        ' was built. That needs nothing: a page keeps the ones it has until its own files change.\n',
    );
}
async function write() {
  const built = await build();
  for (const { texts } of built)
    for (const [name, text] of Object.entries(texts)) {
      writeFileSync(resolve(here, name), text);
      process.stdout.write('Wrote ' + name + '\n');
    }
  writeFileSync(resolve(here, 'bundles.json'), recordText(built));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await (process.argv[2] === '--check' ? check() : write());
