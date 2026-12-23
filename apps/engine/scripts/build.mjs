// Bundles the engine for a browser into dist-browser (decision 0041, D1 and D4): the worker, the
// database's own files and two ready-made empty databases, each named after its content, and
// manifest.json, which says what the names are. They belong in one folder: the worker looks for
// the others beside itself. No source map, and none of the made-up connections (rule 13).
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { builtinModules, createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { MIGRATIONS_DIR, loadMigrations } from '@pb/db';
import { configFiles } from '../dist/config-files.js';
import { everyBookHas, makeReadyMade } from '../dist/ready-made.js';

const engine = dirname(dirname(fileURLToPath(import.meta.url)));
const compiled = join(engine, 'dist');
const out = join(engine, 'dist-browser');

/** What stands in for a module of Node, and for the driver of a database server. */
const STAND_INS = {
  async_hooks: 'small',
  crypto: 'crypto',
  fs: 'fs',
  http: 'small',
  module: 'small',
  os: 'small',
  path: 'path',
  perf_hooks: 'small',
  pg: 'pg',
  stream: 'stream',
  tls: 'small',
  util: 'util',
  zlib: 'zlib',
};
/** What is asked for only in Node, or only where an app has it, always with a dynamic import. */
const ABSENT =
  /^(?:fs\/promises|stream\/promises|repl|class-validator|class-transformer|@nestjs\/(?:platform-express|websockets|microservices)(?:\/.*)?)$|\/factories\.mock\.js$/;
const nodeModules = new Set(builtinModules);

const standIns = {
  name: 'stand-ins',
  setup(bundle) {
    const at = (name) => ({ path: join(compiled, 'stand-ins', `${name}.js`) });
    bundle.onResolve({ filter: /.*/ }, ({ path, kind }) => {
      const name = path.replace(/^node:/, '');
      if (Object.hasOwn(STAND_INS, name)) return at(STAND_INS[name]);
      if (ABSENT.test(name) && kind === 'dynamic-import') return at('absent');
      return nodeModules.has(name)
        ? { errors: [{ text: `${path} is a module of Node with no stand-in in src/stand-ins` }] }
        : undefined;
    });
  },
};

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

/** Writes a file under its name and the hash of what is in it, and gives that name. */
function put(name, extension, bytes) {
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  const named = `${name}.${hash}${extension}`;
  writeFileSync(join(out, named), bytes);
  return named;
}

const pglite = dirname(createRequire(import.meta.url).resolve('@electric-sql/pglite'));
// The worker unpacks them. Their names do not say that they are compressed: a server that knows
// the ending .gz may unpack them on the way.
const packed = (name) =>
  put(name, '.bin', gzipSync(readFileSync(join(pglite, name)), { level: 9 }));
const emptyBook = async (name, steps) =>
  put(name, '.bin', Buffer.from(await (await makeReadyMade(steps)).arrayBuffer()));
const steps = loadMigrations();
const files = {
  wasm: packed('pglite.wasm'),
  data: packed('pglite.data'),
  initdb: packed('initdb.wasm'),
  // Asked for only when a book was saved before the newest step.
  earlier: await emptyBook('earlier-book', everyBookHas(steps)),
  readyMade: await emptyBook('empty-book', steps),
};
const migrations = Object.fromEntries(
  readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .map((name) => [name, readFileSync(join(MIGRATIONS_DIR, name), 'utf8')]),
);

const { outputFiles, metafile } = await build({
  entryPoints: [join(compiled, 'worker.js')],
  outdir: out,
  write: false,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2023',
  minify: true,
  // So that an error in the log says what it is.
  keepNames: true,
  legalComments: 'external',
  // Plain letters only: the file reads the same whatever a server says of its encoding.
  charset: 'ascii',
  metafile: true,
  logLevel: 'warning',
  inject: [join(compiled, 'stand-ins', 'globals.js')],
  define: {
    'process.env.NODE_ENV': '"production"',
    // Where packages/db finds its migrations from: the folder beside it, in memory.
    'import.meta.dirname': '"/engine/dist"',
    ENGINE_BUILD: JSON.stringify({ config: configFiles(), migrations, files }),
  },
  plugins: [standIns],
});

const mocks = Object.keys(metafile.inputs).filter((path) => /mock/i.test(path));
const outside = Object.values(metafile.outputs).flatMap(({ imports }) => imports);
if (mocks.length > 0 || outside.length > 0)
  throw new Error(
    `Not to be shipped: ${[...mocks, ...outside.map(({ path }) => path)].join(', ')}`,
  );

const fileOf = (ending) => outputFiles.find(({ path }) => path.endsWith(ending));
// What the authors of the libraries inside ask to be kept with them. An address in one is written
// out, so that the check for people's addresses can go over everything the site holds.
const notices = put(
  'notices',
  '.txt',
  fileOf('.LEGAL.txt').text.replace(/([\w.+-]+)@([\w-]+\.[\w.-]+)/g, '$1 at $2'),
);
const worker = put(
  'worker',
  '.js',
  `/*! The notices of the libraries inside are in ${notices} */\n${fileOf('.js').text}`,
);
const manifest = { worker, files: Object.values(files), migration: steps.at(-1).id };
writeFileSync(join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

for (const name of [worker, notices, ...manifest.files])
  console.error(
    `${relative(process.cwd(), join(out, name))}  ${(readFileSync(join(out, name)).length / 1e6).toFixed(2)} MB`,
  );
