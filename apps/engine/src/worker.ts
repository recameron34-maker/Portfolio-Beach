import './no-eval.js';
import type { PGliteOptions } from '@electric-sql/pglite';
import { MIGRATIONS_DIR, loadMigrations } from '@pb/db';
import { Engine } from './engine.js';
import type { EngineParts } from './engine.js';
import { HostClock, hostAhead } from './host-clock.js';
import { pageLogger } from './page-logger.js';
import { readyMadeOr } from './ready-made.js';
import { serveEngine } from './serve.js';
import type { EnginePort } from './serve.js';
import { mountFiles } from './stand-ins/fs.js';

/*
 * The worker's program, bundled by scripts/build.mjs. Its large files lie beside it, each
 * compressed, so that the host does not have to be one that compresses them on the way.
 */

/** What the build puts in: the text files the engine reads, and the names of the large ones. */
declare const ENGINE_BUILD: {
  config: Record<string, string>;
  migrations: Record<string, string>;
  files: Record<'wasm' | 'data' | 'initdb' | 'readyMade', string>;
};

const CONFIG_DIR = '/engine/config';
const { files } = ENGINE_BUILD;
mountFiles(CONFIG_DIR, ENGINE_BUILD.config);
mountFiles(MIGRATIONS_DIR, ENGINE_BUILD.migrations);
const migrations = loadMigrations();

async function shipped(name: string): Promise<Blob> {
  const answer = await fetch(new URL(name, import.meta.url));
  if (!answer.ok) throw new Error(`${name} was answered with ${answer.status}`);
  return answer.blob();
}
const unpacked = async (name: string): Promise<ReadableStream> =>
  (await shipped(name)).stream().pipeThrough(new DecompressionStream('gzip'));
const program = async (name: string): Promise<WebAssembly.Module> =>
  WebAssembly.compileStreaming(
    new Response(await unpacked(name), { headers: { 'content-type': 'application/wasm' } }),
  );

/** Asks for this program itself, past every cache: a kept answer names the time it was kept. */
const anyAnswer = (): Promise<Response> =>
  fetch(import.meta.url, {
    method: 'HEAD',
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });

async function load(): Promise<EngineParts> {
  try {
    const [pgliteWasmModule, initdbWasmModule, fsBundle, readyMade, ahead] = await Promise.all([
      program(files.wasm),
      program(files.initdb),
      unpacked(files.data).then((content) => new Response(content).blob()),
      shipped(files.readyMade),
      hostAhead(anyAnswer),
    ]);
    const clock = new HostClock(ahead);
    // Where the database reads the time for every moment it writes down.
    Date.now = () => clock.nowMs();
    const options: Omit<PGliteOptions, 'dataDir'> = {
      pgliteWasmModule,
      initdbWasmModule,
      fsBundle,
    };
    // PGlite unpacks this one itself, and goes by its type.
    const database = readyMade.slice(0, readyMade.size, 'application/x-gzip');
    return {
      configDir: CONFIG_DIR,
      migrations,
      createDatabase: readyMadeOr(database, migrations, options),
      logger: pageLogger(),
      clock,
    };
  } catch (cause) {
    throw new Error(
      'A part of the portal could not be loaded. Check your connection, then try again.',
      { cause },
    );
  }
}

// At once, because the page opens the worker while the book is still on its way. What did not
// arrive is asked for again when the engine is started.
let loading = load();
loading.catch(() => undefined);

serveEngine(self as unknown as EnginePort, async (input, opening) => {
  const parts = await loading.catch(() => (loading = load()));
  opening();
  return Engine.start(input, parts);
});
