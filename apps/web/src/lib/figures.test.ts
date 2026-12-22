import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIGURE_GROUPS, figuresMatching } from './figures.js';

const pages =
  [resolve('apps/web/src/pages'), resolve('src/pages')].find((d) => existsSync(d)) ?? '';
const source = readdirSync(pages, { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.tsx?$/.test(file) && !file.includes('.test.'))
  .map((file) => readFileSync(join(pages, file), 'utf8'))
  .join('\n');

const all = FIGURE_GROUPS.flatMap(({ figures }) => figures);
const names = all.flatMap(({ name, also }) => [name, ...also]);

describe('what each figure is', () => {
  // The words a tile, a column or a chart of a page stands under.
  it.each([
    'Invested',
    'Invested capital',
    'Contributions',
    'Called',
    'Distributions',
    'Received',
    'Committed',
    'Unfunded',
    'NAV',
    'Current NAV',
    'Fair value',
    'Still owed',
    'DPI',
    'RVPI',
    'TVPI',
    'Gross MOIC',
    'Gross IRR',
    'EV / EBITDA',
    'Net debt / EBITDA',
    'Equity value',
    'Entry stake',
    'EBITDA growth',
    'Multiple expansion',
    'Debt paydown',
    'Mark and timing',
    'Client share',
    'Share of NAV',
  ])('explains "%s" under the name a page gives it', (name) => {
    expect(source).toMatch(new RegExp(`['">]\\s*${name.replace('/', '\\/')}\\s*['"<]`));
    expect(names).toContain(name);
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
});

describe('looking for a figure', () => {
  const found = (words: string): string[] =>
    figuresMatching(words).flatMap(({ figures }) => figures.map(({ name }) => name));

  it('finds it by its name, by another name and by what is said of it', () => {
    expect(found('tvpi')).toContain('TVPI');
    expect(found('paid in')).toContain('Invested');
    expect(found('held back')).toEqual(['Still owed']);
  });

  it('keeps every figure when nothing is typed, and leaves out a group with none', () => {
    expect(figuresMatching('  ')).toEqual(FIGURE_GROUPS);
    expect(figuresMatching('no such words')).toEqual([]);
    expect(figuresMatching('held back').map(({ title }) => title)).toEqual(['Value']);
  });
});
