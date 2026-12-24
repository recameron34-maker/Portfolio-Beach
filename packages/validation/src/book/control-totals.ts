import { D } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import type {
  BookKind,
  BookRow,
  BookScale,
  BookSheet,
  BookTotalGiven,
  BookValues,
} from '@pb/contracts';
import { normalizeName } from '../linking.js';
import { isMoney } from './columns.js';
import { countedBy } from './counted-by.js';
import { isSameCurrency } from './currencies.js';
import { BOOK_KIND_SPECS } from './kinds.js';
import { roundingLeft } from './rounding.js';
import { IDENTITY } from './sections.js';
import { numberParts } from './values.js';

/*
 * The control totals of a file (decision 0041, D23): how many rows each sheet has and what each of
 * its amount columns adds up to, as the rows were read, and what a person's own source says they
 * should be. A sum is split into what becomes of its rows, so that one that is left out or has a
 * problem is never missing from it. Nothing is added up that is no sum: two currencies are two
 * lines, and so are money paid in and money that came back.
 */

/**
 * What becomes of a row. The first three go into the book, or are in it. The last is given again
 * by a row that the record keeps as one with a row above it: the book holds it once.
 */
export const TOTAL_PARTS = ['new', 'changed', 'unchanged', 'problem', 'leftOut', 'again'] as const;
export type TotalPart = (typeof TOTAL_PARTS)[number];
const IN_BOOK: ReadonlySet<TotalPart> = new Set(['new', 'changed', 'unchanged']);
/** What a row of a sheet is counted as when its records do not all fare the same. */
const FIRST_OF: readonly TotalPart[] = [
  'problem',
  'leftOut',
  'changed',
  'new',
  'unchanged',
  'again',
];
/** What a row is told whose record keeps it as one with a row above it (`plan.ts`, `stated.ts`). */
const KEPT_AS_ONE: ReadonlySet<string> = new Set(['counts_once', 'same_record']);

/** The measure of a line that counts the rows. */
export const ROW_COUNT = 'rows';
/** How the rows of a sheet are parted, where that is asked for. */
export type TotalsCut = 'date' | 'vehicle';

/** Which rows a line is of. What is not there is not told apart; an empty text is for the rows that give none. */
export type TotalPlace = Omit<BookTotalGiven, 'given'>;

/** Where a total stands, without what else is said of it. */
export const placeOfTotal = ({
  sheet,
  measure,
  currency,
  type,
  date,
  vehicle,
}: Readonly<TotalPlace>): TotalPlace => ({
  sheet,
  measure,
  ...(currency === undefined ? {} : { currency }),
  ...(type === undefined ? {} : { type }),
  ...(date === undefined ? {} : { date }),
  ...(vehicle === undefined ? {} : { vehicle }),
});
/** One text for one line, whatever else is said of it. */
export const totalKey = (total: Readonly<TotalPlace>): string =>
  JSON.stringify(placeOfTotal(total));

export interface TotalLine {
  place: TotalPlace;
  /** All of it, what of it goes into the book, and by what becomes of its rows. */
  all: string;
  inBook: string;
  parts: Readonly<Record<TotalPart, string>>;
  /** Rows whose cell could not be read, so their amount is in no sum. */
  unread: readonly number[];
}

export interface SheetTotals {
  sheet: string;
  kind: BookKind;
  /** The day its figures are of, when all of them are of one. */
  day: string | null;
  /** The vehicle its rows are of, when all of them are of one. */
  vehicle: string | null;
  /** What its movements are, when all of them are of one type: then none of its lines says so. */
  type: string | null;
  whole: TotalLine[];
  /** One for each day, year or vehicle; the latest date first. */
  groups: { value: string; lines: TotalLine[] }[];
}

/** A record of the file, the left-out ones too. */
export interface CountedRow {
  sheet: string;
  row: number;
  kind: BookKind;
  part: TotalPart;
  values: BookValues;
  /** What it is of, in a few words. */
  title: string;
  /** Its vehicle: the name on record, and the one the file writes. */
  vehicles: readonly string[];
  /** Amounts whose cell could not be read. */
  unread: readonly string[];
  /** Its record keeps it as one with a row above it. */
  keptAsOne: boolean;
}

export interface ComparedTotal {
  given: BookTotalGiven;
  /** What was given as a figure; null when it is none. */
  value: string | null;
  inBook: string;
  all: string;
  /** What was given less what goes into the book. */
  apart: string;
  agrees: boolean;
  /** The currency written beside it, when that is not the one of its line: then the two are not compared. */
  givenIn?: string;
}

/**
 * What could explain a difference:
 * - other currency: the total is given in another one than its line;
 * - problem, left out: these rows hold all of it; part of it: they hold a part;
 * - given again: rows above these give the same, and the book holds it once;
 * - not read: the amount of these rows could not be read, so it is in no sum;
 * - added with: the other currencies of the sheet hold all of it, or its other types do;
 * - too many, too few: a row holds exactly the difference;
 * - elsewhere: a row counted on another line does, by its currency, its type, its day or its vehicle;
 * - digits: the amount with two digits changed places; sign: with a minus before it;
 * - double: half of the amount; too small, too large: the amount in another unit;
 * - given in, read in: one of the two is in thousands or millions; other sign: only the sign differs;
 * - nothing: no row is of that day, vehicle, type or currency;
 * - no record: rows of the sheet that are read as no record; for an amount, one that holds the
 *   difference, as the sheet's own total does when the source has it added in;
 * - twice here, twice there: one of the two is exactly twice the other;
 * - rounding: the sheet is in whole thousands or millions, and rounding them leaves as much;
 * - nines: it divides by nine, as a difference does that two digits leave.
 */
export interface TotalReason {
  because:
    | 'other currency'
    | 'problem'
    | 'left out'
    | 'part of it'
    | 'given again'
    | 'not read'
    | 'added with'
    | 'too many'
    | 'too few'
    | 'elsewhere'
    | 'digits'
    | 'sign'
    | 'double'
    | 'too small'
    | 'too large'
    | 'given in'
    | 'read in'
    | 'other sign'
    | 'nothing'
    | 'no record'
    | 'twice here'
    | 'twice there'
    | 'rounding'
    | 'nines';
  rows?: CountedRow[];
  /**
   * What the rows hold, where that is no more than a part of the difference; what a row that is no
   * record holds, which is all of it; or the most that rounding leaves.
   */
  amount?: string;
  /** What was added in with it: the currencies, or the types, by which the sheet parts the amount. */
  with?: string[];
  by?: 'currency' | 'type';
  times?: '1000' | '1000000';
  /** What the amount of the row would be. */
  to?: string;
  /** Rows of the sheet that are no records, by their number. */
  numbers?: number[];
}

/** What a file is to its totals: a reading of it, or the file as it was taken in. */
export interface CountedFile {
  sheets: readonly BookSheet[];
  rows: readonly Pick<
    BookRow,
    'sheet' | 'row' | 'kind' | 'title' | 'values' | 'links' | 'effect' | 'findings' | 'status'
  >[];
}

const ZERO = D('0');
const CENT = '0.01';
const UNITS = ['1000', '1000000'] as const;

/** The slips that change an amount by a multiple of itself: what each leaves as a difference. */
const SLIPS: readonly {
  because: 'sign' | 'double' | 'too small' | 'too large';
  leaves: string;
  times?: (typeof UNITS)[number];
}[] = [
  { because: 'sign', leaves: '-2' },
  { because: 'double', leaves: '-0.5' },
  { because: 'too small', leaves: '999', times: '1000' },
  { because: 'too large', leaves: '-0.999', times: '1000' },
  { because: 'too small', leaves: '999999', times: '1000000' },
  { because: 'too large', leaves: '-0.999999', times: '1000000' },
];

/**
 * A total as a person writes it, with the place of its last digit: "412m" says nothing below the
 * million. Null when it is no amount.
 */
export function readTotal(text: string): { value: string; step: string } | null {
  const parts = numberParts(text);
  const digits = parts?.point ?? parts?.comma ?? null;
  if (parts === null || digits === null || parts.suffix !== null) return null;
  const unit = parts.unit ?? '1';
  const point = digits.indexOf('.');
  const places = point < 0 ? 0 : digits.length - point - 1;
  return {
    value: D(digits).times(unit).toFixed(),
    step: D(unit).div(D('10').pow(places)).toFixed(),
  };
}

/** The currency written beside a total, when it is not the one of the line it is given for. */
function otherCurrency(text: string, { measure, currency = '' }: TotalPlace): string | undefined {
  const said = numberParts(text)?.currency ?? null;
  if (said === null || currency === '' || measure === ROW_COUNT) return undefined;
  return isSameCurrency(said, currency) ? undefined : said;
}

const nameOf = (kind: BookKind, values: BookValues): string =>
  IDENTITY[kind].flatMap((key) => values[key] ?? []).at(0) ?? '';

/** Every record of a file in the order of its sheets, the ones that are left out with the others. */
function countedRows({ sheets, rows }: CountedFile): CountedRow[] {
  return sheets.flatMap(({ name, kind, use, columns, skipped }): CountedRow[] => {
    if (!use || kind === null) return [];
    const read = rows.flatMap((row): CountedRow[] => {
      if (row.sheet !== name || row.kind !== kind) return [];
      const { values, links, findings } = row;
      const vehicle = values.vehicle ?? null;
      const onRecord = links.find(({ party }) => party === 'vehicle')?.recordName ?? null;
      return [
        {
          sheet: name,
          row: row.row,
          kind,
          part: row.status === 'rejected' ? 'leftOut' : row.effect,
          values,
          title: row.title === '' ? nameOf(kind, values) : row.title,
          vehicles: [onRecord, vehicle].filter((one) => one !== null),
          unread: findings.flatMap(({ field, cell, severity, code }) =>
            field === null || cell === null || severity === 'note' || code === 'missing'
              ? []
              : (values[field] ?? null) === null
                ? [field]
                : [],
          ),
          keptAsOne: findings.some(({ code }) => KEPT_AS_ONE.has(code)),
        },
      ];
    });
    const columnsRead = new Set(columns.map(({ field }) => field));
    const leftOut = skipped.flatMap(({ row, says = [] }) =>
      says.map((values): CountedRow => {
        const vehicles = [values.vehicle ?? null].filter((one) => one !== null);
        const title = nameOf(kind, values);
        // Of a row about a record behind a wall only that it is there is kept.
        const isBare = Object.keys(values).length === 0;
        const unread = isBare ? amountsOf(kind).filter((key) => columnsRead.has(key)) : [];
        return {
          sheet: name,
          row,
          kind,
          part: 'leftOut',
          values,
          title,
          vehicles,
          unread,
          keptAsOne: false,
        };
      }),
    );
    return [...read, ...leftOut];
  });
}

const amountsOf = (kind: BookKind): string[] =>
  BOOK_KIND_SPECS[kind].fields.filter(isMoney).map(({ key }) => key);
/** The currency of a row. What a client may commit, and what it is reported in, have a field of their own. */
const currencyOf = ({ values }: CountedRow): string =>
  values.currency ?? values.inCurrency ?? values.reportingCurrency ?? '';
const hasAmount = ({ kind, values }: CountedRow): boolean =>
  amountsOf(kind).some((key) => (values[key] ?? null) !== null);
const typeOf = ({ kind, values }: CountedRow): string => values[countedBy(kind).type ?? ''] ?? '';
const vehicleOf = ({ vehicles }: CountedRow): string => vehicles[0] ?? '';
function dateOf({ kind, values }: CountedRow): string {
  const { day, date } = countedBy(kind);
  if (day !== undefined) return values[day] ?? '';
  return (values[date ?? ''] ?? '').slice(0, 4);
}

const CUT_BY: Readonly<Record<TotalsCut, (row: CountedRow) => string>> = {
  date: dateOf,
  vehicle: vehicleOf,
};
/** What all of them say, or null where they say several things or nothing. */
const theOnly = (all: readonly string[]): string | null => {
  const [first = '', another] = distinct(all);
  return first === '' || another !== undefined ? null : first;
};
/** What all rows of a sheet are of is what the sheet is of: only several dates or vehicles part it. */
const ofOne = (rows: readonly CountedRow[], cut: TotalsCut): string | null =>
  theOnly(rows.map(CUT_BY[cut]));
/** A list of the vehicles themselves is parted by none: each of its rows is one. */
const isParted = (rows: readonly CountedRow[], cut: TotalsCut): boolean =>
  !(cut === 'vehicle' && rows[0]?.kind === 'vehicle') && distinct(rows.map(CUT_BY[cut])).length > 1;

const distinct = <T>(all: readonly T[]): T[] => [...new Set(all)];
function grouped<T, K>(all: readonly T[], by: (one: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const one of all) {
    const key = by(one);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [one]);
    else group.push(one);
  }
  return groups;
}
const sum = (figures: readonly DecimalValue[]): DecimalValue =>
  figures.reduce((so, figure) => so.plus(figure), ZERO);

/**
 * The places where two digits changed about leave a difference, the highest first: 0 is the units,
 * -2 the last cent. They leave nine times the gap between the two, at the place of the lower one,
 * so for most differences there is none, and no amount has to be tried.
 */
function placesChanged(size: DecimalValue, slack: DecimalValue): number[] {
  const most = size.plus(slack);
  const places: number[] = [];
  for (let place = -2, nine = D('0.09'); nine.lte(most); place += 1, nine = nine.times('10')) {
    const gap = [1, 2, 3, 4, 5, 6, 7, 8, 9].some((times) =>
      nine.times(String(times)).minus(size).abs().lte(slack),
    );
    if (gap) places.unshift(place);
  }
  return places;
}

/** An amount with the digit at a place and the one before it changed about; null where that is no other. */
function withDigitsChanged(amount: DecimalValue, place: number): DecimalValue | null {
  const signs = [...amount.abs().toFixed(2)];
  // The point stands between the units and the cents.
  const at = (of: number): number => signs.length - of - (of < 0 ? 3 : 4);
  const [upper, lower] = [signs[at(place + 1)], signs[at(place)]];
  if (upper === undefined || lower === undefined || upper === lower) return null;
  // An amount is not written with a nought first.
  if (at(place + 1) === 0 && lower === '0') return null;
  [signs[at(place + 1)], signs[at(place)]] = [lower, upper];
  return D(`${amount.isNegative() ? '-' : ''}${signs.join('')}`);
}

export class ControlTotals {
  private readonly rows: readonly CountedRow[];
  private readonly sheets: ReadonlyMap<string, readonly CountedRow[]>;
  private readonly amounts = new Map<CountedRow, Map<string, DecimalValue>>();
  /** Worked out once: a page asks for the same again with each total that is typed. */
  private readonly added = new Map<TotalsCut | 'whole', SheetTotals[]>();
  private readonly compared = new Map<string, ComparedTotal>();
  private readonly explained = new WeakMap<ComparedTotal, readonly TotalReason[]>();

  constructor(readonly file: CountedFile) {
    this.rows = countedRows(file);
    this.sheets = grouped(this.rows, ({ sheet }) => sheet);
  }

  /** The totals of every sheet with records, and of each part of one where that is asked for. */
  of(cut?: TotalsCut): readonly SheetTotals[] {
    const known = this.added.get(cut ?? 'whole');
    if (known !== undefined) return known;
    const added = this.addUp(cut);
    this.added.set(cut ?? 'whole', added);
    return added;
  }

  private addUp(cut: TotalsCut | undefined): SheetTotals[] {
    return [...this.sheets].flatMap(([sheet, rows]) => {
      const [first] = rows;
      if (first === undefined) return [];
      const { kind } = first;
      return {
        sheet,
        kind,
        day: countedBy(kind).day === undefined ? null : ofOne(rows, 'date'),
        vehicle: kind === 'vehicle' ? null : ofOne(rows, 'vehicle'),
        type: theOnly(rows.map(typeOf)),
        whole: this.linesOf(rows, {}),
        groups: this.cut(rows, cut),
      };
    });
  }

  /** Whether a cut tells rows of any sheet apart. */
  parts(cut: TotalsCut): boolean {
    return [...this.sheets.values()].some((rows) => isParted(rows, cut));
  }

  /** The first day and the last that the rows of a sheet are of, or null where they give none. */
  days(sheet: string): { first: string; last: string } | null {
    const days = (this.sheets.get(sheet) ?? []).flatMap(({ kind, values }) => {
      const { day, date } = countedBy(kind);
      return values[day ?? date ?? ''] ?? [];
    });
    days.sort();
    const [first, last] = [days.at(0), days.at(-1)];
    return first === undefined || last === undefined ? null : { first, last };
  }

  /** One line, also one that no sheet has rows for: then it is nothing. */
  at(place: TotalPlace): TotalLine {
    return this.line(this.rowsOf(place), place);
  }

  private cut(rows: readonly CountedRow[], cut: TotalsCut | undefined): SheetTotals['groups'] {
    if (cut === undefined || !isParted(rows, cut)) return [];
    const groups = [...grouped(rows, CUT_BY[cut])];
    if (cut === 'date') groups.sort(([a], [b]) => (a < b ? 1 : -1));
    return groups.map(([value, own]) => ({ value, lines: this.linesOf(own, { [cut]: value }) }));
  }

  /** The count of some rows of a sheet and the sum of each amount, by currency and by type. */
  private linesOf(
    rows: readonly CountedRow[],
    of: Pick<TotalPlace, 'date' | 'vehicle'>,
  ): TotalLine[] {
    const [first] = rows;
    if (first === undefined) return [];
    const { sheet, kind } = first;
    const isWhole = Object.keys(of).length === 0;
    const types = distinct((this.sheets.get(sheet) ?? []).map(typeOf));
    const isTyped = countedBy(kind).type !== undefined && types.length > 1;
    const lines = [this.line(rows, { sheet, measure: ROW_COUNT, ...of })];
    for (const measure of amountsOf(kind)) {
      const own = rows.filter((row) => this.holds(row, measure));
      for (const currency of distinct(own.map((row) => this.currencyIn(row)))) {
        const place = { sheet, measure, currency };
        const inIt = own.filter((row) => this.currencyIn(row) === currency);
        const byType = isTyped && measure === 'amount';
        if (isWhole || !byType) lines.push(this.line(inIt, { ...place, ...of }));
        if (!byType) continue;
        for (const type of types) {
          const ofType = inIt.filter((row) => typeOf(row) === type);
          if (ofType.length > 0) lines.push(this.line(ofType, { ...place, type, ...of }));
        }
      }
    }
    return lines;
  }

  private line(rows: readonly CountedRow[], place: TotalPlace): TotalLine {
    const { measure } = place;
    const parts = this.partsOf(rows, measure);
    const text = (figure: DecimalValue): string => figure.toFixed(measure === ROW_COUNT ? 0 : 2);
    return {
      place,
      all: text(sum(Object.values(parts))),
      inBook: text(sum(TOTAL_PARTS.filter((part) => IN_BOOK.has(part)).map((part) => parts[part]))),
      parts: {
        new: text(parts.new),
        changed: text(parts.changed),
        unchanged: text(parts.unchanged),
        problem: text(parts.problem),
        leftOut: text(parts.leftOut),
        again: text(parts.again),
      },
      unread: distinct(rows.flatMap((row) => (row.unread.includes(measure) ? [row.row] : []))),
    };
  }

  private partsOf(rows: readonly CountedRow[], measure: string): Record<TotalPart, DecimalValue> {
    const parts = {
      new: ZERO,
      changed: ZERO,
      unchanged: ZERO,
      problem: ZERO,
      leftOut: ZERO,
      again: ZERO,
    };
    const again = this.givenAgain(rows, measure);
    const partOf = (row: CountedRow): TotalPart => (again.has(row) ? 'again' : row.part);
    if (measure === ROW_COUNT) {
      // A row of the sheet is one row, however many records it gives.
      const fared = [...grouped(rows, ({ row }) => row).values()].map((own) =>
        FIRST_OF.find((one) => own.some((row) => partOf(row) === one)),
      );
      for (const part of TOTAL_PARTS)
        parts[part] = D(String(fared.filter((one) => one === part).length));
      return parts;
    }
    for (const row of rows) {
      const part = partOf(row);
      parts[part] = parts[part].plus(this.amountIn(row, measure) ?? ZERO);
    }
    return parts;
  }

  /**
   * The rows of a line whose amount a row above them gives already, where the record keeps the two
   * as one; for a count, the rows with no other amount than such. Only what goes into the book is
   * given: when the first of two is turned down, the second counts.
   */
  private givenAgain(rows: readonly CountedRow[], measure: string): ReadonlySet<CountedRow> {
    const [first] = rows;
    if (first === undefined || !rows.some(({ keptAsOne }) => keptAsOne)) return new Set();
    if (measure === ROW_COUNT) {
      const again = amountsOf(first.kind).map((key) => ({ key, of: this.givenAgain(rows, key) }));
      const isAgain = (row: CountedRow): boolean => {
        const own = again.filter(({ key }) => this.amountIn(row, key) !== null);
        return own.length > 0 && own.every(({ of }) => of.has(row));
      };
      return new Set(
        [...grouped(rows, ({ row }) => row).values()].filter((own) => own.every(isAgain)).flat(),
      );
    }
    const given = new Set<string>();
    return new Set(
      rows.filter((row) => {
        const amount = this.amountIn(row, measure);
        if (amount === null || !IN_BOOK.has(row.part)) return false;
        const said = JSON.stringify([row.title, dateOf(row), amount.toFixed()]);
        if (row.keptAsOne && given.has(said)) return true;
        given.add(said);
        return false;
      }),
    );
  }

  private amountIn(row: CountedRow, measure: string): DecimalValue | null {
    const known = this.amounts.get(row) ?? new Map<string, DecimalValue>();
    const amount = known.get(measure);
    if (amount !== undefined) return amount;
    const value = row.values[measure] ?? null;
    if (value === null) return null;
    const read = D(value);
    this.amounts.set(row, known.set(measure, read));
    return read;
  }

  /** Whether a row belongs on the lines of an amount: it has one, or a cell for it nobody can read. */
  private holds(row: CountedRow, measure: string): boolean {
    return (row.values[measure] ?? null) !== null || row.unread.includes(measure);
  }

  /**
   * The currency of a row. One whose amounts nobody can read is with the others when they have a
   * single one; one with an amount is in none until it is settled which.
   */
  private currencyIn(row: CountedRow): string {
    const own = currencyOf(row);
    if (own !== '' || row.unread.length === 0 || hasAmount(row)) return own;
    const others = distinct((this.sheets.get(row.sheet) ?? []).map(currencyOf));
    const [only = '', more] = others.filter((currency) => currency !== '');
    return more === undefined ? only : '';
  }

  /** The rows of a line, one that names a part of the sheet or all of it. */
  private rowsOf({ sheet, measure, currency, type, date, vehicle }: TotalPlace): CountedRow[] {
    const isOf = (row: CountedRow): boolean =>
      row.vehicles.length === 0
        ? vehicle === ''
        : row.vehicles.some((name) => normalizeName(name) === normalizeName(vehicle ?? ''));
    return (this.sheets.get(sheet) ?? []).filter(
      (row) =>
        (measure === ROW_COUNT || this.holds(row, measure)) &&
        (currency === undefined || measure === ROW_COUNT || this.currencyIn(row) === currency) &&
        (type === undefined || typeOf(row) === type) &&
        (date === undefined || dateOf(row) === date) &&
        (vehicle === undefined || isOf(row)),
    );
  }

  /** Holds what a person gave against what of that line goes into the book. */
  compare(given: BookTotalGiven): ComparedTotal {
    const key = JSON.stringify([given.given, placeOfTotal(given)]);
    const known = this.compared.get(key) ?? this.comparedNow(given);
    this.compared.set(key, known);
    return known;
  }

  private comparedNow(given: BookTotalGiven): ComparedTotal {
    const { given: text } = given;
    const place = placeOfTotal(given);
    const rows = this.rowsOf(place);
    const { all, inBook } = this.line(rows, place);
    const read = readTotal(text);
    if (read === null) return { given, value: null, inBook, all, apart: '0', agrees: false };
    const apart = D(read.value).minus(inBook);
    const givenIn = otherCurrency(text, place);
    return {
      given,
      value: read.value,
      inBook,
      all,
      apart: apart.toFixed(place.measure === ROW_COUNT ? 0 : Math.max(2, apart.decimalPlaces())),
      agrees: givenIn === undefined && apart.abs().lte(this.slack(rows, place, read.step)),
      ...(givenIn === undefined ? {} : { givenIn }),
    };
  }

  /** How far a total can be off and agree: below its last digit, or by rounding each row to the cent. */
  private slack(rows: readonly CountedRow[], { measure }: TotalPlace, step: string): DecimalValue {
    if (measure === ROW_COUNT) return ZERO;
    const byDigit = D(step).div('2');
    const byRounding = roundingLeft(rows.length, CENT);
    // A cent is the least a total can be given to, so nothing below it is a difference.
    return byDigit.gt(byRounding) ? byDigit : byRounding;
  }

  /** What could explain that a total differs, the surest first. Empty when nothing on the sheet does. */
  whyApart(compared: ComparedTotal): readonly TotalReason[] {
    const known = this.explained.get(compared) ?? this.reasonsOf(compared);
    this.explained.set(compared, known);
    return known;
  }

  private reasonsOf({ given, value, inBook, apart: by, givenIn }: ComparedTotal): TotalReason[] {
    if (givenIn !== undefined) return [{ because: 'other currency' }];
    const place = placeOfTotal(given);
    const step = readTotal(given.given)?.step ?? null;
    if (value === null || step === null) return [];
    const rows = this.rowsOf(place);
    const apart = D(by);
    const slack = this.slack(rows, place, step);
    if (apart.abs().lte(slack)) return [];
    const [least, most] = [apart.minus(slack), apart.plus(slack)];
    const isIt = (figure: DecimalValue): boolean => figure.gte(least) && figure.lte(most);
    const isCount = place.measure === ROW_COUNT;
    if (rows.length === 0 && isCount) return [{ because: 'nothing' }];

    const out = this.outside(rows, place.measure, isIt);
    if (out.isAll) return out.reasons;
    // What is in no currency yet can be in the one of this line.
    const none = isCount ? [] : this.rowsOf({ ...place, currency: '' });
    if (none.length > 0 && place.currency !== '') {
      const together = this.outside([...rows, ...none], place.measure, isIt);
      if (together.isAll) return together.reasons;
    }
    const added = rows.length === 0 ? [] : this.addedWith(place, isIt);
    if (added.length > 0) return added;
    const unread = rows.filter((row) => row.unread.includes(place.measure));
    if (unread.length > 0) out.reasons.push({ because: 'not read', rows: unread });
    const found: TotalReason[] = [];
    const twice = this.twice(rows, D(value), D(inBook), slack);
    if (isCount) {
      // As many as are missing, or they are not what is.
      const numbers = apart.isPositive() ? this.noRecords(place.sheet) : [];
      if (numbers.length > 0 && apart.lte(String(numbers.length)))
        found.push({ because: 'no record', numbers });
      return [...(found.length === 0 ? twice : found), ...out.reasons];
    }
    const again = this.givenAgain(rows, place.measure);
    const inIt = rows.filter((row) => IN_BOOK.has(row.part) && !again.has(row));
    const having = (
      among: readonly CountedRow[],
      is: (amount: DecimalValue) => boolean,
    ): CountedRow[] =>
      among.filter((row) => {
        const amount = this.amountIn(row, place.measure);
        return amount !== null && !amount.isZero() && is(amount);
      });
    const file = (because: TotalReason['because'], own: CountedRow[], more = {}): void => {
      if (own.length > 0) found.push({ because, rows: own, ...more });
    };

    file(
      'too many',
      having(inIt, (amount) => isIt(amount.neg())),
    );
    const own = new Set(rows);
    const others = (this.sheets.get(place.sheet) ?? []).filter((row) => !own.has(row));
    file('elsewhere', having(others, isIt));
    if (rows.length === 0) return found.length > 0 ? found : [{ because: 'nothing' }];
    file('too few', having(inIt, isIt));
    found.push(...this.unitOf(given, D(value), D(inBook), D(step)));
    // Which digit is wrong can only be told from a total that is given in full.
    if (D(step).lte('1')) found.push(...this.slips(inIt, place.measure, apart, slack));
    if (D(value).eq(D(inBook).neg())) return [{ because: 'other sign' }];
    const numbers = this.noRecords(place.sheet, this.amountsHeld(place, isIt));
    if (numbers.length > 0) found.push({ because: 'no record', numbers, amount: apart.toFixed(2) });
    if (found.length === 0) found.push(...twice);
    if (found.length > 0 || out.reasons.length > 0) return [...found, ...out.reasons];
    const rounded = this.roundedAway(inIt, place);
    if (rounded !== null && apart.abs().lte(rounded.amount ?? '0')) return [rounded];
    return this.isOfNines(apart, step) ? [{ because: 'nines' }] : [];
  }

  /** The other currencies of an amount, or its other types, when what they hold is all of a difference. */
  private addedWith(place: TotalPlace, isIt: (figure: DecimalValue) => boolean): TotalReason[] {
    const own = this.sheets.get(place.sheet) ?? [];
    const partBy = { currency: (row: CountedRow) => this.currencyIn(row), type: typeOf };
    return (['currency', 'type'] as const).flatMap((by): TotalReason[] => {
      if (place[by] === undefined) return [];
      const held = distinct(own.map(partBy[by])).flatMap((one) => {
        const rows = one === place[by] || one === '' ? [] : this.rowsOf({ ...place, [by]: one });
        const amount = D(this.line(rows, place).inBook);
        return rows.length === 0 ? [] : [{ one, amount, isOne: rows.length === 1 }];
      });
      // One row that holds it all is named by itself.
      const single = held.find(({ amount, isOne }) => !isOne && isIt(amount));
      const all = sum(held.map(({ amount }) => amount));
      const parts = single !== undefined ? [single] : held.length > 1 && isIt(all) ? held : [];
      return parts.length === 0
        ? []
        : [
            {
              because: 'added with',
              by,
              with: parts.map(({ one }) => one),
              amount: sum(parts.map(({ amount }) => amount)).toFixed(2),
            },
          ];
    });
  }

  /** The most that rounding leaves of a line whose sheet is in whole thousands or millions; null of any other. */
  private roundedAway(
    rows: readonly CountedRow[],
    { sheet, measure }: TotalPlace,
  ): TotalReason | null {
    const scale = this.scaleOf(sheet, measure);
    const times = UNITS.find((unit) => unit === scale);
    const own = rows.filter((row) => this.amountIn(row, measure) !== null);
    if (times === undefined) return null;
    if (!own.every((row) => this.amountIn(row, measure)?.mod(times).isZero() === true)) return null;
    const amount = roundingLeft(own.length, times).toFixed(0);
    return { because: 'rounding', rows: own, times, amount };
  }

  private scaleOf(sheet: string, measure: string): BookScale {
    const own = this.file.sheets.find(({ name }) => name === sheet);
    return own?.columns.find(({ field }) => field === measure)?.scale ?? '1';
  }

  /** The rows that add nothing to the book, when they hold all of a difference, or what they hold of it. */
  private outside(
    rows: readonly CountedRow[],
    measure: string,
    isIt: (figure: DecimalValue) => boolean,
  ): { isAll: boolean; reasons: TotalReason[] } {
    const isCount = measure === ROW_COUNT;
    const again = this.givenAgain(rows, measure);
    const amountOf = (own: readonly CountedRow[]): DecimalValue =>
      isCount
        ? D(String(distinct(own.map(({ row }) => row)).length))
        : sum(own.map((row) => this.amountIn(row, measure) ?? ZERO));
    const held = [
      { because: 'problem' as const, rows: rows.filter(({ part }) => part === 'problem') },
      { because: 'left out' as const, rows: rows.filter(({ part }) => part === 'leftOut') },
      { because: 'given again' as const, rows: [...again] },
    ].filter(({ rows: own }) => own.length > 0);
    // All of them together, two of the three, or one kind by itself.
    const together = [
      held,
      ...(held.length > 2 ? held.map((_, i) => held.filter((_one, j) => i + j !== 2)) : []),
      ...held.map((one) => [one]),
    ].find((some) => isIt(amountOf(some.flatMap(({ rows: own }) => own))));
    if (together !== undefined) return { isAll: true, reasons: together };
    if (!isCount)
      for (const { because, rows: own } of held) {
        const one = own.find((row) => isIt(this.amountIn(row, measure) ?? ZERO));
        if (one !== undefined) return { isAll: true, reasons: [{ because, rows: [one] }] };
      }
    const part = (because: TotalReason['because'], own: readonly CountedRow[]): TotalReason[] => {
      const all = own.filter(({ unread }) => !unread.includes(measure));
      const amount = amountOf(all).toFixed(isCount ? 0 : 2);
      return all.length === 0 ? [] : [{ because, rows: all, amount }];
    };
    const notIn = held.filter(({ because }) => because !== 'given again');
    return {
      isAll: false,
      reasons: [
        ...part(
          'part of it',
          notIn.flatMap(({ rows: own }) => own),
        ),
        ...part('given again', [...again]),
      ],
    };
  }

  /** Rows of a sheet with something in them that are read as no record: a total, a note, a heading again. */
  private noRecords(sheet: string, isOne: (text: string) => boolean = () => true): number[] {
    const own = this.file.sheets.find(({ name }) => name === sheet);
    return (own?.skipped ?? []).flatMap(({ row, says, text }) =>
      says === undefined && text !== '' && row > (own?.headerRow ?? 0) && isOne(text) ? [row] : [],
    );
  }

  /** Whether some cell of a row, given as its text, holds an amount, in the unit of the column. */
  private amountsHeld(
    { sheet, measure }: TotalPlace,
    isIt: (figure: DecimalValue) => boolean,
  ): (text: string) => boolean {
    const scale = this.scaleOf(sheet, measure);
    return (text) =>
      text.split(' | ').some((cell) => {
        const read = readTotal(cell);
        if (read === null) return false;
        return isIt(D(read.value)) || (scale !== '1' && isIt(D(read.value).times(scale)));
      });
  }

  /** Whether one of the two is twice the other, where a coincidence is out of the question. */
  private twice(
    rows: readonly CountedRow[],
    value: DecimalValue,
    inBook: DecimalValue,
    slack: DecimalValue,
  ): TotalReason[] {
    if (rows.length < 3 || value.isZero() || inBook.isZero()) return [];
    if (value.times('2').minus(inBook).abs().lte(slack.times('2')))
      return [{ because: 'twice here' }];
    return inBook.times('2').minus(value).abs().lte(slack) ? [{ because: 'twice there' }] : [];
  }

  /** Whether one of the two figures is in thousands or in millions. */
  private unitOf(
    { measure }: TotalPlace,
    value: DecimalValue,
    inBook: DecimalValue,
    step: DecimalValue,
  ): TotalReason[] {
    if (measure === ROW_COUNT || value.isZero() || inBook.isZero()) return [];
    const half = step.div('2');
    for (const times of UNITS) {
      if (value.times(times).minus(inBook).abs().lte(half.times(times)))
        return [{ because: 'given in', times }];
      if (inBook.times(times).minus(value).abs().lte(half)) return [{ because: 'read in', times }];
    }
    return [];
  }

  /** The slips of one amount that leave exactly the difference: two digits, a sign, a unit, twice. */
  private slips(
    rows: readonly CountedRow[],
    measure: string,
    apart: DecimalValue,
    slack: DecimalValue,
  ): TotalReason[] {
    const [least, most] = [apart.minus(slack), apart.plus(slack)];
    const places = placesChanged(apart.abs(), slack);
    // The amounts each slip would have to be of, so that a row costs no more than to compare it.
    const slips = SLIPS.map((slip) => {
      const { because, leaves, times = '1' } = slip;
      // An amount in thousands was rounded there, to the whole at the most: a thousand times that in full.
      const wide = because === 'too small' ? D(times).div('2') : ZERO;
      const [a, b] = [least.minus(wide).div(leaves), most.plus(wide).div(leaves)];
      return { ...slip, wide, from: a.lte(b) ? a : b, to: a.lte(b) ? b : a };
    });
    const isLeft = (amount: DecimalValue, { leaves, wide }: (typeof slips)[number]): boolean =>
      wide.isZero() ||
      amount
        .times(leaves)
        .minus(apart)
        .abs()
        .lte(wide.div(D('10').pow(amount.decimalPlaces())).plus(slack));
    return rows.flatMap((row): TotalReason[] => {
      const amount = this.amountIn(row, measure);
      if (amount === null || amount.isZero()) return [];
      const changed = places
        .flatMap((place) => withDigitsChanged(amount, place) ?? [])
        .find((to) => to.minus(amount).gte(least) && to.minus(amount).lte(most));
      if (changed !== undefined)
        return [{ because: 'digits', rows: [row], to: changed.toFixed(2) }];
      const slip = slips.find(
        (one) => amount.gte(one.from) && amount.lte(one.to) && isLeft(amount, one),
      );
      if (slip === undefined) return [];
      const { because, leaves, times } = slip;
      if (because === 'sign') return [{ because, rows: [row] }];
      const to = amount.plus(amount.times(leaves)).toFixed(2);
      return [{ because, rows: [row], ...(times === undefined ? {} : { times }), to }];
    });
  }

  private isOfNines(apart: DecimalValue, step: string): boolean {
    // In whole cents, or whole units where the total was given in those.
    return D(step).lte('1') && apart.div(step).mod('9').isZero();
  }
}
