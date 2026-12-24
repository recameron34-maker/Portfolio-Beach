import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIGURE_GROUPS, figuresMatching } from './figures.js';

const src = [resolve('apps/web/src'), resolve('src')].find((d) => existsSync(d)) ?? '';
const pages = readdirSync(src, { recursive: true, encoding: 'utf8' })
  .filter((file) => /^(pages|components|private)\/.*\.tsx$/.test(file) && !file.includes('.test.'))
  .map((file) => readFileSync(join(src, file), 'utf8'));

/** The words the tiles and the number columns of the pages stand under. */
const shown = new Set(
  pages
    .flatMap((page) => [
      ...page.matchAll(/<StatTile\b[^>]*?\blabel="([^"]+)"/g),
      ...page.matchAll(/<th[^>]*\bclassName="num\b[^"]*"[^>]*>\s*([^<>{}]+?)\s*<\/th>/g),
    ])
    .map((found) => (found[1] ?? '').replaceAll('&apos;', "'")),
);

/** A count, a state, a day or a name: a reader needs no page to know what stands there. */
const PLAIN = [
  'Active positions',
  'Amount',
  'Approved',
  'Cash',
  'Checks',
  'Clean',
  'Clear',
  'Closing',
  'Closing no.',
  'Companies held',
  'Confidence',
  'Days in stage',
  'Days since moved to Closed',
  'Days to due',
  'Deals',
  'Deals without a target',
  'Decided',
  'Differences',
  'Exceptions',
  'Expected',
  'Failed',
  'Final size',
  'Flagged',
  'Flags',
  'Funds',
  'Holdings',
  'In review',
  'Interactions',
  'Invalid',
  'Last contact',
  'Late',
  'Locked',
  'Matched',
  'Missing',
  'Missing marks',
  'Needs action',
  'No figures',
  'On record',
  'Our positions',
  'Page',
  'Payments',
  'Positions',
  'Positions checked',
  'Promoted',
  'Realized positions',
  'Rejected',
  'Required tasks open',
  'Row',
  'Rows',
  'Size',
  'Target',
  'Target size',
  'Timing',
  'Tokens in',
  'Tokens out',
  'Total target',
  'Validated',
  'Value',
  'Values',
  'Version',
  'Vintage',
  'Watch',
];

/** Of a loan, which waits for a later stage (CLAUDE.md section 4), and of the weekly value file. */
const NOT_YET = [
  'Accrued',
  'Cost',
  'Coverage',
  'Current yield',
  'Funded',
  'Interest coverage',
  'Level',
  'Leverage through tranche',
  'LTV',
  'Par',
  'Premium',
  'Prior',
  'Reported value',
  'Variance',
];

const all = FIGURE_GROUPS.flatMap(({ figures }) => figures);
const names = all.flatMap(({ name, also }) => [name, ...also]);

describe('what each figure is', () => {
  it('explains every word that a tile or a number column stands under', () => {
    expect(shown.size).toBeGreaterThan(100);
    const known = new Set([...names, ...PLAIN, ...NOT_YET]);
    expect([...shown].filter((word) => !known.has(word)).sort()).toEqual([]);
  });

  it('keeps no word on those lists that no page shows or that is explained', () => {
    const words = [...PLAIN, ...NOT_YET];
    expect(words.filter((word) => !shown.has(word) || names.includes(word))).toEqual([]);
  });

  it('names each figure once', () => {
    expect(names.filter((name, at) => names.indexOf(name) !== at)).toEqual([]);
  });

  it('writes each as a sentence without its full stop, as a table does', () => {
    for (const { is, open } of all)
      for (const text of [is, open ?? 'None']) {
        expect(text).toMatch(/^[A-Z(]/);
        expect(text).not.toMatch(/\.$/);
      }
  });

  // The search leaves out the line above, so none may lean on it.
  it('says each on its own', () => {
    for (const { is, open } of all)
      expect(`${is} ${open ?? ''}`).not.toMatch(/\bAs for\b|\bthose (two|three)\b|that follow/);
  });
});

describe('looking for a figure', () => {
  const found = (words: string): string[] =>
    figuresMatching(words).flatMap(({ figures }) => figures.map(({ name }) => name));

  it('finds it by its name, by another name and by what is said of it', () => {
    expect(found('tvpi')).toContain('TVPI');
    expect(found('paid in')).toContain('Invested');
    expect(found('multiple')).toEqual(expect.arrayContaining(['Gross MOIC', 'EV / EBITDA']));
    expect(found('held back')).toEqual(['Still owed']);
  });

  it('keeps every figure when nothing is typed, and leaves out a group with none', () => {
    expect(figuresMatching('  ')).toEqual(FIGURE_GROUPS);
    expect(figuresMatching('no such words')).toEqual([]);
    expect(figuresMatching('held back').map(({ title }) => title)).toEqual(['Value']);
  });
});
