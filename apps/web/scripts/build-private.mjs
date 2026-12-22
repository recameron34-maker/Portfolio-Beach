// Builds the web app for the private area of the website (decision 0041, D3): the same pages, with
// the API and its database in a web worker of their own (apps/engine) and nothing recorded or made
// up inside. Output: dist-private/, which apps/site/scripts/build.mjs puts into the site; the
// website's Worker hands it out to people who signed in, and to nobody else.
//   node scripts/build-private.mjs
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = fileURLToPath(new URL('..', import.meta.url));
const ENGINE = fileURLToPath(new URL('../../engine/dist-browser/', import.meta.url));
const OUT = join(WEB, 'dist-private');
/** Cloudflare's limit for one file of a site (its limits page, read 2026-12-22). */
const LARGEST_FILE = 25 * 1024 * 1024;
/** Words only the demo contains. One of them in here means recorded or made-up answers came along. */
const DEMO_ONLY = ['x-pb-simulated', '__pbPreviewMisses', 'outside the recorded preview'];

const stop = (why) => {
  process.stderr.write(`private build: ${why}\n`);
  process.exit(1);
};
const filesOf = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();

if (!existsSync(join(ENGINE, 'manifest.json')))
  stop('the engine is not built. Run "pnpm --filter @pb/engine build:browser" first.');

rmSync(OUT, { recursive: true, force: true });
// No source maps: they would put the whole source beside the app. Relative addresses, because the
// app lives at /secret/team/app/ and nothing in it needs to know that.
const vite = spawnSync(
  process.execPath,
  [
    join(WEB, 'node_modules', 'vite', 'bin', 'vite.js'),
    'build',
    '--base',
    './',
    '--outDir',
    OUT,
    '--sourcemap',
    'false',
  ],
  { cwd: WEB, stdio: 'inherit', env: { ...process.env, VITE_PB_PRIVATE: 'true' } },
);
if (vite.status !== 0) stop('the pages did not build.');

// The engine goes into a folder named by everything in it, so a browser may keep it for good and
// a new version is a new address. The page finds it through engine/manifest.json, asked for fresh.
const engineFiles = filesOf(ENGINE).filter((path) => relative(ENGINE, path) !== 'manifest.json');
const digest = createHash('sha256');
for (const path of engineFiles)
  digest.update(relative(ENGINE, path)).update('\0').update(readFileSync(path)).update('\0');
const folder = digest.digest('hex').slice(0, 16);
mkdirSync(join(OUT, 'engine', folder), { recursive: true });
for (const path of engineFiles)
  cpSync(path, join(OUT, 'engine', folder, relative(ENGINE, path)), { recursive: true });
const { worker } = JSON.parse(readFileSync(join(ENGINE, 'manifest.json'), 'utf8'));
if (typeof worker !== 'string' || !existsSync(join(OUT, 'engine', folder, worker)))
  stop("the engine's manifest names no worker that is there.");
writeFileSync(
  join(OUT, 'engine', 'manifest.json'),
  `${JSON.stringify({ worker: `${folder}/${worker}` })}\n`,
);

let bytes = 0;
for (const path of filesOf(OUT)) {
  const name = relative(OUT, path);
  const { size } = statSync(path);
  bytes += size;
  if (size > LARGEST_FILE) stop(`${name} is ${String(size)} bytes, over the host's limit.`);
  if (name.endsWith('.map')) stop(`${name} is a source map.`);
  if (/\.(?:js|html|css|json)$/.test(name)) {
    const text = readFileSync(path, 'utf8');
    for (const mark of DEMO_ONLY)
      if (text.includes(mark)) stop(`${name} contains the demo's own "${mark}".`);
  }
}
process.stdout.write(
  `private build: ${String(filesOf(OUT).length)} files, ${(bytes / 1024 / 1024).toFixed(1)} MB, engine ${folder}\n`,
);
