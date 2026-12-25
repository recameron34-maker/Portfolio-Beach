import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import brand from '../../../../config/brand.json';
import { REFERENCE } from '../test/copy-patterns.js';
import { withoutReferences } from './references.js';

/*
 * What a person reads on a page never cites the build guide (docs/06 section 3): no "docs/18
 * section 4", no control number ("SEC-12.3"), no module or phase number ("M8", "Phase 4"), no
 * configuration file or key ("config/definitions.json", "(config)"), no "(section 12)", no
 * CLAUDE.md and no build command. Those belong in comments, tests, documents and pull requests.
 * This test reads the source of the pages, components and their helpers and fails on a line of
 * code that carries one; comments and import statements are free to cite whatever they like.
 * pages/rendered-copy.test.tsx reads the rendered pages for the same patterns.
 *
 * The preview's simulated API (src/preview) is left out: it repeats the API's refusals word for
 * word, references and all, and the page removes them when it shows one (lib/references.ts).
 */

/** The web app's src folder, whether the tests run from the repository root or from apps/web. */
const SRC = [resolve('apps/web/src'), resolve('src')].find((dir) =>
  existsSync(join(dir, 'pages', 'Home.tsx')),
);
if (SRC === undefined)
  throw new Error('the web source folder was not found from the working directory');
const FOLDERS = ['pages', 'components', 'app', 'lib'];
const SKIP = /\.test\.tsx?$|test-fixtures|test-support|[\\/]test[\\/]|copy-guard|references\.ts$/;

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return filesUnder(path);
    return /\.tsx?$/.test(name) && !SKIP.test(path) ? [path] : [];
  });
}

/** The lines of a file that are code: block comments, doc comments and line comments are dropped. */
function codeLines(source: string): { line: number; text: string }[] {
  const out: { line: number; text: string }[] = [];
  let inBlock = false;
  source.split('\n').forEach((raw, index) => {
    const trimmed = raw.trim();
    if (inBlock) {
      if (trimmed.includes('*/')) inBlock = false;
      return;
    }
    if (trimmed.startsWith('/*') || trimmed.startsWith('{/*')) {
      if (!trimmed.includes('*/')) inBlock = true;
      return;
    }
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
    // An import names a file for the bundler, not for the reader: several pages import config.
    if (/^import\s/.test(trimmed)) return;
    // A comment after code on the same line is not copy either.
    const comment = raw.search(/\s\/\/\s/);
    out.push({ line: index + 1, text: comment < 0 ? raw : raw.slice(0, comment) });
  });
  return out;
}

/** The lines of the pages and their helpers that are not as they should be. */
const linesThat = (isWrong: (text: string) => boolean): string[] =>
  [...FOLDERS, 'private'].flatMap((folder) =>
    filesUnder(join(SRC, folder)).flatMap((file) =>
      codeLines(readFileSync(file, 'utf8'))
        .filter(({ text }) => isWrong(text))
        .map(({ line, text }) => `${relative(SRC, file)}:${line}: ${text.trim()}`),
    ),
  );

/** What of a line a person reads: all of it when it is nothing but words, else its texts. */
function readOf(line: string): string {
  const words = line.replace("{' '}", '').trim();
  if (!/[{}=;<>()[\]]/.test(words) && words.split(' ').length > 2) return words;
  return (line.match(/'[^']*'|"[^"]*"|`[^`]*`|(?<!=)>[^<>{}]+/g) ?? []).join(' ');
}

/** Words spelled as in Britain. A picture's file may be named in either spelling. */
const BRITISH =
  /(?<!color )\b(?:colour|centre|favour|behaviour|judgement|programme|catalogue|recognise|organise|analyse)/i;
const isBritish = (line: string): boolean => BRITISH.test(readOf(line));

describe('page copy', () => {
  it('never cites the build guide: no document path, control number, module or phase', () => {
    expect(linesThat((text) => REFERENCE.test(text))).toEqual([]);
  });

  it('is spelled as in the United States, where the team is', () => {
    expect(linesThat(isBritish)).toEqual([]);
    for (const { name, about } of brand.looks) expect(`${name}: ${about}`).not.toMatch(BRITISH);
    for (const text of ['<h2>Colours</h2>', "title: 'At the centre'", '  in the colour of a page.'])
      expect(isBritish(text), text).toBe(true);
    // A name in the program is nobody's reading.
    for (const text of ['stroke={colourOf(marker, colours)}', 'const all = () => colours;'])
      expect(isBritish(text), text).toBe(false);
  });

  it('catches a configuration file, a section number, the guide and a build command', () => {
    for (const text of [
      'Thresholds (config/definitions.json)',
      'a schedule from the defaults (config).',
      'Advance only once the deal has closed (section 12).',
      'never straight to production records (CLAUDE.md rule 5).',
      'Run pnpm dev to see it.',
    ])
      expect(REFERENCE.test(text), text).toBe(true);
    for (const text of [
      'Monitoring thresholds',
      'Configured by operations',
      'Section 4 of the report',
    ])
      expect(REFERENCE.test(text), text).toBe(false);
  });

  it('reads enough files to mean something', () => {
    const count = FOLDERS.reduce((n, folder) => n + filesUnder(join(SRC, folder)).length, 0);
    expect(count).toBeGreaterThan(100);
  });

  it('removes a reference from a sentence the API wrote, and nothing else', () => {
    expect(withoutReferences('the wire instruction is not verified (SEC-12.2)')).toBe(
      'the wire instruction is not verified',
    );
    expect(withoutReferences('a required closing document is missing (M8)')).toBe(
      'a required closing document is missing',
    );
    expect(withoutReferences('Short by $0.5M (two lines)')).toBe('Short by $0.5M (two lines)');
  });
});
