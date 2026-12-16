import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SIGN_IN_LIBRARY_MARKERS,
  firstChunkFiles,
  holdsSignInLibrary,
} from '../../scripts/lib/sign-in-library.mjs';

/*
 * Microsoft's sign-in library stays out of the preview bundle and out of the first chunk
 * (decision 0034, slice A4; rule 13). Two guards hold it there. This test reads the web app's
 * source: the only code that loads the library is signin-microsoft.ts, by import(), and the only
 * way to load that file is import() too, from outside the preview. build-preview.mjs reads what
 * the bundler made of it, with the checks of scripts/lib/sign-in-library.mjs, which are tested
 * here: their markers are the library's own text, and the first chunk is read from the manifest.
 */

/** The web app's src folder, whether the tests run from the repository root or from apps/web. */
const SRC = [resolve('apps/web/src'), resolve('src')].find((dir) =>
  existsSync(join(dir, 'app', 'signin-microsoft.ts')),
);
if (SRC === undefined)
  throw new Error('the web source folder was not found from the working directory');
const SIGN_IN = join(SRC, 'app', 'signin-microsoft.ts');
const PREVIEW = join(SRC, 'preview');
/** Every package of Microsoft's sign-in library is named with this prefix. */
const LIBRARY = '@azure/msal-';

type Kind = 'static' | 'type' | 'dynamic';
interface Reference {
  specifier: string;
  kind: Kind;
}

/** The files the bundler can reach: the app's TypeScript, without its tests and test helpers. */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'test' ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$|^test-/.test(name) ? [path] : [];
  });
}

/** The source without its comments, so that a comment naming a module is not taken for code. */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

/**
 * Every module a file imports or re-exports, and how: a statement that only imports types is
 * erased by the compiler, a statement that imports a value is bundled with the file, and import()
 * loads its module when the code runs. `import { type X }` keeps the module, so it is a value.
 */
function referencesOf(source: string): Reference[] {
  const code = withoutComments(source);
  const found: Reference[] = [];
  for (const m of code.matchAll(
    /\b(?:import|export)\s+(type\s+)?[\w\s{},*$]*?\bfrom\s*['"]([^'"]+)['"]/g,
  ))
    found.push({ specifier: m[2]!, kind: m[1] === undefined ? 'static' : 'type' });
  for (const m of code.matchAll(/\bimport\s*['"]([^'"]+)['"]/g))
    found.push({ specifier: m[1]!, kind: 'static' });
  for (const m of code.matchAll(/\bimport\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g))
    found.push({ specifier: m[1]!, kind: 'dynamic' });
  return found;
}

/** Whether a relative specifier in a file points at the target file, with or without its extension. */
function pointsAt(file: string, specifier: string, target: string): boolean {
  if (!specifier.startsWith('.')) return false;
  const strip = (path: string): string => path.replace(/\.(?:js|jsx|ts|tsx)$/, '');
  return strip(resolve(dirname(file), specifier)) === strip(target);
}

describe('the sign-in library in the source', () => {
  const files = sourceFiles(SRC).map((file) => ({
    file,
    references: referencesOf(readFileSync(file, 'utf8')),
  }));

  it('reads an import, a re-export, a type import and an import() apart, and skips comments', () => {
    const sample = [
      "import { a, type B } from './one.js';",
      "import type {\n  C,\n  D,\n} from './two.js';",
      "export { e } from './three.js';",
      "export type { F } from './four.js';",
      "import './five.css';",
      "const g = await import('./six.js');",
      "// import { h } from './seven.js';",
      "/* const i = import('./eight.js'); */",
      "const url = 'https://graph.example/x'; // import('./nine.js')",
    ].join('\n');
    expect(referencesOf(sample)).toEqual([
      { specifier: './one.js', kind: 'static' },
      { specifier: './two.js', kind: 'type' },
      { specifier: './three.js', kind: 'static' },
      { specifier: './four.js', kind: 'type' },
      { specifier: './five.css', kind: 'static' },
      { specifier: './six.js', kind: 'dynamic' },
    ]);
  });

  it('is named by signin-microsoft.ts alone, which loads it by import() alone', () => {
    const naming = files
      .filter(({ references }) => references.some((r) => r.specifier.startsWith(LIBRARY)))
      .map(({ file }) => relative(SRC, file));
    expect(naming).toEqual([join('app', 'signin-microsoft.ts')]);
    const own = files
      .find(({ file }) => file === SIGN_IN)!
      .references.filter((r) => r.specifier.startsWith(LIBRARY));
    expect(own.filter((r) => r.kind === 'static')).toEqual([]);
    expect(own.filter((r) => r.kind === 'dynamic')).toEqual([
      { specifier: '@azure/msal-browser', kind: 'dynamic' },
    ]);
  });

  it('is reached only through import() of signin-microsoft.ts, and never from the preview', () => {
    const wrong: string[] = [];
    for (const { file, references } of files)
      for (const r of references)
        if (
          pointsAt(file, r.specifier, SIGN_IN) &&
          (r.kind === 'static' || file.startsWith(PREVIEW))
        )
          wrong.push(`${relative(SRC, file)}: ${r.kind} ${r.specifier}`);
    expect(wrong).toEqual([]);
  });
});

describe("the preview build's checks for the sign-in library", () => {
  it("look for text the library's own built code carries", () => {
    const built = join(
      SRC,
      '..',
      'node_modules',
      '@azure',
      'msal-browser',
      'lib',
      'msal-browser.min.js',
    );
    const code = readFileSync(built, 'utf8');
    for (const marker of SIGN_IN_LIBRARY_MARKERS) expect(code, marker).toContain(marker);
    expect(holdsSignInLibrary(code)).toBe(true);
    expect(holdsSignInLibrary('const page = "Team holdings";')).toBe(false);
  });

  it('take the entries and what they import statically as the first chunk, never what loads with import()', () => {
    const manifest = {
      'index.html': {
        file: 'assets/index-a.js',
        isEntry: true,
        imports: ['_shared-b.js'],
        dynamicImports: ['src/app/signin-microsoft.ts'],
      },
      '_shared-b.js': { file: 'assets/shared-b.js', imports: ['_deep-c.js'] },
      '_deep-c.js': { file: 'assets/deep-c.js', imports: ['_shared-b.js'] },
      'src/app/signin-microsoft.ts': {
        file: 'assets/signin-microsoft-d.js',
        isDynamicEntry: true,
        imports: ['_shared-b.js'],
        dynamicImports: ['library.js'],
      },
      'library.js': { file: 'assets/library-e.js', isDynamicEntry: true },
    };
    expect(firstChunkFiles(manifest)).toEqual([
      'assets/deep-c.js',
      'assets/index-a.js',
      'assets/shared-b.js',
    ]);
    expect(() =>
      firstChunkFiles({ 'index.html': { file: 'a.js', isEntry: true, imports: ['_gone.js'] } }),
    ).toThrow(/_gone\.js/);
  });
});
