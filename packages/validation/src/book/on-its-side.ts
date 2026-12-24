import type { BookFinding, BookKind, BookParty, BookSheet } from '@pb/contracts';
import { cellReference, columnLetters } from '@pb/xlsx';
import { namesAcross, ofNames, ofNoNames, onItsSide, whichNames, wordsAcross } from './across.js';
import type { NamesAcross } from './across.js';
import { cellOf } from './across-parts.js';
import type { ReadByFigure } from './by-figure.js';
import { headingUnder, isOverParties, knownHeading, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import { BOOK_KIND_SPECS, bookField } from './kinds.js';
import { withPlanned } from './planned.js';
import { asSaved } from './read-table.js';
import { recognizeTable } from './recognize-table.js';
import { noRecordsReason } from './recognize.js';
import type { SheetContext } from './recognize.js';
import { REASONS, isTotalName, rowText } from './rows.js';
import { counted, say } from './say.js';
import { IDENTITY } from './sections.js';
import { isSecurity } from './securities.js';
import { titlesOf } from './sheet-facts.js';
import { mergedRanges } from './table.js';
import type { GridTable, Place, TableColumn } from './table.js';
import { laidOut } from './turn.js';
import type { Laid, Placed } from './turn.js';
import { isValue } from './unfold.js';
import { notRead } from './wide.js';

/*
 * A sheet with a column for each investment and a row for each thing known of it, turned as Excel
 * turns it with Transpose (decision 0041, D51): every label is the heading of a column, and every
 * name begins a row. From there on it is read like any other list, and each cell is still called
 * what it is on the sheet. The unit in the corner is said of all its amounts.
 */

/** A row of the sheet that says something of each name. */
interface Fact {
  row: number;
  heading: Heading;
}

/** How many names are said; the rest are counted. */
const NAMES_SAID = 2;
const NO_LABEL = 'It has no label, so nothing says what it gives.';

class Side {
  /** The column of the labels, and the row of the names. */
  private readonly label: number;
  private readonly at: number;
  private readonly names: NamesAcross['names'];
  private readonly party: NamesAcross['party'];
  /** The first and the last row that says something of the names. */
  private readonly first: number;
  private readonly last: number;
  private readonly facts: Fact[] = [];
  private readonly skipped = new Map<number, string>();
  /** Cells that a merged one covers, by row and column: the cell the words stand in. */
  private readonly covered = new Map<string, Place>();

  constructor(
    private readonly table: GridTable,
    private readonly across: readonly NamesAcross[],
    { row, label, names, party }: NamesAcross,
    private readonly context: SheetContext,
  ) {
    [this.at, this.label, this.names, this.party] = [row, label, names, party];
    this.cover();
    this.first = this.firstRow();
    this.last = this.lastRow();
    this.sortRows();
  }

  private cover(): void {
    for (const { top, bottom, left, right } of mergedRanges(this.table.grid)) {
      if (left <= this.label) continue;
      for (let row = top; row <= bottom; row += 1)
        for (let column = left; column <= right; column += 1)
          this.covered.set(`${row} ${column}`, { row: top, column: left });
    }
  }

  private placeOf(row: number, column: number): Place {
    return this.covered.get(`${row} ${column}`) ?? { row, column };
  }
  private textAt(row: number, column: number): string {
    return cellOf(this.table, row, { index: column })?.text.trim() ?? '';
  }
  /** How many names a row says something of. */
  private filled(row: number): number {
    return this.names.filter(({ column }) => {
      const place = this.placeOf(row, column);
      return this.textAt(place.row, place.column) !== '';
    }).length;
  }

  /** What stands right over the names and says something of more than one of them belongs to them. */
  private firstRow(): number {
    let row = Math.min(...this.across.map((one) => one.row));
    while (row > this.table.top && this.filled(row - 1) > 1) row -= 1;
    return row;
  }

  /** Under an empty line only a label that is known goes on with them. */
  private lastRow(): number {
    let last = this.at;
    let isApart = false;
    for (let row = this.at + 1; row < this.table.end; row += 1) {
      if (rowText(this.table.grid.rows[row] ?? []) === '') isApart = true;
      const isKnown = knownHeading(readHeading(this.textAt(row, this.label))) !== null;
      if (this.filled(row) > 0 && (!isApart || (isKnown && this.filled(row) > 1))) {
        last = row;
        isApart = false;
      }
    }
    return last;
  }

  /** The rows with a label and something of a name, and why the others are none. */
  private sortRows(): void {
    const leftOut = new Set((this.context.choice?.leaveOut ?? []).map((row) => row - 1));
    const keys = new Map<string, number>();
    const labels: { row: number; text: string; section: string }[] = [];
    let section = '';
    for (let row = this.first; row <= this.last; row += 1) {
      const text = this.textAt(row, this.label);
      if (row === this.at) continue;
      if (rowText(this.table.grid.rows[row] ?? []) === '') this.skipped.set(row, REASONS.empty);
      else if (leftOut.has(row)) this.skipped.set(row, REASONS.leftOut);
      else if (text === '') this.skipped.set(row, NO_LABEL);
      else if (this.filled(row) === 0) {
        section = text;
        this.skipped.set(row, REASONS.nobody);
      } else {
        const { key } = readHeading(text);
        keys.set(key, (keys.get(key) ?? 0) + 1);
        labels.push({ row, text, section });
      }
    }
    // A label that stands twice is told apart by the words over its rows: "At entry", "Today".
    for (const { row, text, section: over } of labels) {
      const heading = readHeading(text);
      const isAgain = (keys.get(heading.key) ?? 0) > 1;
      this.facts.push({ row, heading: isAgain ? headingUnder(over, heading) : heading });
    }
  }

  /** Whether each column of figures has a name of its own over it, or is their total. */
  isClear(): boolean {
    const { grid } = this.table;
    const named = new Set(this.names.map(({ column }) => column));
    return this.facts.every(({ row }) =>
      (grid.rows[row] ?? []).every(
        (cell, column) =>
          column <= this.label || !isValue(cell) || named.has(column) || this.isTotal(column),
      ),
    );
  }

  private isTotal(column: number): boolean {
    return isTotalName(this.textAt(this.at, column));
  }

  /** The heading of the names, where the words before them are one: "Company", "Investment". */
  private headingOfNames(): Heading | null {
    const heading = readHeading(this.textAt(this.at, this.label));
    if (isOverParties(heading)) return heading;
    return this.names.every(({ name }) => isSecurity(name)) ? readHeading('Security') : null;
  }

  private columns(): TableColumn[] {
    const { at, label, facts } = this;
    const own = this.headingOfNames();
    const corner = cellReference({ row: at, column: label });
    return [
      {
        index: 0,
        letter: corner,
        heading: own ?? readHeading(''),
        cell: corner,
        place: own === null ? 'the name over each column' : `row ${at + 1}`,
      },
      ...facts.map(({ row, heading }, i): TableColumn => {
        const cell = cellReference({ row, column: label });
        return { index: i + 1, letter: cell, heading, cell, place: `row ${row + 1}` };
      }),
    ];
  }

  private rows(): Laid[] {
    return this.names.map(({ column, name }): Laid => {
      const placed = (row: number): Placed => ({ at: this.placeOf(row, column) });
      return {
        row: this.at,
        cells: new Map<number, Placed>([
          [0, { at: { row: this.at, column }, cell: { text: name, kind: 'text', percent: false } }],
          ...this.facts.map(({ row }, i) => [i + 1, placed(row)] as const),
        ]),
      };
    });
  }

  /** The sheet with its headings where its facts begin, so that what stands over them is said of them all. */
  private around(): GridTable {
    const { table, first, at, label } = this;
    const isTitle =
      this.textAt(at, label) !== '' && !isOverParties(readHeading(this.textAt(at, label)));
    return {
      ...table,
      headerTop: first,
      header: first,
      ...(isTitle ? { corner: { row: at, column: label } } : { corner: undefined }),
      aside: undefined,
    };
  }

  read(): ReadByFigure {
    const { table, context } = this;
    const laid = laidOut(table, this.columns(), this.rows());
    const own = this.around();
    const asked = { ...context, titles: titlesOf(own) };
    const found = withPlanned(laid, recognizeTable(laid, asked));
    const { kind } = found;
    if (kind === null || !found.use)
      return { recognition: { ...found, use: false, columns: [] }, turned: null };
    const isTold = context.kind !== undefined;
    const [names, ...others] = found.columns;
    // The class says which security a column is of, and the title of which company.
    const naming = [...IDENTITY[kind], 'securityClass'];
    const areParts = names?.part === 'own';
    // Nothing but classes, and no cost of ours: these are of the whole company, whoever has them.
    const areOfAll = names?.part === 'mixed' && this.names.every(({ name }) => isSecurity(name));
    const isNamed =
      areParts || (!areOfAll && found.columns.some(({ field }) => naming.includes(field ?? '')));
    if (!isNamed && !isTold)
      return { recognition: notRead(table, null, this.ofAWhole()), turned: null };
    if (!others.some(({ field }) => field !== null) && !isTold)
      return { recognition: notRead(table, null, this.unknown()), turned: null };
    const of = bookField(kind, names?.field ?? '')?.party;
    return {
      recognition: {
        ...found,
        notes: [
          this.layout(areParts ? 'security' : nounOf(kind, of)),
          ...this.totals(),
          ...(found.notes ?? []),
        ],
      },
      turned: {
        around: own,
        table: laid,
        facts: (around) => around,
        entry: (sheet) => this.entryOf(sheet, own),
      },
    };
  }

  /** The names as a sentence gives them: the first ones, and how many more. */
  private listOfNames(): string {
    return whichNames(this.names, NAMES_SAID);
  }
  private firstName(): string {
    const { at, names, label } = this;
    return cellReference({ row: at, column: names[0]?.column ?? label });
  }

  private layout(of: string): BookFinding {
    return say(
      'by_column',
      'note',
      `It has a column for each ${of} (${this.listOfNames()}), and is read as if each of them were a row, with the words in column ${columnLetters(this.label)} as the headings.`,
      null,
      this.firstName(),
    );
  }

  private unknown(): BookFinding {
    return say(
      'not_recognized',
      'warning',
      `It has a column for each of ${this.listOfNames()}, and none of the words in column ${columnLetters(this.label)} is a figure or a date that is kept, so nothing on it is read.`,
      null,
      this.firstName(),
    );
  }

  /** What is said where the names are not of investments, and nothing under them says which those are. */
  private ofAWhole(): BookFinding {
    return say(
      'by_party',
      'warning',
      `It gives the figures of each ${this.party ?? 'name'} as a whole (${this.listOfNames()}), and the portal adds those up from the investments, so nothing on it is read.`,
      null,
      this.firstName(),
    );
  }

  /** The columns that add up the others. */
  private totals(): BookFinding[] {
    const row = this.table.grid.rows[this.at] ?? [];
    return row.flatMap(({ text }, column) =>
      column > this.label && this.isTotal(column)
        ? say(
            'column_left_out',
            'note',
            `Column ${columnLetters(column)}, "${text.trim()}", is not read: it adds up the columns of the others.`,
            null,
            cellReference({ row: this.at, column }),
          )
        : [],
    );
  }

  private entryOf(sheet: BookSheet, own: GridTable): BookSheet {
    const { grid, top } = this.table;
    const out = new Map<number, BookSheet['skipped'][number]>();
    const skip = (row: number, reason: string): void => {
      const text = rowText(grid.rows[row] ?? []);
      out.set(row, { row: row + 1, reason: text === '' ? REASONS.empty : reason, text });
    };
    for (let row = top; row < this.first; row += 1) skip(row, REASONS.title);
    for (const [row, reason] of this.skipped) skip(row, reason);
    const under = this.under();
    for (const { row } of under) skip(row, REASONS.note);
    const lost = under.filter(({ isMore }) => isMore);
    return {
      ...sheet,
      headerRow: null,
      skipped: [...out.values(), ...sheet.skipped].sort((a, b) => a.row - b.row),
      findings: [
        ...asSaved(own),
        ...sheet.findings,
        ...(lost.length === 0
          ? []
          : [
              say(
                'rest_unread',
                'warning',
                `What stands under the figures is not read: ${counted(lost.length, 'row')} from row ${(lost[0]?.row ?? 0) + 1} on.`,
              ),
            ]),
      ],
    };
  }

  /** The rows under what is read, and whether one says more than a note does. */
  private under(): { row: number; isMore: boolean }[] {
    const { grid, end } = this.table;
    const rows: { row: number; isMore: boolean }[] = [];
    for (let row = this.last + 1; row < end; row += 1) {
      const filled = (grid.rows[row] ?? []).filter(({ kind }) => kind !== 'empty').length;
      if (filled > 0) rows.push({ row, isMore: filled > 1 });
    }
    return rows;
  }
}

/** What the columns are of, as a sentence says it. */
function nounOf(kind: BookKind, party: BookParty | undefined): string {
  if (party === 'company') return kind === 'company' ? 'company' : 'investment';
  if (party !== undefined && party !== kind) return party;
  return BOOK_KIND_SPECS[kind].label.toLowerCase();
}

/**
 * The tables of a sheet, where the rows of one on its side are not taken for the headings of
 * another: "Dividend | None | 8%" has a label that is known, and no other word of a heading.
 */
export function withWholeSides(tables: readonly GridTable[]): readonly GridTable[] {
  const whole: GridTable[] = [];
  let side: { of: GridTable; names: NamesAcross } | null = null;
  for (const table of tables) {
    const { grid, headerTop, header } = table;
    const isFact = (row: number): boolean => {
      const textAt = (column: number): string => grid.rows[row]?.[column]?.text.trim() ?? '';
      const words = (side?.names.names ?? []).map(({ column }) => textAt(column)).filter(Boolean);
      const known = words.filter((word) => knownHeading(readHeading(word)) !== null);
      // Headings are of several things, and a word that is one can be said of several names.
      const isOfOne = new Set(known).size < 2 && (known.length < words.length || known.length > 1);
      return textAt(side?.names.label ?? -1) !== '' && isOfOne;
    };
    const last = whole.at(-1);
    if (last !== undefined && side?.of.grid === grid && isFact(headerTop) && isFact(header)) {
      whole[whole.length - 1] = { ...last, end: table.end };
      continue;
    }
    const names = ofNames(namesAcross(grid, { top: table.top, end: grid.rows.length }, true));
    side = names === undefined ? null : { of: table, names };
    whole.push(table);
  }
  return whole;
}

/** Whether the words before the rows under a row of words are mostly those of figures. */
function hasFigureOnEachRow({ grid, end }: GridTable, { row, label }: NamesAcross): boolean {
  const labels = grid.rows
    .slice(row + 1, end)
    .map((cells) => cells[label]?.text.trim() ?? '')
    .filter(Boolean);
  const known = labels.filter((text) => knownHeading(readHeading(text)) !== null);
  return known.length * 2 >= labels.length && known.length > 0;
}

/**
 * Reads a sheet on its side as if it were turned, where every column of figures has a name of its
 * own over it. Else the words say how a person turns it. Null where it is laid out another way.
 */
export function readOnItsSide(table: GridTable, context: SheetContext): ReadByFigure | null {
  // One that checks the others is known by its name.
  if (context.kind === undefined && noRecordsReason(table.grid.name, context.alone) !== null)
    return null;
  const across = namesAcross(table.grid, table, true);
  const own = ofNames(across);
  const words = own ?? wordsAcross(table.grid, table);
  if (words === null) return null;
  // Words that only stand where names do are some where each row under them gives a figure.
  const isSure = namesAcross(table.grid, table).length > 0;
  if (!isSure && !hasFigureOnEachRow(table, words)) return null;
  if (own === undefined)
    return context.kind === undefined
      ? { recognition: notRead(table, null, ofNoNames(words)), turned: null }
      : null;
  const side = new Side(table, across, own, context);
  return side.isClear()
    ? side.read()
    : { recognition: notRead(table, context.kind ?? null, onItsSide(across)), turned: null };
}
