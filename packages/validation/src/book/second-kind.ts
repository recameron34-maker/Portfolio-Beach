import { isQuarterEnd } from '@pb/calc';
import type { BookKind, BookSheet, BookSheetChoice } from '@pb/contracts';
import { parseCellReference } from '@pb/xlsx';
import {
  areCertain,
  couldGive,
  matchesOf,
  nameBehind,
  OF_BOTH,
  PAID,
  sideOf,
} from './both-kinds.js';
import type { Side } from './both-kinds.js';
import type { Turned } from './by-figure.js';
import type { FactsPage } from './facts-page.js';
import { readHeading } from './headings.js';
import type { Heading } from './headings.js';
import type { FileNames } from './names.js';
import type { BookCell, BookGrid, BookReadRow } from './reading.js';
import type { ColumnUse, Recognition } from './recognize.js';
import { rowText } from './rows.js';
import { sayBoth } from './say-second-kind.js';
import { DAY_OF } from './sections.js';
import type { GridTable, TableColumn } from './table.js';
import {
  areFarApart,
  cellsOf,
  isOfAFund,
  isOfOurGain,
  isOfTheWhole,
  isSpent,
} from './whose-figures.js';
import type { Both } from './whose-figures.js';

/*
 * One table with two kinds of record (decision 0041, D51). A monitoring list has our position in a
 * company and the company's own figures on one line, and a page of accounts has "Our value" under
 * the revenue. A reading takes one kind, and the other was left out with words how to load the file
 * again. What the first reading leaves is now read once more, over the same rows and with the same
 * names, day and currency, as an entry of its own. Its name is the one of the first with what it
 * holds behind it, so it is the same each time the file is read and a person can answer for it.
 *
 * It comes only when its figures are certain by their headings, and it asks nothing the first one
 * asks already: until that is answered the first says that it waits.
 */

/** A sheet or a table of one, as far as it matters to what it leaves. */
export interface Looked {
  name: string;
  grid: BookGrid;
  table: GridTable | null;
  choice: BookSheetChoice | undefined;
  recognition: Recognition | null;
  turned: Turned | null;
  page?: FactsPage;
  found?: GridTable | null;
}
export interface ReadOnce {
  sheet: BookSheet;
  rows: BookReadRow[];
}
export interface Readers<T> {
  /** Says what a draft is and reads it, on trial or for good. The one it is left of has its place in the file. */
  read: (draft: T, of: T, isTrial: boolean) => ReadOnce;
  choiceOf: (name: string) => BookSheetChoice | undefined;
  fileName: string;
  names: FileNames;
}

/* ---- What the first reading leaves ---- */

interface Left<T> {
  /** The draft over what is left, for a reading of its own. */
  draft: (name: string, choice: BookSheetChoice) => T;
  /** What it is by its headings. */
  kind: BookKind;
  /** Whether it is told so at once, as the first reading has settled how the sheet is laid out. */
  isSettled: boolean;
}

const EMPTY: BookCell = { text: '', kind: 'empty', percent: false };

/** A page with some of its labels. */
function pageWith(page: FactsPage, name: string, labels: readonly TableColumn[]): FactsPage {
  const { row, table } = page;
  const { origin } = row;
  const cells = row.grid.rows[1] ?? [];
  return {
    ...page,
    table: { ...table, name },
    row: {
      ...row,
      name,
      grid: { ...row.grid, rows: [[], labels.map(({ index }) => cells[index] ?? EMPTY)] },
      columns: labels.map((column, index) => ({ ...column, index })),
      origin:
        origin === undefined
          ? undefined
          : { ...origin, cell: (at, index) => origin.cell(at, labels[index]?.index ?? index) },
    },
  };
}

/** The words on the rows of a sheet that the first reading took no figure from. */
function labelsLeft({ grid, top, end }: GridTable, { rows }: ReadOnce): Heading[] {
  const taken = new Set(cellsOf(rows).map((cell) => parseCellReference(cell)?.row));
  return grid.rows.flatMap((cells, row) =>
    row < top || row >= end || taken.has(row)
      ? []
      : cells.flatMap(({ kind, text }) => (kind === 'text' ? [readHeading(text)] : [])),
  );
}

const isPaid = ({ field, strength }: { field: string | null; strength: string | null }): boolean =>
  PAID.has(field ?? '') && strength === 'strong';

/** What is left of a sheet once its first kind is read, or null where nothing certain is. */
function leftOf<T extends Looked>(draft: T, first: ReadOnce, side: Side): Left<T> | null {
  const { table, turned, recognition, page } = draft;
  if (table === null || recognition === null) return null;
  const own: Side = side === 'ours' ? 'theirs' : 'ours';
  const fresh = { recognition: null, turned: null };
  const fieldsOf = (of: Side, heading: Heading): string[] =>
    couldGive(of, [heading]).flatMap(({ field }) => field ?? []);
  /** The columns or labels that are left, when they are certain to give something. */
  const certain = (all: readonly TableColumn[]): TableColumn[] | null => {
    // A second MOIC beside the one that is read is still of the first, and so is a cost left out.
    const others = all.filter(
      ({ heading }) =>
        fieldsOf(side, heading).length > 0 ||
        fieldsOf(own, heading).every((field) => OF_BOTH.has(field)),
    );
    const could = couldGive(
      side,
      others.map(({ heading }) => heading),
    );
    if (!areCertain(side, could)) return null;
    // With no cost beside it "Multiple" is the one of the EBITDA, and not how many times it came back.
    return side === 'theirs' || could.some(isPaid)
      ? others
      : others.filter(({ heading }) => heading.key !== 'multiple');
  };
  const kindBy = (headings: readonly Heading[]): BookKind =>
    side === 'theirs' ? 'quarter' : couldGive(side, headings).some(isPaid) ? 'holding' : 'mark';

  const taken = new Set(
    recognition.columns.flatMap(({ field, column }) =>
      field === null || OF_BOTH.has(field) ? [] : [column.index],
    ),
  );
  if (page?.table === table) {
    const labels = certain(page.row.columns.filter(({ index }) => !taken.has(index)));
    if (labels === null) return null;
    return {
      kind: kindBy(labels.map(({ heading }) => heading)),
      isSettled: true,
      draft: (name, choice) => ({
        ...draft,
        ...fresh,
        name,
        choice,
        table: null,
        found: null,
        page: pageWith(page, name, labels),
      }),
    };
  }
  // A sheet with a row for each figure keeps them all: the lines over them say whose they are.
  const isInRows = (recognition.notes ?? []).some(
    ({ code }) => code === 'by_figure' || code === 'by_column',
  );
  if (turned !== null && isInRows) {
    const labels = labelsLeft(table, first);
    if (!areCertain(side, couldGive(side, labels))) return null;
    return {
      kind: kindBy(labels),
      isSettled: true,
      draft: (name, choice) => {
        const again: T = { ...draft, ...fresh, name, choice, table: { ...table, name } };
        delete again.page;
        return again;
      },
    };
  }
  // Where names stand across a table, their figures say which columns are taken.
  const across = new Set(
    turned === null ? [] : cellsOf(first.rows).map((cell) => parseCellReference(cell)?.column),
  );
  const columns = certain(
    table.columns.filter(({ index }) => (turned === null ? !taken.has(index) : !across.has(index))),
  );
  if (columns === null) return null;
  return {
    kind: kindBy(columns.map(({ heading }) => heading)),
    isSettled: false,
    draft: (name, choice) => ({
      ...draft,
      ...fresh,
      name,
      choice,
      table: { ...table, name, columns },
    }),
  };
}

/* ---- What a person said of the first and holds for the second ---- */

/** How the cells are written, what currency they are in and whose they are is the same for both. */
const SAID_OF_BOTH = [
  'company',
  'investmentNumber',
  'currency',
  'scale',
  'dateOrder',
  'decimalMark',
  'percentStyle',
  'sections',
].map((key) => [key, key] as const);

/** The answers for the second that a person gave to the first. */
export function answersFrom(first: BookSheetChoice | undefined, side: Side): BookSheetChoice {
  const { fixed = {}, scale } = first ?? {};
  const keys: readonly (readonly [string, string])[] =
    side === 'theirs'
      ? [...SAID_OF_BOTH, ['asOf', 'periodEnd']]
      : // A company has its figures whoever holds it, and what it is worth to us is of one vehicle.
        [...SAID_OF_BOTH, ['periodEnd', 'asOf'], ['vehicle', 'vehicle']];
  const said = keys.flatMap(([key, as]): [string, string][] => {
    const value = fixed[key];
    return value === undefined ? [] : [[as, value]];
  });
  return {
    sheet: '',
    use: true,
    ...(said.length === 0 ? {} : { fixed: Object.fromEntries(said) }),
    ...(scale === undefined ? {} : { scale }),
  };
}

/** What a person said of the second itself goes before what they said of the first. */
export function together(
  name: string,
  said: BookSheetChoice,
  own?: BookSheetChoice,
): BookSheetChoice {
  const all = { ...said, ...own, sheet: name, fixed: { ...said.fixed, ...own?.fixed } };
  // The row of the headings is the one of the first: both are over the same rows.
  delete all.headerRow;
  return all;
}

/* ---- The rows of the second ---- */

const FIGURES: Partial<Record<BookKind, readonly string[]>> = {
  quarter: ['revenueLtm', 'ebitdaLtm', 'ev', 'netDebt', 'cash', 'totalEquity', 'commentary'],
  mark: ['value'],
  holding: ['cost', 'paidIn', 'value', 'committed'],
};
const NO_END =
  'Its date is not the end of a quarter, and the figures of a company are kept by the quarter.';

/** The records of the second, and what is said of the lines that are none. */
export interface Records {
  rows: BookReadRow[];
  /** Lines without one of its figures: each is a record of the first kind alone. */
  bare: number[];
  /** Lines of a day that ends no quarter, and figures of a company that are given once already. */
  skipped: BookSheet['skipped'];
  isOnNoEnd: boolean;
}

function recordsOf({ sheet: { kind, use }, rows }: ReadOnce, { rows: lines }: BookGrid): Records {
  const records: Records = { rows: [], bare: [], skipped: [], isOnNoEnd: false };
  const seen = new Map<string, number>();
  for (const one of rows) {
    const { row, values, findings } = one;
    const isWrong = (key: string): boolean =>
      findings.some(
        ({ field, severity, code }) => field === key && severity === 'error' && code !== 'missing',
      );
    const isGiven = (key: string): boolean => (values[key] ?? null) !== null || isWrong(key);
    const skip = (reason: string): void => {
      records.skipped.push({ row, reason, text: rowText(lines[row - 1] ?? []) });
    };
    // Two tranches of one company have its figures twice, and they are of one company.
    const says = JSON.stringify(Object.entries(values).sort(([a], [b]) => (a < b ? -1 : 1)));
    const twin = kind === 'quarter' ? seen.get(says) : undefined;
    if (use && !(FIGURES[kind ?? 'holding'] ?? []).some(isGiven)) records.bare.push(row);
    else if (kind === 'quarter' && isWrong('periodEnd')) {
      records.isOnNoEnd = true;
      skip(NO_END);
    } else if (twin !== undefined) skip(`It gives the figures of row ${twin} once more.`);
    else {
      seen.set(says, row);
      records.rows.push(one);
    }
  }
  return records;
}

/**
 * What a table is without the columns somebody chose, where those alone would make it the other
 * kind or leave it open. A choice for a column says what that column is, and not what the rows are:
 * the two entries keep their names and their order.
 */
export function keptKind<T extends Looked>(draft: T, look: (draft: T) => void): BookKind | null {
  const { choice, recognition } = draft;
  if (choice?.columns === undefined || choice.kind !== undefined) return null;
  const said = { ...choice };
  delete said.columns;
  const plain: T = { ...draft, choice: said };
  look(plain);
  const kind = plain.recognition?.use === true ? plain.recognition.kind : null;
  const [side, now] = [sideOf(kind), sideOf(recognition?.kind)];
  const isOpen = recognition?.finding?.code === 'which_kind';
  return side !== null && now !== null && (isOpen || now !== side) ? kind : null;
}

/* ---- Whether it comes ---- */

/** Why figures that are known are not read, or not yet. */
export type Waits = 'asked' | 'no_day' | 'no_end' | 'of_the_whole' | { day: string };
export type Second<T> = {
  side: Side;
  /** The columns, labels or rows that give its figures. */
  figures: readonly TableColumn[];
} & (
  | {
      is: 'read';
      draft: T;
      reading: ReadOnce;
      records: Records;
      /** Columns a person left out of it. */
      unwanted: readonly TableColumn[];
      /** Its day, where it is the one of the first. */
      day: string | null;
      /** The column of our value, where that is what all of the company is worth. */
      whole: TableColumn | null;
    }
  | { is: 'waits'; why: Waits; rows: readonly BookReadRow[] }
);

const figuresOf = (uses: readonly ColumnUse[]): TableColumn[] =>
  uses.flatMap(({ field, column }) => (field === null || OF_BOTH.has(field) ? [] : [column]));

/** The column of our value, unless its heading says that it is ours. */
const ourValue = (uses: readonly ColumnUse[]): TableColumn | null =>
  uses.find(
    ({ field, column }) => field === 'value' && !/\b(?:our|us)\b/i.test(column.heading.text),
  )?.column ?? null;

/** The one day all rows of a reading are of, or null. */
function onlyDay({ rows, sheet: { kind } }: ReadOnce): string | null {
  const field = DAY_OF[kind ?? 'holding'] ?? '';
  const [day = null, another] = new Set(rows.map(({ values }) => values[field] ?? null));
  return another === undefined ? day : null;
}

/** What a sheet holds besides what the first reading took, when that is certain. */
function secondOf<T extends Looked>(
  draft: T,
  first: ReadOnce,
  { read, choiceOf, fileName, names }: Readers<T>,
  taken: ReadonlySet<string>,
): Second<T> | null {
  const { recognition, table } = draft;
  const own = sideOf(recognition?.kind);
  if (table === null || recognition?.use !== true || recognition.details === true || own === null)
    return null;
  if (!first.sheet.use || first.rows.length === 0) return null;
  const side: Side = own === 'ours' ? 'theirs' : 'ours';
  const left = leftOf(draft, first, side);
  if (left === null) return null;

  let told = left.isSettled ? left.kind : undefined;
  let answers = answersFrom(draft.choice, side);
  const attempt = (
    name: string,
    said: BookSheetChoice,
    isTrial: boolean,
  ): {
    one: T;
    reading: ReadOnce;
    uses: readonly ColumnUse[];
    asks: (field: string) => boolean;
  } => {
    const kind = said.kind ?? told;
    const one = left.draft(name, kind === undefined ? said : { ...said, kind });
    const reading = read(one, draft, isTrial);
    const asks = (field: string): boolean =>
      reading.sheet.needs.some((need) => need.field === field);
    return { one, reading, uses: one.recognition?.columns ?? [], asks };
  };
  let trial = attempt(draft.name, answers, true);
  // With no cost our value is one at a date, which can be recorded whoever of us holds it.
  const isOfNoVehicle =
    trial.one.recognition?.kind === 'holding' && left.kind === 'mark' && trial.asks('vehicle');
  const isOpen =
    trial.one.recognition?.finding?.code === 'which_kind' ||
    sideOf(trial.one.recognition?.kind) !== side;
  if (told === undefined && (isOpen || isOfNoVehicle)) {
    told = left.kind;
    trial = attempt(draft.name, answers, true);
  }
  const { one, uses } = trial;
  const kind = one.recognition?.kind ?? null;
  if (kind === null || sideOf(kind) !== side || !trial.reading.sheet.use) return null;
  if (one.recognition?.details === true || !areCertain(side, matchesOf(uses))) return null;
  const tableOf = ({ turned, page, table: plain }: T): GridTable =>
    page?.table === plain ? page.row : (turned?.table ?? plain ?? table);
  if (
    side === 'ours' &&
    isOfAFund(tableOf(draft), { table: tableOf(one), uses }, { fileName, known: names })
  )
    return null;
  const found = { side, figures: figuresOf(uses) };

  // The figures of one line are of one day, unless the sheet says so of the ones that are left.
  const day = DAY_OF[kind] ?? '';
  const known = onlyDay(first);
  const isTaken = trial.asks(day) && known !== null && (side === 'ours' || isQuarterEnd(known));
  if (isTaken) {
    answers = { ...answers, fixed: { ...answers.fixed, [day]: known } };
    trial = attempt(draft.name, answers, true);
  }
  const dayOfFirst = DAY_OF[first.sheet.kind ?? kind];
  const isAsked = first.sheet.needs.some(({ field }) =>
    trial.asks(field === dayOfFirst ? day : field),
  );
  const waits = (why: Waits): Second<T> => ({
    ...found,
    is: 'waits',
    why,
    rows: trial.reading.rows,
  });
  const bothWith = (rows: readonly BookReadRow[]): Both =>
    own === 'ours' ? { ours: first.rows, theirs: rows } : { ours: rows, theirs: first.rows };
  const whole = isOfTheWhole(bothWith(trial.reading.rows))
    ? ourValue(own === 'ours' ? recognition.columns : uses)
    : null;
  if (whole !== null && side === 'ours') return waits('of_the_whole');
  if (isAsked) return waits('asked');
  if (trial.asks(day)) return waits(known === null ? 'no_day' : { day: known });
  const records = recordsOf(trial.reading, draft.grid);
  if (records.rows.length === 0) return records.isOnNoEnd ? waits('no_end') : null;
  const both = bothWith(records.rows);
  if (isOfOurGain(table, both, fileName) || isSpent(both)) return null;
  if (answers.scale !== undefined && areFarApart(both)) delete answers.scale;

  const name = nameBehind(draft.name, kind, taken);
  const choice = choiceOf(name);
  // A column somebody chose changes what is read of the rows, and not what they are.
  if (choice?.columns !== undefined) told ??= kind;
  const last = attempt(name, together(name, answers, choice), false);
  return {
    side,
    is: 'read',
    draft: last.one,
    reading: last.reading,
    records: recordsOf(last.reading, draft.grid),
    figures: figuresOf(last.uses),
    unwanted: last.uses.flatMap(({ field, strength, column }) =>
      field === null && strength === 'given' ? [column] : [],
    ),
    day: isTaken && choice?.fixed?.[day] === undefined ? day : null,
    whole,
  };
}

/**
 * The parts of a file with their readings, and right after each what it holds besides. Whether that
 * comes does not depend on what a person says of it, or on their leaving the first one out.
 */
export function withSecondKinds<T extends Looked>(
  drafts: readonly T[],
  readings: readonly (ReadOnce | null)[],
  by: Readers<T>,
): { drafts: T[]; read: (ReadOnce | null)[] } {
  const all: { drafts: T[]; read: (ReadOnce | null)[] } = { drafts: [], read: [] };
  const add = (draft: T, reading: ReadOnce | null): void => {
    all.drafts.push(draft);
    all.read.push(reading);
  };
  const names = new Set(drafts.map(({ name }) => name));
  for (const [i, draft] of drafts.entries()) {
    const own = readings[i] ?? null;
    // One that was left out is read all the same, to know what it would have taken.
    const isOut = own !== null && draft.choice?.use === false;
    const looked = isOut
      ? { ...draft, choice: { ...draft.choice, sheet: draft.name, use: true } }
      : draft;
    const first = isOut ? by.read(looked, draft, true) : own;
    const second = first === null ? null : secondOf(looked, first, by, names);
    if (own === null || first === null || second === null) {
      add(draft, own);
      continue;
    }
    const said = sayBoth({ own, first, uses: looked.recognition?.columns ?? [] }, second);
    add(draft, said.first);
    if (second.is === 'read' && said.second !== null) add(second.draft, said.second);
  }
  return all;
}
