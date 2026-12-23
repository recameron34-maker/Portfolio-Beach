import { describe, expect, it } from 'vitest';
import type { BookPage, BookPiece, BookSheet } from '@pb/contracts';
import { bookField } from '@pb/validation';
import { sayPointed } from './choices.js';
import {
  fieldAfter,
  firstPageAsked,
  firstPageOf,
  givenWords,
  marksOn,
  MOST_WORDS_AT_ONCE,
  paperAt,
  pieceAfterKey,
  pointedAt,
  takenOn,
  wantedBy,
  wayToFigures,
  wordsFrom,
} from './pointing.js';

const piece = (
  text: string,
  left: number,
  up: number,
  kind: BookPiece['kind'] = 'words',
): BookPiece => ({ text, kind, left, right: left + text.length * 5, up, size: 10 });

/** A made-up statement: its name, then two lines of a table with two columns of amounts. */
const PIECES = [
  piece('Example Growth', 72, 720),
  piece('Partners III, L.P.', 160, 720),
  piece('Opening balance', 72, 690),
  piece('1,000,000', 300, 690, 'amount'),
  piece('900,000', 460, 690, 'amount'),
  piece('Your interest stands at', 72, 675),
  piece('1,075,000', 300, 675, 'amount'),
  piece('950,000', 460, 675, 'amount'),
];
const PAGE: BookPage = { page: 2, width: 612, height: 792, state: 'read', pieces: PIECES };

const column = (
  letter: string,
  field: string | null,
  more: Partial<BookSheet['columns'][number]> = {},
): BookSheet['columns'][number] => ({
  letter,
  heading: letter,
  field,
  scale: '1',
  samples: [],
  ...more,
});
const sheet = (columns: BookSheet['columns']): BookSheet => ({
  name: 'Example statement',
  use: true,
  kind: 'statement',
  confidence: 'sure',
  headerRow: null,
  scale: '1',
  columns,
  fixed: [],
  needs: [],
  skipped: [],
  totals: [],
  findings: [],
  rowCount: 1,
});
const at = (index: number) => {
  const { left = 0, right = 0, up = 0, size = 0 } = PIECES[index] ?? {};
  return { left, right, up, size };
};

describe('the pages of a paper', () => {
  it('are asked for a few at a time, and the first of them holds the page', () => {
    expect([1, 5, 6, 11].map(firstPageAsked)).toEqual([1, 1, 6, 11]);
  });

  it('begin for a sheet where most of its figures stand', () => {
    const paper = sheet([
      column('A', 'fund', { page: 1 }),
      column('B', 'opening', { page: 3 }),
      column('C', 'value', { page: 3 }),
      column('D', 'committed', { page: 1 }),
    ]);
    expect(firstPageOf(paper)).toBe(3);
    expect(firstPageOf(sheet([]))).toBe(1);
  });
});

describe('what was read of a page', () => {
  it('is marked where it stands, by the field it went to', () => {
    const paper = sheet([
      column('A', 'opening', { page: 2, place: at(3) }),
      column('B', 'value', { page: 1, place: at(6) }),
      column('C', null, { page: 2, place: at(4) }),
    ]);
    expect([...marksOn(PAGE, paper, {})]).toEqual([[3, 'Opening balance']]);
  });

  it('is marked where a person pointed before it is read again, and not where it stood', () => {
    const paper = sheet([column('A', 'value', { page: 2, place: at(3) })]);
    const choices = sayPointed({}, paper, pointedAt('value', PAGE, [6]));
    expect([...marksOn(PAGE, paper, choices)]).toEqual([[6, 'Closing balance']]);
  });

  it('is every piece of a name that was read from several', () => {
    const { left, up, size } = at(0);
    const place = { left, right: at(1).right, up, size };
    const paper = sheet([column('A', 'fund', { page: 2, place })]);
    expect([...marksOn(PAGE, paper, {}).keys()]).toEqual([0, 1]);
  });
});

describe('what a person takes', () => {
  it('is the words from the first that was pressed to the last, and no more than are read at once', () => {
    expect(wordsFrom(PIECES, [], 0)).toEqual([0]);
    expect(wordsFrom(PIECES, [0], 1)).toEqual([0, 1]);
    // An earlier one starts again: names are read from their first word to their last.
    expect(wordsFrom(PIECES, [1], 0)).toEqual([0]);
    expect(wordsFrom(PIECES, [0, 1], 1)).toEqual([0, 1]);
    const long = Array.from({ length: 40 }, (_, at) => piece(`word ${at}`, 72 + at * 12, 700));
    expect(wordsFrom(long, [0], 30)).toHaveLength(MOST_WORDS_AT_ONCE);
  });

  it('begins again with words too far down to be of the same name', () => {
    const name = [0, 1, 2, 3].map((line) => piece(`line ${line}`, 72, 700 - line * 14));
    expect(wordsFrom(name, [0], 2)).toEqual([0, 1, 2]);
    expect(wordsFrom(name, [0], 3)).toEqual([3]);
  });

  it('is found again on its own page, and on no other', () => {
    const said = pointedAt('fund', PAGE, [0, 1]);
    expect(takenOn(PAGE, said)).toEqual([0, 1]);
    expect(takenOn({ ...PAGE, page: 1 }, said)).toEqual([]);
    expect(takenOn(PAGE, { field: 'value', page: 2, typed: '1' })).toEqual([]);
    expect(takenOn(PAGE, null)).toEqual([]);
  });

  it('is said by the place and the words of each piece', () => {
    expect(pointedAt('fund', PAGE, [0, 1])).toEqual({
      field: 'fund',
      page: 2,
      pieces: [
        { left: 72, up: 720, words: 'Example Growth' },
        { left: 160, up: 720, words: 'Partners III, L.P.' },
      ],
    });
  });
});

describe('the way to the pages of a paper without figures', () => {
  const said = (code: string) => ({
    findings: [{ code, severity: 'warning' as const, message: '', field: null, cell: null }],
  });

  it('is to point at them, or to type them where no word can be read', () => {
    expect(wayToFigures([said('not_recognized')])).toBe('Point at its figures');
    expect(wayToFigures([said('only_pictures')])).toBe('Type its figures');
    // A file that did not open has no page to show.
    expect(wayToFigures([])).toBe('See how it was read');
  });
});

describe('the field in hand', () => {
  const fields = ['fund', 'asOf', 'value', 'opening'].flatMap((key) => {
    const field = bookField('statement', key);
    return field === undefined ? [] : [field];
  });
  const after = (key: string | null, asked: string[], given: string[]): string | undefined =>
    fieldAfter(
      'statement',
      fields,
      key,
      (one) => asked.includes(one),
      (one) => given.includes(one),
    )?.key;

  it('is followed by what the paper has to give, what it is about, a figure, and then a name', () => {
    expect(after('asOf', ['fund'], [])).toBe('fund');
    // The closing balance and its date before any other figure.
    expect(after(null, [], [])).toBe('asOf');
    expect(after('opening', [], ['asOf'])).toBe('value');
    expect(after('value', [], ['asOf', 'value'])).toBe('opening');
    expect(after('value', [], ['asOf', 'value', 'opening'])).toBe('fund');
    expect(after('value', [], ['fund', 'asOf', 'value', 'opening'])).toBeUndefined();
  });

  it('is of the paper the page belongs to', () => {
    const first = sheet([column('A', 'value', { page: 1 })]);
    const second = { ...sheet([column('A', 'value', { page: 4 })]), name: 'second' };
    expect(paperAt([first, second], 4)?.name).toBe('second');
    expect(paperAt([first, second], 2)?.name).toBe('Example statement');
    expect(paperAt([first, second], 6)?.name).toBe('second');
    expect(paperAt([], 1)).toBeUndefined();
  });

  it('says what it was given and what it takes', () => {
    expect(givenWords({ field: 'value', page: 2, typed: '100' })).toBe('You typed it from page 2.');
    expect(givenWords(pointedAt('fund', PAGE, [0, 1]))).toBe(
      'You pointed at "Example Growth Partners III, L.P." on page 2.',
    );
    expect(fields.map(wantedBy)).toEqual(['words', 'a date', 'an amount', 'an amount']);
  });
});

describe('the arrow keys on a page', () => {
  const go = (from: number, key: string): number | null => pieceAfterKey(PIECES, from, key);

  it('go along a line and on to the next one', () => {
    expect(go(2, 'ArrowRight')).toBe(3);
    expect(go(4, 'ArrowRight')).toBe(5);
    expect(go(5, 'ArrowLeft')).toBe(4);
    expect(go(0, 'ArrowLeft')).toBe(0);
    expect(go(7, 'ArrowRight')).toBe(7);
  });

  it('go up and down within a column', () => {
    expect(go(3, 'ArrowDown')).toBe(6);
    expect(go(7, 'ArrowUp')).toBe(4);
    expect(go(2, 'ArrowUp')).toBe(0);
    expect(go(6, 'ArrowDown')).toBe(6);
  });

  it('go to the first and the last, and leave every other key alone', () => {
    expect(go(4, 'Home')).toBe(0);
    expect(go(4, 'End')).toBe(7);
    expect(go(4, 'Tab')).toBeNull();
    expect(go(4, 'a')).toBeNull();
  });
});
