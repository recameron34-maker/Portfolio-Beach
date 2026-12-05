import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  findIdentifiers,
  findUnknownIdentifiers,
  parseKnownIds,
  readScannedFiles,
  unusedKnownIds,
} from './scan.js';

const INFRA = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Identifiers for these tests are put together from their parts, so that this file holds nothing
 * of the shape the scan looks for: the scan reads this file too.
 */
const made = (...parts: string[]): string => parts.join('-');
const NIL = made('00000000', '0000', '0000', '0000', '000000000000');
const STRANGER = made('1b9d6bcd', 'bbfd', '4b2d', '9b5d', 'ab8dfbbd4bed');
const OTHER = made('7c9e6679', '7425', '40de', '944b', 'e07fc1f90ae7');
const MEANING = 'A made-up identifier that names nothing, used by this test only.';

const temps: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pb-infra-scan-'));
  temps.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('finding identifiers of the shape of a GUID', () => {
  it('finds one, with the line it is on', () => {
    const text = `param a string\nvar tenant = '${STRANGER}'\n`;
    expect(findIdentifiers(text)).toEqual([{ line: 2, id: STRANGER }]);
  });

  it('finds every one on a line, and reads upper case as the same identifier', () => {
    const text = `x ${STRANGER.toUpperCase()} y /subscriptions/${OTHER}/resourceGroups/rg`;
    expect(findIdentifiers(text)).toEqual([
      { line: 1, id: STRANGER },
      { line: 1, id: OTHER },
    ]);
  });

  it('does not mistake a checksum, a version, a date or an API version for one', () => {
    const text = [
      '0ab9de90c2493f206f8281bae74f9ee2d5ed3605548dab1adf41fef185e1f7c5',
      'Bicep CLI version 0.49.2 (b34271ac51)',
      'Microsoft.OperationalInsights/workspaces@2023-09-01',
      'read on 2026-12-02',
      // One digit short in the last group, and one group missing.
      STRANGER.slice(0, -1),
      made('1b9d6bcd', 'bbfd', '4b2d', 'ab8dfbbd4bed'),
    ].join('\n');
    expect(findIdentifiers(text)).toEqual([]);
  });

  it('does not find one inside a longer run of hexadecimal digits', () => {
    expect(findIdentifiers(`ab${STRANGER}`)).toEqual([]);
    expect(findIdentifiers(`${STRANGER}cd`)).toEqual([]);
  });
});

describe('the list of known identifiers', () => {
  const list = (ids: unknown): string => JSON.stringify({ description: 'For a test.', ids });

  it('reads an entry with its meaning', () => {
    expect(parseKnownIds(list([{ id: NIL, meaning: MEANING }]))).toEqual([
      { id: NIL, meaning: MEANING },
    ]);
  });

  it('refuses an entry with no meaning, or a meaning too short to say anything', () => {
    expect(() => parseKnownIds(list([{ id: NIL }]))).toThrow(/meaning/);
    expect(() => parseKnownIds(list([{ id: NIL, meaning: 'nil' }]))).toThrow(/meaning/);
  });

  it('refuses an identifier of the wrong shape, in upper case, or listed twice', () => {
    expect(() => parseKnownIds(list([{ id: 'not-an-id', meaning: MEANING }]))).toThrow(/shape/);
    expect(() => parseKnownIds(list([{ id: STRANGER.toUpperCase(), meaning: MEANING }]))).toThrow(
      /lower case/,
    );
    expect(() =>
      parseKnownIds(
        list([
          { id: NIL, meaning: MEANING },
          { id: NIL, meaning: MEANING },
        ]),
      ),
    ).toThrow(/twice/);
  });

  it('refuses a field it does not know, and a file that is not a list', () => {
    expect(() => parseKnownIds(list([{ id: NIL, meaning: MEANING, owner: 'someone' }]))).toThrow(
      /owner/,
    );
    expect(() => parseKnownIds(JSON.stringify({ description: 'x' }))).toThrow(/ids/);
    expect(() => parseKnownIds(JSON.stringify({ description: 'x', ids: [], more: 1 }))).toThrow(
      /more/,
    );
  });
});

describe('the scan against the list', () => {
  const known = [{ id: NIL, meaning: MEANING }];

  it('passes an identifier that is on the list', () => {
    const files = [{ path: 'scripts/check.mjs', text: `const sub = '${NIL}';` }];
    expect(findUnknownIdentifiers(files, known)).toEqual([]);
  });

  it('reports one that is not, with its file and line', () => {
    const files = [
      { path: 'main.bicep', text: `// fine\nvar a = '${NIL}'\nvar b = '${STRANGER}'\n` },
      { path: 'parameters/example.values.bicep', text: `var c = '${OTHER.toUpperCase()}'` },
    ];
    expect(findUnknownIdentifiers(files, known)).toEqual([
      { path: 'main.bicep', line: 3, id: STRANGER },
      { path: 'parameters/example.values.bicep', line: 1, id: OTHER },
    ]);
  });

  it('says which listed identifier nothing uses any more', () => {
    const files = [{ path: 'main.bicep', text: "targetScope = 'subscription'" }];
    expect(unusedKnownIds(files, known)).toEqual(known);
    expect(unusedKnownIds([{ path: 'a.mjs', text: NIL.toUpperCase() }], known)).toEqual([]);
  });
});

describe('which files are read', () => {
  it('reads templates, parameters, scripts and settings, in a fixed order', () => {
    const root = tempDir();
    for (const dir of ['modules', 'parameters', 'scripts', 'src', 'identity'])
      mkdirSync(join(root, dir));
    writeFileSync(join(root, 'main.bicep'), 'a');
    writeFileSync(join(root, 'bicepconfig.json'), '{}');
    writeFileSync(join(root, 'modules', 'monitoring.bicep'), 'b');
    writeFileSync(join(root, 'parameters', 'example.main.bicepparam'), 'c');
    writeFileSync(join(root, 'scripts', 'check.mjs'), 'd');
    writeFileSync(join(root, 'src', 'scan.ts'), 'e');
    writeFileSync(join(root, 'identity', 'main.bicep'), 'f');
    expect(readScannedFiles(root)).toEqual([
      { path: 'bicepconfig.json', text: '{}' },
      { path: 'identity/main.bicep', text: 'f' },
      { path: 'main.bicep', text: 'a' },
      { path: 'modules/monitoring.bicep', text: 'b' },
      { path: 'parameters/example.main.bicepparam', text: 'c' },
      { path: 'scripts/check.mjs', text: 'd' },
      { path: 'src/scan.ts', text: 'e' },
    ]);
  });

  it('leaves out installed packages, build output and the list itself, and nothing else', () => {
    const root = tempDir();
    for (const dir of ['node_modules/x', 'dist', 'parameters', 'identity'])
      mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, 'node_modules', 'x', 'index.js'), STRANGER);
    writeFileSync(join(root, 'dist', 'scan.js'), STRANGER);
    writeFileSync(join(root, 'identity', 'known-ids.json'), STRANGER);
    writeFileSync(join(root, 'main.bicep'), 'a');
    expect(readScannedFiles(root).map((file) => file.path)).toEqual(['main.bicep']);
  });

  it('reads a golden snapshot, so an identifier typed into one by hand is found', () => {
    const root = tempDir();
    mkdirSync(join(root, 'parameters'));
    const golden = JSON.stringify({ predictedResources: [], note: STRANGER }, null, 2);
    writeFileSync(join(root, 'parameters', 'example.main.snapshot.json'), golden);
    const files = readScannedFiles(root);
    expect(files.map((file) => file.path)).toEqual(['parameters/example.main.snapshot.json']);
    expect(findUnknownIdentifiers(files, [{ id: NIL, meaning: MEANING }])).toEqual([
      { path: 'parameters/example.main.snapshot.json', line: 3, id: STRANGER },
    ]);
  });
});

describe('the templates in this repository', () => {
  const known = parseKnownIds(readFileSync(join(INFRA, 'identity', 'known-ids.json'), 'utf8'));
  const files = readScannedFiles(INFRA);

  it('reads the templates, the parameters, the golden snapshots, the scripts and these tests', () => {
    const paths = files.map((file) => file.path);
    for (const expected of [
      'main.bicep',
      'modules/monitoring.bicep',
      'identity/main.bicep',
      'parameters/example.values.bicep',
      'parameters/example.main.bicepparam',
      'parameters/example.identity.bicepparam',
      'parameters/example.main.snapshot.json',
      'parameters/example.identity.snapshot.json',
      'scripts/check.mjs',
      'bicepconfig.json',
      'bicep.version.json',
      'src/scan.test.ts',
    ])
      expect(paths, expected).toContain(expected);
  });

  it('hold no identifier of the shape of a GUID that is not on the list with its meaning', () => {
    expect(findUnknownIdentifiers(files, known)).toEqual([]);
  });

  it('list no identifier that nothing uses', () => {
    expect(unusedKnownIds(files, known)).toEqual([]);
  });
});
