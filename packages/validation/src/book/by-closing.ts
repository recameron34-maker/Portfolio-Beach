import { D } from '@pb/calc';
import type { BookFinding } from '@pb/contracts';
import {
  A_TOTAL,
  apartFrom,
  cellOf,
  isCheck,
  isSum,
  isTotal,
  sortLabelled,
} from './across-parts.js';
import type { Labelled, Row } from './across-parts.js';
import type { ReadByFigure } from './by-figure.js';
import { isClientLike } from './client-names.js';
import { columnWords } from './columns.js';
import { contentsOf, isOurs, mostAre } from './contents.js';
import type { Contents } from './contents.js';
import { figureAround, isOnlyDay, wordsAround } from './figures.js';
import { fieldsOfHeading, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import { amountIn } from './ledger-form.js';
import type { FileNames } from './names.js';
import { oneDay } from './heading-text.js';
import { wordSet } from './plan-words.js';
import { withPlanned } from './planned.js';
import { cellsHeld, whyLeftOut } from './read-table.js';
import type { BookCell } from './reading.js';
import { recognizeTable } from './recognize-table.js';
import type { SheetContext } from './recognize.js';
import { columnsRead, REASONS } from './rows.js';
import { listed, say, spans, upper } from './say.js';
import { entryOfSheet } from './sheet-entry.js';
import { isAhead } from './still-to-come.js';
import { cellAt } from './table.js';
import type { GridTable, Place, TableColumn } from './table.js';
import { laidOut } from './turn.js';
import type { Laid, Placed } from './turn.js';
import { isValue } from './unfold.js';
import { dateParts } from './values.js';
import { partyUnder } from './whose.js';
import { unread } from './wide.js';

/*
 * What each client committed at each closing of a vehicle, with a column for each closing (decision
 * 0041, D51). Every filled cell is a commitment of its client on the day of the closing over it.
 * What a client committed in all adds those up, so it is not read beside them. A closing that is
 * still to come has been signed by nobody, and what stands under it is not read.
 */

/** Which closing one is, by its number; the last of them goes by how many there are. */
const WHICH: ReadonlyMap<string, number | null> = new Map<string, number | null>([
  ...['first|1st|1|i|initial', 'second|2nd|2|ii', 'third|3rd|3|iii', 'fourth|4th|4|iv'].flatMap(
    (words, i) => words.split('|').map((word): [string, number] => [word, i + 1]),
  ),
  ...['fifth|5th|5|v', 'sixth|6th|6|vi', 'seventh|7th|7|vii', 'eighth|8th|8|viii'].flatMap(
    (words, i) => words.split('|').map((word): [string, number] => [word, i + 5]),
  ),
  ...['final', 'last', 'interim', 'subsequent'].map((word): [string, null] => [word, null]),
]);
const [CLOSING = ''] = wordSet('closing');
/** What stands beside it over an amount: "Commitments at first closing", "Closing no. 2". */
const BESIDE = wordSet('number commitment committed amount signed new at in of the and');
const TO_COME = wordSet(
  'expected exp anticipated planned target projected estimated est proposed future next upcoming ' +
    'forecast tbc tbd open',
);

/** A column of what was committed at one closing. */
interface Closing {
  column: TableColumn;
  heading: Heading;
  number: number | null;
  /** The cell with its day, where one has it. */
  day: Placed | null;
  /** It has not been held yet. */
  isAhead: boolean;
}

/** Which closing a heading is over; null where it is over something else. */
function closingOver({ core }: Heading): { number: number | null; isAhead: boolean } | null {
  const words = core.split(' ').filter((word) => word !== '');
  if (!words.includes(CLOSING)) return null;
  const which = words.filter((word) => WHICH.has(word));
  const rest = words.filter((word) => word !== CLOSING && !WHICH.has(word));
  const ahead = rest.filter((word) => TO_COME.has(word));
  if (which.length === 0 || rest.some((word) => !BESIDE.has(word) && !TO_COME.has(word)))
    return null;
  const numbers = which.flatMap((word) => WHICH.get(word) ?? []);
  // "Second and final closing" is the second.
  if (numbers.length > 1) return null;
  return { number: numbers[0] ?? null, isAhead: ahead.length > 0 };
}

const EMPTY: BookCell = { text: '', kind: 'empty', percent: false };
const NUMBERS = 'the closings';
const DAYS = 'the days of the closings';
const FIGURES = 'what was committed';
/** How far under the headings a row with the day of each closing stands. */
const NEAR = 3;

const IS_AHEAD = 'it is of a closing still to come, and what is expected of one is not on record';
const ADDS_UP = 'it adds up the columns of the closings';
const NO_DAYS =
  'No day stands with the closings, and a client commitment that is not on record yet needs one. Write the day of each closing in the row under its name and add the file again, or give the day here if it is the same for them all.';
/** Money that is paid when a closing is held, or comes of it, and is no commitment made there. */
const IS_PAID =
  /\b(?:equali[sz]\w*|true[- ]?ups?|catch[- ]?up|interest|fees?|expenses?|costs?|pay(?:s|ments?|able)?|paid|call(?:s|ed)?|drawn|drawdowns?|contribut\w*|refund\w*|rebates?|due|receiv\w*|wires?|distribut\w*|transfers?|proceeds|navs?|values?|balances?|units?|shares?)\b/i;

class Closings {
  private readonly contents: ReadonlyMap<number, Contents>;
  private closings: Closing[] = [];
  /** The columns that add the closings up or give the share of each client. */
  private readonly left = new Map<TableColumn, string>();
  /** The columns that say something of a client, with the heading each goes by. */
  private readonly own = new Map<TableColumn, TableColumn>();
  /** The row with the day of each closing, where it stands under the headings. */
  private days: number | null = null;
  private readonly rows = new Map<number, Row>();

  constructor(
    private readonly table: GridTable,
    private readonly context: SheetContext,
    private readonly file: FileNames,
  ) {
    this.contents = contentsOf(table);
  }

  private at(row: number, column: TableColumn): BookCell | undefined {
    return cellOf(this.table, row, column);
  }

  private hasFigures({ index }: TableColumn): boolean {
    const { filled = 0, numbers = 0, dates = 0 } = this.contents.get(index) ?? {};
    // The day of a closing can stand over its figures.
    return numbers > 0 && (numbers + Math.min(dates, 1)) * 2 > filled;
  }

  /** The columns that are closings: by their names, or by their days where a column adds them up. */
  private find(): boolean {
    const { table } = this;
    const { today } = this.context;
    const columns = table.columns.filter((column) => this.hasFigures(column));
    const named = columns.flatMap((column): Closing[] => {
      const { heading } = column;
      const closing = closingOver(heading);
      return closing === null ? [] : [{ column, heading, day: null, ...closing }];
    });
    const dated = columns.flatMap((column): Closing[] => {
      const { heading } = column;
      const isDay = isOnlyDay(heading) && heading.spans !== true;
      return isDay ? [{ column, heading, day: null, number: null, isAhead: false }] : [];
    });
    this.closings = named.length > 0 ? named : dated;
    if (this.closings.length < 2) return false;
    this.takeDays();
    this.closings = this.closings.map((one) => {
      const text = one.day?.cell?.text ?? '';
      const parts = dateParts(text);
      const day = parts === null ? null : oneDay(parts);
      return { ...one, isAhead: one.isAhead || isAhead(day, today) };
    });
    this.takeNumbers();
    const sums = this.takeOthers(columns);
    if (sums === 0 && this.areToDate()) return false;
    // A figure on each of several days is what there was on it, unless they are added up.
    return named.length > 0 || sums > 0;
  }

  /** The day of each closing: in its heading, or in a row of days right under the headings. */
  private takeDays(): void {
    const { table, closings } = this;
    const placed = closings.map((one): Closing => {
      const { period, spans } = one.heading;
      if (period === null || spans === true) return one;
      const at = { row: table.header, column: one.column.index };
      return { ...one, day: { at, cell: { text: period, kind: 'date', percent: false } } };
    });
    if (placed.some(({ day }) => day !== null)) {
      this.closings = placed;
      return;
    }
    for (let row = table.header + 1; row < Math.min(table.header + 1 + NEAR, table.end); row += 1) {
      const cells = closings.map(({ column }) => this.at(row, column));
      if (cells.some((cell) => amountIn(cell) !== null && dateParts(cell?.text ?? '') === null))
        return;
      if (!cells.some((cell) => dateParts(cell?.text ?? '') !== null)) continue;
      this.days = row;
      this.rows.set(row, { is: 'left', reason: 'It gives the day of each closing.' });
      this.closings = closings.map((one, i) => {
        const cell = cells[i] ?? EMPTY;
        const isDay = dateParts(cell.text) !== null;
        const said = closingOver(readHeading(`${CLOSING} 1 ${cell.text}`));
        const at = { row, column: one.column.index };
        return {
          ...one,
          day: isDay ? { at, cell } : null,
          isAhead: one.isAhead || said?.isAhead === true,
        };
      });
      return;
    }
  }

  /** Numbers the last closing, where the others are numbered in the order they stand in. */
  private takeNumbers(): void {
    const { closings } = this;
    const areInOrder = closings.every(({ number }, i) => number === null || number === i + 1);
    const isLast = closings.filter(({ number }) => number === null).length === 1;
    if (!areInOrder || !isLast || closings.at(-1)?.number !== null) return;
    this.closings = closings.map((one, i) => ({ ...one, number: i + 1 }));
  }

  /**
   * Whether the amounts can be what each client had committed in all by each closing: none falls,
   * and none is missing after the first. Read one by one they would be counted again and again, and
   * without a column that adds them up nothing says that they are not.
   */
  private areToDate(): boolean {
    const held = this.closings.filter((one) => !one.isAhead);
    let again = 0;
    for (let row = this.table.header + 1; row < this.table.end; row += 1) {
      if (this.rows.has(row)) continue;
      const amounts = held.map(({ column }) => D(amountIn(this.at(row, column)) ?? '0'));
      const own = amounts.slice(amounts.findIndex((amount) => !amount.isZero()));
      if (own.every((amount) => amount.isZero())) continue;
      if (own.some((amount, i) => i > 0 && amount.lt(own[i - 1] ?? '0'))) return false;
      again += own.length - 1;
    }
    return again > 0;
  }

  /** Sorts the other columns: what adds the closings up, a share of it, and what is said of a client. */
  private takeOthers(columns: readonly TableColumn[]): number {
    const { closings, table } = this;
    let sums = 0;
    for (const column of table.columns) {
      if (closings.some((one) => one.column === column)) continue;
      const words = column.heading.text;
      if (!columns.includes(column)) {
        this.own.set(column, column);
        continue;
      }
      const isSaid = isSum(words) || A_TOTAL.test(words);
      if (this.addsUp(column)) {
        sums += 1;
        this.left.set(column, ADDS_UP);
      } else if (isSaid)
        this.left.set(column, 'it is a total, and the closings give what it is of');
      else if (isCheck(words)) this.left.set(column, 'it is a check of the others');
      else if (column.heading.percent || this.areShares(column))
        this.left.set(column, 'it is a share, which is worked out');
      else this.own.set(column, column);
    }
    return sums;
  }

  /** Whether a column is what the closings of each row add up to, with the ones to come or without. */
  private addsUp(column: TableColumn): boolean {
    const isSumOf = (closings: readonly Closing[]): boolean => {
      let compared = 0;
      for (let row = this.table.header + 1; row < this.table.end; row += 1) {
        const said = apartFrom(
          this.at(row, column),
          closings.map((one) => this.at(row, one.column)),
        );
        if (said === null) continue;
        if (said.isApart) return false;
        compared += 1;
      }
      return compared > 1;
    };
    return isSumOf(this.closings) || isSumOf(this.closings.filter((one) => !one.isAhead));
  }

  private areShares(column: TableColumn): boolean {
    let [shares, filled] = [0, 0];
    for (let row = this.table.header + 1; row < this.table.end; row += 1) {
      const cell = this.at(row, column);
      if (!isValue(cell)) continue;
      filled += 1;
      if (cell?.percent === true || cell?.text.trim().endsWith('%') === true) shares += 1;
    }
    return filled > 0 && shares * 2 > filled;
  }

  /** Whether the rows are clients: by the heading over their names, or by the names. */
  private areClients(): boolean {
    const { file, own, table, closings } = this;
    const [first] = own.keys();
    if (first === undefined || first.index > (closings[0]?.column.index ?? 0)) return false;
    const texts = new Set<string>();
    for (let row = table.header + 1; row < table.end; row += 1) {
      const cell = this.at(row, first);
      const text = cell?.text.trim() ?? '';
      if (row !== this.days && isValue(cell) && !isTotal(text)) texts.add(text);
    }
    const isClient = (name: string): boolean => isClientLike(name) || file.has('client', name);
    if (partyUnder(first.heading, texts, file) === 'client') return !mostAre(texts, isOurs);
    // A label for the row of days is over the names as well: "Date".
    const isLabel = first.heading.text === '' || this.days === null || isOnlyLabel(first.heading);
    if (!isLabel || !mostAre(texts, isClient)) return false;
    own.set(first, { ...first, heading: { ...readHeading('Client'), text: first.heading.text } });
    return table.columns.includes(first);
  }

  /** Whether some words around the table say that its figures are something else than commitments. */
  private areOthers(): boolean {
    const { table, context } = this;
    const words = wordsAround(table, context.fileName, context.only);
    if (words.some(({ text }) => IS_PAID.test(text))) return true;
    const found = figureAround(words)?.named;
    if (found === undefined) return false;
    if (found.is === 'moved') return found.what !== 'commitments';
    if (found.is === 'left out') return true;
    const [field] = fieldsOfHeading('client_commitment', found.heading);
    return field?.field !== 'committed';
  }

  private label(row: number): string {
    const first = [...this.own.keys()].find((column) => isValue(this.at(row, column)));
    return first === undefined ? '' : (this.at(row, first)?.text.trim() ?? '');
  }

  private sortRows(): void {
    const { table, context, closings, own } = this;
    const settled = new Map(this.rows);
    for (const row of table.repeats) settled.set(row, { is: 'left', reason: REASONS.repeat });
    for (const row of context.choice?.leaveOut ?? [])
      settled.set(row - 1, { is: 'left', reason: REASONS.leftOut });
    const labelled: Labelled = {
      table,
      end: table.end,
      label: (row) => this.label(row),
      wordsOf: (row) => [...own.keys()].filter((column) => isValue(this.at(row, column))).length,
      cells: (row) => closings.map(({ column }) => this.at(row, column)),
    };
    for (const [row, one] of sortLabelled(labelled, settled, isNothing)) this.rows.set(row, one);
  }

  /** The table that is put together: a row for each client and each closing it signed at. */
  private together(): { table: GridTable; figures: TableColumn } {
    const { table, closings, context } = this;
    const width = Math.max(...table.columns.map(({ index }) => index)) + 1;
    const cell = closings[0]?.column.cell ?? '';
    const made = (index: number, letter: string, heading: string, place: string): TableColumn => ({
      index,
      letter,
      heading: readHeading(heading),
      cell,
      place,
      isMadeUp: true,
    });
    const numbers = made(width, NUMBERS, 'Closing number', 'the closings');
    const days = made(width + 1, DAYS, 'Commitment date', 'the days of the closings');
    const units = closings.map(({ heading }) => heading);
    const { unit = null, currency = null } = units[0] ?? {};
    const as = made(width + 2, FIGURES, 'Commitment', 'the figures under each closing');
    const figures = { ...as, heading: { ...as.heading, unit, currency } };
    const all = [
      ...this.own.values(),
      ...(closings.some(({ number }) => number !== null) ? [numbers] : []),
      days,
      figures,
    ];
    const rows: Laid[] = [];
    for (const { column, number, day, isAhead: isOpen } of closings) {
      if (isOpen || context.given?.[column.letter] === null) continue;
      const over: Place = { row: table.header, column: column.index };
      for (const [row, { is }] of [...this.rows].sort(([a], [b]) => a - b)) {
        if (is === 'left' || (is === 'record' && isNothing(this.at(row, column)))) continue;
        const cells = new Map<number, Placed>(
          [...this.own.keys()].map(({ index }) => [index, { at: { row, column: index } }]),
        );
        if (is === 'record') {
          if (number !== null)
            cells.set(numbers.index, {
              at: over,
              cell: { text: String(number), kind: 'number', percent: false },
            });
          if (day !== null) cells.set(days.index, day);
        }
        cells.set(figures.index, { at: { row, column: column.index } });
        rows.push({ row, cells, under: columnWords(column) });
      }
    }
    return { table: laidOut(table, all, rows), figures };
  }

  /** Why nothing is read of a column, with the cells it holds. */
  private notRead(uses: ReturnType<typeof columnsRead>): BookFinding[] {
    const { table, context, closings, left, own } = this;
    return table.columns.flatMap((column) => {
      const held = cellsHeld(table, column);
      const why = left.get(column);
      if (why !== undefined) return [whyLeftOut(unread(column, why), held)];
      const closing = closings.find((one) => one.column === column);
      if (closing?.isAhead === true) return [whyLeftOut(unread(column, IS_AHEAD), held)];
      if (closing !== undefined)
        return context.given?.[column.letter] === null
          ? [whyLeftOut(unread(column, 'you left it out'), held)]
          : [];
      const use = uses.find((one) => one.column === own.get(column));
      return use?.field === null ? [whyLeftOut(use, held)] : [];
    });
  }

  /** The totals of clients that are not what the closings add up to. */
  private apart(): BookFinding[] {
    const { table, closings, left } = this;
    return [...left].flatMap(([column, why]): BookFinding[] => {
      if (why === ADDS_UP || column.heading.percent || this.areShares(column)) return [];
      const rows = [...this.rows].flatMap(([row, { is }]) => {
        const said =
          is === 'record'
            ? apartFrom(
                this.at(row, column),
                closings.map((one) => this.at(row, one.column)),
              )
            : null;
        return said?.isApart === true ? [{ row, ...said }] : [];
      });
      const [first] = rows;
      if (first === undefined) return [];
      const where = `row${rows.length > 1 ? 's' : ''} ${spans(rows.map(({ row }) => row + 1))}`;
      return [
        say(
          'total_disagrees',
          'warning',
          `${upper(columnWords(column))} is not the sum of the closings in ${where}: it states ${first.stated} ${rows.length > 1 ? `in row ${first.row + 1}` : 'there'}, and they add up to ${first.sum}. Check that no closing is missing.`,
          null,
          cellAt(table, first.row, column.index),
        ),
      ];
    });
  }

  run(): ReadByFigure | null {
    const { table, context } = this;
    const { kind, given = {} } = context;
    if (kind !== undefined && kind !== 'client_commitment') return null;
    if (!this.find() || this.areOthers() || !this.areClients()) return null;
    const { closings } = this;
    // A person who gives a closing or its total a field of their own wants the row as a whole.
    const isTaken = [...closings.map(({ column }) => column), ...this.left.keys()].some(
      ({ letter }) => typeof given[letter] === 'string' && given[letter] !== 'committed',
    );
    const units = new Set(closings.map(({ heading: { unit, currency } }) => `${unit} ${currency}`));
    if (isTaken || units.size > 1 || closings.every((one) => one.isAhead)) return null;
    this.sortRows();
    const { table: together, figures } = this.together();
    const own = Object.fromEntries(
      Object.entries(given).filter(([letter]) =>
        [...this.own.keys()].some((column) => column.letter === letter),
      ),
    );
    const found = withPlanned(
      together,
      recognizeTable(together, { ...context, given: own }),
      table,
    );
    const read = found.columns.find(({ column }) => column === figures);
    if (!found.use || found.kind !== 'client_commitment' || read?.field !== 'committed')
      return null;
    const uses = columnsRead(found.columns);
    const held = closings.filter((one) => !one.isAhead);
    const which = held
      .slice(0, 3)
      .map(({ column: { letter, heading: one } }) => `${letter} "${one.text}"`);
    const shown =
      held.length > 3 ? `${which.join(', ')} and ${held.length - 3} more` : listed(which);
    const layout = say(
      'by_name',
      'note',
      `It has a column for each closing (${shown}): each client is read once for every closing it has a figure under${held.some(({ day }) => day !== null) ? ', on the day of that closing' : ''}.`,
      null,
      held[0]?.column.cell,
    );
    const left = [...this.rows].flatMap(([row, one]) =>
      one.is === 'left' ? [[row, one.reason] as const] : [],
    );
    return {
      recognition: {
        ...found,
        columns: uses,
        notes: [layout, ...this.notRead(uses), ...this.apart(), ...(found.notes ?? [])],
      },
      turned: {
        table: together,
        // Each closing was on a day of its own, so one day is not asked for as if it were of them all.
        facts: (around) =>
          held.length > 1 && held.every(({ day }) => day === null)
            ? { ...around, asks: { commitmentDate: NO_DAYS } }
            : around,
        entry: (sheet) =>
          entryOfSheet(sheet, {
            table,
            together,
            left,
            readAs: (column) => {
              const closing = closings.find((one) => one.column === column);
              if (closing === undefined) return this.own.get(column);
              return closing.isAhead || given[column.letter] === null ? undefined : figures;
            },
          }),
      },
    };
  }
}

/** Whether a heading is a label for a day and nothing else: "Date", "Closing date". */
const isOnlyLabel = (heading: Heading): boolean =>
  fieldsOfHeading('client_commitment', heading).some(({ field }) => field === 'commitmentDate');

/** A blank, a dash or a nought is no commitment. */
function isNothing(cell: BookCell | undefined): boolean {
  if (!isValue(cell)) return true;
  const amount = amountIn(cell);
  return amount !== null && /^[-(]?0*(?:\.0*)?\)?$/.test(amount);
}

/** Reads what clients committed at each closing, where a table has a column for each; null for any other. */
export const recognizeByClosing = (
  table: GridTable,
  context: SheetContext,
  file: FileNames,
): ReadByFigure | null => new Closings(table, context, file).run();
