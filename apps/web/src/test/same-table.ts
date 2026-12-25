import { readWorkbookAndLayout } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import {
  formatDate,
  formatDateTime,
  formatMonthYear,
  formatMonthYearShort,
  formatQuarter,
} from '../lib/format.js';

/*
 * Whether a file that was downloaded is the table it was downloaded from (decision 0041, D31):
 * the same rows in the same order, and each figure in full what the page shows rounded. It takes
 * both as plain text, so a test of one page and a test in a browser ask the same of every table.
 */

export interface ShownTable {
  headings: readonly string[];
  rows: readonly (readonly string[])[];
  /** The columns that hold nothing but what can be done: a button, a box to tick. */
  commands?: readonly number[];
  /** Each row is one card, whose words stand under every heading. */
  isCards?: boolean;
}
interface FileCell {
  text: string;
  /** The number format it is shown in; "text" for words, "none" for a cell with nothing in it. */
  format: string;
}
export interface TableFileRead {
  /** The first sheet: what each line is called and what it says, a day as an ISO date. */
  about: ReadonlyMap<string, string>;
  /** Everything the first sheet says, line by line. */
  aboutLines: readonly (readonly string[])[];
  sheet: string;
  headings: string[];
  rows: FileCell[][];
}

/**
 * A table of a page as text, each cell under its heading: under two rows of headings, the lower
 * one. A cell that spans several rows is said in each of them, which is how the file has it. The
 * line over a group, and one of a single cell that opens or explains what it stands by, is no row;
 * a heading nobody sees is none. It refers to nothing outside itself, so a browser can be handed it.
 */
export function shownIn(table: Element): ShownTable {
  // The words of a cell that stand apart on the page stand apart here as well.
  const wordsOf = (node: Node, leftOut: string): string =>
    node instanceof Element && leftOut !== '' && node.matches(leftOut)
      ? ''
      : node.nodeType === Node.TEXT_NODE
        ? (node.textContent ?? '')
        : [...node.childNodes].map((child) => wordsOf(child, leftOut)).join(' ');
  const gridOf = <T>(rows: Iterable<HTMLTableRowElement>, of: (cell: Element) => T): T[][] => {
    const grid: T[][] = [];
    [...rows].forEach((row, r) => {
      const line = (grid[r] ??= []);
      let c = 0;
      for (const cell of row.cells) {
        while (line[c] !== undefined) c += 1;
        for (let down = 0; down < cell.rowSpan; down += 1)
          for (let across = 0; across < cell.colSpan; across += 1)
            (grid[r + down] ??= [])[c + across] = of(
              across === 0 ? cell : document.createElement('td'),
            );
        c += cell.colSpan;
      }
    });
    return grid;
  };
  const rowsIn = (part: string): HTMLTableRowElement[] => [
    ...table.querySelectorAll<HTMLTableRowElement>(`:scope > ${part} > tr`),
  ];
  const isRow = ({ cells: [first, ...others] }: HTMLTableRowElement): boolean =>
    first?.getAttribute('scope') !== 'rowgroup' && (others.length > 0 || first?.colSpan === 1);
  const rows = [...rowsIn('tbody'), ...rowsIn('tfoot')].filter(isRow);
  const CONTROLS = 'button, input, select, label, .fui-Switch, .fui-Checkbox';
  const does = gridOf(rows, (cell) =>
    wordsOf(cell, CONTROLS).trim() !== ''
      ? 'says'
      : cell.querySelector(CONTROLS) === null
        ? 'nothing'
        : 'does',
  );
  const headings =
    gridOf(rowsIn('thead'), (cell) =>
      wordsOf(cell, '.pb-visually-hidden').trim() === '' ? '' : wordsOf(cell, ''),
    ).at(-1) ?? [];
  return {
    headings,
    rows: gridOf(rows, (cell) => wordsOf(cell, '')),
    commands: headings.flatMap((_heading, c) =>
      does.some((row) => row[c] === 'does') && does.every((row) => row[c] !== 'says') ? [c] : [],
    ),
  };
}

/** The table a button takes away: the one it stands under, or the first one after it. Refers to nothing outside itself either. */
export function tableBy(button: Element): Element | null {
  const foot = button.closest('.pb-table-foot');
  if (foot !== null) return foot.previousElementSibling?.querySelector('table') ?? null;
  const after = [...document.querySelectorAll('.pb-table-wrap table')].filter(
    (table) => (button.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
  );
  return after[0] ?? null;
}

const DAYS_TO_1970 = 25_569;
const DAY_MS = 86_400_000;
const EPSILON_MS = 0.5;
const isoOf = (serial: string): string =>
  new Date(Math.round((Number(serial) - DAYS_TO_1970) * DAY_MS + EPSILON_MS)).toISOString();

export async function readTableFile(bytes: Uint8Array): Promise<TableFileRead> {
  const { workbook, layout } = await readWorkbookAndLayout(bytes, { inflateRaw: nodeInflateRaw });
  const [first, second] = workbook.sheets;
  if (first === undefined || second === undefined)
    throw new Error('a file of a table has a first sheet and a sheet of rows');
  const letters = (c: number): string =>
    c < 26 ? String.fromCharCode(65 + c) : letters(Math.floor(c / 26) - 1) + letters(c % 26);
  const cellsOf = (sheet: number): ((row: number, column: number, text: string) => FileCell) => {
    const formats = new Map(
      (layout.sheets[sheet]?.cells ?? []).map((cell) => [
        cell.reference,
        cell.kind === 'number' ? cell.numberFormat : 'text',
      ]),
    );
    return (row, column, text) => {
      const format = formats.get(`${letters(column)}${row + 1}`) ?? 'none';
      if (format === 'mmm d, yyyy') return { format, text: isoOf(text).slice(0, 10) };
      return { format, text: format === 'mmm d, yyyy hh:mm' ? isoOf(text) : text };
    };
  };
  const [aboutCell, rowCell] = [cellsOf(0), cellsOf(1)];
  const aboutLines = first.rows.map((row, r) => row.map((text, c) => aboutCell(r, c, text).text));
  const [headings = [], ...rows] = second.rows;
  return {
    about: new Map(aboutLines.flatMap(([name, says]) => (says ? [[name ?? '', says]] : []))),
    aboutLines,
    sheet: second.name,
    headings,
    rows: rows.map((row, r) => headings.map((_heading, c) => rowCell(r + 1, c, row[c] ?? ''))),
  };
}

const UNITS: Readonly<Record<string, number>> = { K: 1e3, M: 1e6, B: 1e9 };
const FIGURE = /(-|\()?\s*(?:US)?(?:\$|\b[A-Z]{3}\b)?\s*(\d[\d,]*)(?:\.(\d+))?\s*([KMB]\b)?/g;

/** The figures a cell of the page shows, and how far the figure in full may be from each. */
function figuresIn(shown: string): { value: number; within: number }[] {
  return [...shown.matchAll(FIGURE)].map(([, minus, whole = '', fraction = '', unit = '']) => {
    const times = UNITS[unit] ?? 1;
    const value = Number(`${whole.replaceAll(',', '')}.${fraction || '0'}`) * times;
    return {
      value: minus === undefined ? value : -value,
      within: (0.5 / 10 ** fraction.length) * times,
    };
  });
}

/** Whether the figure in full rounds to one the page shows. */
const roundsTo = (full: number, { value, within }: { value: number; within: number }): boolean =>
  Math.abs(value - full) <= within * (1 + 1e-9);

/** The sum of one currency among those of others, which a file has in one line: "EUR 5000000.00". */
const OWN_SUM = /^([A-Z]{3}) (-?\d+(?:\.\d+)?)$/;
function showsSum(seen: string, part: string): boolean {
  const [, currency, sum] = OWN_SUM.exec(part) ?? [];
  if (currency === undefined) return false;
  const [, ...after] = seen.split(currency === 'USD' ? '$' : `${currency} `);
  return after.some((figure) =>
    figuresIn(figure)
      .slice(0, 1)
      .some((shown) => roundsTo(Number(sum), shown)),
  );
}

const plain = (text: string): string => text.replaceAll(/\s+/g, ' ').trim();
/** The words alone: two that a cell has on lines of their own stand in its text without a space. */
const bare = (text: string): string => text.replaceAll(/\s+/g, '').toLowerCase();
/** Words a page has where nothing is on record; no figure and no name reads like one of them. */
const SAYS_NOTHING = /^(?:-(?: \D.*)?|)$|^(?:none|not |no |missing|open\b|never|unknown|every )/i;
/** Which way a table is sorted, beside the heading that sorts it. */
const SORT_MARKS = /[\u2190-\u21ff\u25b2\u25bc]/g;
/** Where the page links to a paper, its file says that there is one. */
const ON_RECORD = 'On record';
const TO_A_PAPER = /\bdocument\b/i;

/**
 * What is different between a cell of the page and the cell of the file, or null when they say the
 * same. A cell of the page that holds more than one fact is held to one of them at a time: none of
 * its words says which is missing, and its figure is any of those it shows.
 */
function difference(shown: string, { text, format }: FileCell, holdsMore: boolean): string | null {
  const seen = plain(shown);
  if (format === 'none' || text === '')
    return holdsMore || SAYS_NOTHING.test(seen)
      ? null
      : `the page says "${seen}", the file nothing`;
  if (format === 'text') {
    // What the page stacks in a cell, the file has in one line.
    const isSaid = text
      .split('; ')
      .every((part) => bare(seen).includes(bare(part)) || showsSum(seen, part));
    return isSaid || (text === ON_RECORD && TO_A_PAPER.test(seen))
      ? null
      : `"${seen}" is not "${plain(text)}"`;
  }
  if (format === 'mmm d, yyyy') {
    const ways = [formatDate, formatQuarter, formatMonthYear, formatMonthYearShort];
    return ways.some((way) => seen.includes(way(text))) ? null : `"${seen}" is not ${text}`;
  }
  if (format === 'mmm d, yyyy hh:mm')
    return seen.includes(formatDateTime(text)) || seen.includes(formatDate(text.slice(0, 10)))
      ? null
      : `"${seen}" is not ${text}`;
  const full = Number(text) * (format.endsWith('%') ? 100 : 1);
  const figures = figuresIn(seen);
  if (figures.length === 0) return `"${seen}" shows no figure, the file has ${text}`;
  return (holdsMore ? figures : figures.slice(0, 1)).some((figure) => roundsTo(full, figure))
    ? null
    : `"${seen}" is not ${text}`;
}

/** The format of an amount in a file. */
const AMOUNT = '#,##0.00';
/** What a page writes before an amount: the sign of the dollar, or the code of another currency. */
const SIGN = /(\$)\d|\b([A-Z]{3}) \d/g;
const IN_ONE = /, in ([A-Z]{3})$/;
const BESIDE = ['Currency', 'Fund currency'];

/**
 * Where the file has an amount in another currency than the page: it says the currency of one in
 * its heading, else beside it in its row, else on its first sheet.
 */
function inAnother(
  shown: string,
  { headings, rows, about }: ComparedFile,
  r: number,
  c: number,
): string | null {
  const signs = [...shown.matchAll(SIGN)].map(([, dollar, code]) => (dollar ? 'USD' : code));
  if (about === undefined || signs.length === 0) return null;
  const is =
    IN_ONE.exec(headings[c] ?? '')?.[1] ??
    BESIDE.map((name) => rows[r]?.[headings.indexOf(name)]?.text).find(Boolean) ??
    /^[A-Z]{3}\b/.exec(about.get('Currency') ?? '')?.[0];
  return signs.includes(is) ? null : `"${shown}" is in ${is ?? 'no currency'} in the file`;
}

/** What a row says of a record that is kept in another currency than its table; a note goes on. */
const KEPT_IN = /\bKept in ([A-Z]{3})\b(?! and shown)/;
function keptElsewhere(
  row: readonly string[],
  { headings, rows }: ComparedFile,
  r: number,
): string | null {
  const [said, currency] = KEPT_IN.exec(plain(row.join(' '))) ?? [];
  const has = rows[r]?.[headings.indexOf('Kept in')]?.text ?? '';
  return currency === undefined || currency === has
    ? null
    : `the page says "${said}", the file "${has}"`;
}

/** What the row of a file that was given to the portal is about, and whether it was found. */
const SUBJECT = ['Company', 'Inv #', 'Link', 'Candidates'];
/**
 * The columns of the page that hold more than one fact, or a fact under fewer words than the file
 * gives it, which has no unit beside the figure: the columns of the file for each, in as many ways
 * as there are pages that show it differently.
 */
const HELD_IN: Readonly<Record<string, readonly (readonly string[])[]>> = {
  Counts: [['Validated', 'Flagged', 'Promoted']],
  Document: [['Title', 'File name']],
  'Holding period': [['Holding period in years']],
  Investment: [SUBJECT],
  Notice: [['Type', 'Company or fund']],
  Plan: [['Dates of its plan']],
  Position: [['Inv #', 'Company', 'Vehicle'], SUBJECT],
  'Signed by and on': [['Signed by', 'Signed on']],
  Submitted: [['Submitted by', 'Submitted at']],
  'Target range': [['Target from', 'Target to']],
  'What was decided, and what we wanted to see': [
    ['What was decided', 'What we wanted to see', 'Next one expected'],
  ],
  'Why we passed, and what became of it': [['Why we passed', 'What became of it']],
  Terms: [
    ['Management fee', 'Carried interest', 'Preferred return', 'Investment period end', 'Term end'],
  ],
};
/** One cell of a staged row says every figure it changes; its file has two columns for each. */
const CHANGES = 'Record to file';
const OF_A_CHANGE = /^Change$| on record$| in the file$/;

/**
 * The columns of a file that hold what a column of the page shows: the one of its name, with its
 * zone in the file where it is a time and its currency where that is another than its row's, or,
 * where the page has more than one fact in a cell ("Company and sponsor"), the one of each.
 */
function columnsOf(heading: string, names: readonly string[]): number[] {
  const alone = (name: string): string => name.replace(/ \(UTC\)$/, '').toLowerCase();
  const find = (name: string): number => {
    const whole = names.findIndex((column) => alone(column) === name.toLowerCase());
    return whole >= 0
      ? whole
      : names.findIndex((column) => alone(column.replace(IN_ONE, '')) === name.toLowerCase());
  };
  const whole = find(heading);
  if (whole >= 0) return [whole];
  if (heading === CHANGES)
    return names.flatMap((name, column) => (OF_A_CHANGE.test(name) ? [column] : []));
  const ways = (HELD_IN[heading] ?? [heading.split(' and ')]).map((parts) => parts.map(find));
  return ways.find((columns) => !columns.includes(-1)) ?? [];
}

/** The names a cell of several shows that the file has in none of its columns; null when it has all. */
function unsaid(shown: string, cells: readonly FileCell[]): string | null {
  const names = cells.filter(({ text }) => text !== '');
  if (names.length === cells.length || names.some(({ format }) => format !== 'text')) return null;
  const rest = plain(names.reduce((words, { text }) => words.replace(plain(text), ''), shown));
  return SAYS_NOTHING.test(rest) || !/\p{L}/u.test(rest) ? null : rest;
}

/** Headings a file has nothing for: over what can be done, and over the way to a page of its own. */
const HOLDS_NOTHING: readonly string[] = ['', 'Actions', 'Review', 'Workings'];

/** A button says what it does, for which a file has nothing. One that says a figure too ("2 comments") is held to it. */
const HAS_A_FIGURE = /\d/;

/** What a file is held to a table by; its first sheet is what says the currency of its amounts. */
type ComparedFile = Pick<TableFileRead, 'headings' | 'rows'> &
  Partial<Pick<TableFileRead, 'about'>>;

/** Every difference between a table of a page and its file, in words; none when they are the same. */
export function differences(shown: ShownTable, file: ComparedFile): string[] {
  const isHeld = (c: number, says = ''): boolean =>
    shown.commands?.includes(c) !== true || HAS_A_FIGURE.test(says);
  const headings = shown.headings.map((heading, c) =>
    isHeld(c) || shown.rows.some((row) => isHeld(c, row[c]))
      ? plain(heading.replaceAll(SORT_MARKS, ''))
      : '',
  );
  const places = headings.map((heading) => columnsOf(heading, file.headings));
  const found: string[] = headings.flatMap((heading, c) =>
    HOLDS_NOTHING.includes(heading) || (places[c] ?? []).length > 0
      ? []
      : [`the file has no column "${heading}"`],
  );
  // What stands indented under its group on the page has a column of its own in the file.
  const kept = places.flat();
  const own = file.headings.map((_name, c) => c).filter((c) => !kept.includes(c));
  const firsts = places.flatMap((columns) => (columns.length === 0 ? [] : [Math.min(...columns)]));
  if (firsts.some((place, i) => i > 0 && place <= (firsts[i - 1] ?? -1)))
    found.push(`the columns stand in another order: ${file.headings.join(', ')}`);
  if (shown.rows.length !== file.rows.length)
    found.push(`the page has ${shown.rows.length} rows, the file ${file.rows.length}`);
  shown.rows.forEach((row, r) => {
    const elsewhere = keptElsewhere(row, file, r);
    if (elsewhere !== null) found.push(`row ${r + 1}: ${elsewhere}`);
    places.forEach((columns, c) => {
      const says = row[c] ?? '';
      if (!isHeld(c, says)) return;
      const holdsMore = shown.isCards === true || columns.length > 1;
      const cells = columns.flatMap((place) => file.rows[r]?.[place] ?? []);
      for (const place of columns) {
        if (file.rows[r]?.[place]?.format !== AMOUNT) continue;
        const why = inAnother(plain(says), file, r, place);
        if (why !== null) found.push(`row ${r + 1}, ${headings[c]}: ${why}`);
      }
      const more = shown.isCards === true || columns.length < 2 ? null : unsaid(plain(says), cells);
      if (more !== null) found.push(`row ${r + 1}, ${headings[c]}: the file has no "${more}"`);
      for (const cell of cells) {
        const why = difference(says, cell, holdsMore);
        const isIndented =
          cell.format === 'text' &&
          own.some((at) => {
            const beside = file.rows[r]?.[at];
            return beside?.format === 'text' && difference(says, beside, false) === null;
          });
        if (why !== null && !isIndented) found.push(`row ${r + 1}, ${headings[c]}: ${why}`);
      }
    });
  });
  return found;
}
