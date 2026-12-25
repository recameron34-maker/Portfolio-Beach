import type { BookFinding, BookSheet } from '@pb/contracts';
import { inLaw, isOneInLaw } from '../legal-form.js';
import { normalizeName } from '../linking.js';
import { bookField, opensAlone, statesFigure } from './kinds.js';
import type { BookField } from './kinds.js';
import { isSameVehicle } from './names.js';
import type { FileNames } from './names.js';
import type { BookReadRow } from './reading.js';
import { inSentence, say } from './say.js';
import { DAY_OF } from './sections.js';
import { LONGEST_TEXT } from './values.js';

/*
 * Sheets that list investments with facts about them and no figure, beside the schedule that has
 * the figures (decision 0041, D7). Their facts are not records of their own: each fills the gaps
 * of the rows of the same investment, and the cell it came from is named with its sheet. A team
 * keeps the terms of its deals on one sheet and their dates on the next, so every sheet gives its
 * own. An investment without a row in any schedule, as one that was sold years ago, is a row of
 * its own (D8), with what all of them say of it.
 */

/** What tells an investment: its number, or its company and the vehicle that holds it. */
export interface Identity {
  investmentNumber: string | null;
  company: string | null;
  vehicle: string | null;
}

/** What figures have of themselves: another sheet gives them neither their day nor their currency. */
export const OF_THE_FIGURES: ReadonlySet<string> = new Set(['asOf', 'currency']);

/** What one sheet says of an investment. */
export interface Detail {
  sheet: string;
  row: BookReadRow;
}

/** A row that is a record of its own. */
export interface Opened {
  /** The row as its sheet has it. */
  from: BookReadRow;
  row: BookReadRow;
  /** It opens the investment, and is short of neither a figure nor a day. */
  isAlone: boolean;
  /** Its figures, which are then not taken: they have no day, and no cost or value beside them. */
  left: readonly string[];
}

/** The rows of one sheet, by what tells an investment. */
interface FactsSheet {
  rows: BookReadRow[];
  byNumber: Map<string, BookReadRow>;
  byCompany: Map<string, BookReadRow[]>;
  /** By the company without its legal form, which one sheet writes and the next leaves out. */
  byBase: Map<string, BookReadRow[]>;
  /** It says of all its rows what currency they are in. */
  hasCurrency: boolean;
}

/** What a row says of a field, and where. */
interface Filling {
  value: string | null;
  cell: string | null;
}

const NO_FIGURES =
  'No sheet of this file gives figures for an investment of this name: where one writes the name in another way, make the two the same. With its vehicle and its investment date it goes in without them.';
const UNCLEAR =
  'More than one row here could be of the figures for it, so none is used. Give its vehicle or its ID beside the figures.';
const FORMS =
  'The figures could be of this company or of another one here that differs by its legal form alone, so nothing is taken from here. Write the name out beside the figures, or give its ID there.';
const SPLIT =
  'The sheets of this file hold this company in different vehicles, so nothing is taken from here. Give its vehicle or its ID beside the figures.';

const has = ({ values }: BookReadRow, field: string): boolean => (values[field] ?? null) !== null;
const isFigure = (key: string): boolean => statesFigure('holding', (field) => field === key);

/** Whether a row says enough of an investment to open it, once its names are given. */
const canOpen = (row: BookReadRow): boolean =>
  opensAlone(
    'holding',
    // A cell that cannot be read was filled in all the same.
    (key) =>
      !isFigure(key) &&
      (has(row, key) || row.findings.some((f) => f.severity === 'error' && f.field === key)),
  );

/** Of rows that are taken for their investment alone, since no figure is given for it. */
export const WITHOUT_FIGURES = 'without_figures';
export function withoutFigures(rows: number, lack = 'no figure'): BookFinding[] {
  if (rows === 0) return [];
  const each =
    rows === 1 ? `1 row states ${lack} and is` : `${rows} rows state ${lack} and are each`;
  const message = `${each} taken for the investment alone. What was paid in and what it is worth come from other rows, or later.`;
  return [say(WITHOUT_FIGURES, 'note', message)];
}

/** The rows of a sheet that could be of an investment by its names, and whether the legal form leaves open which. */
function rowsNamed(
  { byCompany, byBase }: FactsSheet,
  { investmentNumber, company, vehicle }: Identity,
  names: FileNames,
): { named: BookReadRow[]; isEither: boolean } {
  const number = normalizeName(investmentNumber ?? '');
  let all = byCompany.get(normalizeName(company ?? '')) ?? [];
  let isEither = false;
  if (all.length === 0 && company !== null) {
    all = (byBase.get(inLaw(company).base) ?? []).filter(({ values }) =>
      isOneInLaw(company, values.company ?? ''),
    );
    isEither = names.hasTwoForms('company', company);
  }
  const named = all.filter(
    ({ values }) => number === '' || normalizeName(values.investmentNumber ?? '') === '',
  );
  if (vehicle === null) return { named, isEither };
  const at = (isIt: (other: string) => boolean): BookReadRow[] =>
    named.filter(({ values }) => (values.vehicle ?? null) === null || isIt(values.vehicle ?? ''));
  const exact = at((other) => normalizeName(other) === normalizeName(vehicle));
  // One sheet writes its name out, and the next does not.
  const isExact = exact.some((row) => has(row, 'vehicle'));
  return { named: isExact ? exact : at((other) => isSameVehicle(other, vehicle)), isEither };
}

/** Whether two values of a field are one: a name is, however it is written. */
const isSame = ({ key, type }: BookField, one: string, other: string): boolean =>
  key === 'vehicle'
    ? isSameVehicle(one, other)
    : type === 'name'
      ? isOneInLaw(one, other)
      : type === 'text'
        ? normalizeName(one) === normalizeName(other)
        : one === other;

/**
 * Fills the gaps of a row with what another sheet says of its investment. What the row says stands,
 * and where the two differ that is said. Two notes are one, each as it was written.
 */
export function fillFrom(
  { sheet, row }: Detail,
  own: (key: string) => Filling | undefined,
  fill: (field: BookField, filling: Filling) => void,
): BookFinding[] {
  return Object.entries(row.values).flatMap(([key, value]) => {
    const field = bookField('holding', key);
    if (field === undefined || value === null || OF_THE_FIGURES.has(key)) return [];
    const at = row.cells[key];
    const { value: held = null, cell = null } = own(key) ?? {};
    if (held === null) {
      fill(field, { value, cell: at === undefined ? null : `${sheet}!${at}` });
      return [];
    }
    if (isSame(field, held, value))
      return normalizeName(held) === normalizeName(value) ||
        field.type !== 'name' ||
        key === 'vehicle'
        ? []
        : [isOtherForm(field, value, { sheet, at })];
    const both = `${held}; ${value}`;
    if (key === 'note' && both.length <= LONGEST_TEXT) {
      fill(field, { value: both, cell });
      return [];
    }
    return [differs(field, { sheet, at }, cell)];
  });
}
function isOtherForm(
  { key, label }: BookField,
  name: string,
  { sheet, at }: { sheet: string; at: string | undefined },
): BookFinding {
  return say(
    'legal_form',
    'note',
    `The sheet "${sheet}" names this ${inSentence(label)} "${name}". Only the legal form at the end is different, so it is read as the same one.`,
    key,
    at === undefined ? null : `${sheet}!${at}`,
  );
}
function differs(
  { key, label }: BookField,
  { sheet, at }: { sheet: string; at: string | undefined },
  cell: string | null,
): BookFinding {
  const where = at === undefined ? '' : ` in ${at}`;
  const end = cell?.lastIndexOf('!') ?? -1;
  const kept = cell === null || end < 0 ? 'on this row' : `of the sheet "${cell.slice(0, end)}"`;
  return say(
    'details_differ',
    'warning',
    `The sheet "${sheet}" gives another ${inSentence(label)} for this investment${where}. The one ${kept} is kept.`,
    key,
    cell,
  );
}

export class Details {
  private readonly sheets = new Map<string, FactsSheet>();
  private readonly met = new Set<BookReadRow>();
  /** Rows of which it is not known what they are of, and why. */
  private readonly unclear = new Map<BookReadRow, string>();
  private readonly opened = new Map<string, readonly Opened[]>();

  constructor(private readonly names: FileNames) {}

  add({ name, fixed }: BookSheet, rows: readonly BookReadRow[]): void {
    const byNumber = new Map<string, BookReadRow>();
    const byCompany = new Map<string, BookReadRow[]>();
    const byBase = new Map<string, BookReadRow[]>();
    const put = (to: Map<string, BookReadRow[]>, key: string, row: BookReadRow): void => {
      const rows = to.get(key);
      if (rows === undefined) to.set(key, [row]);
      else rows.push(row);
    };
    for (const row of rows) {
      const number = normalizeName(row.values.investmentNumber ?? '');
      if (number !== '' && !byNumber.has(number)) byNumber.set(number, row);
      const { company = null } = row.values;
      if (company === null || normalizeName(company) === '') continue;
      put(byCompany, normalizeName(company), row);
      put(byBase, inLaw(company).base, row);
    }
    const hasCurrency = fixed.some(({ field }) => field === 'currency');
    this.sheets.set(name, { rows: [...rows], byNumber, byCompany, byBase, hasCurrency });
  }

  get isEmpty(): boolean {
    return this.sheets.size === 0;
  }

  /**
   * What the sheets say of the investment of a row of figures: from each the one row that is of it,
   * in the order of the file. A row that could be of it and is not told apart is of nothing else.
   */
  of(identity: Identity): readonly Detail[] {
    const { found, open } = this.search(identity);
    for (const [row, reason] of open) this.unclear.set(row, reason);
    return found;
  }

  /**
   * The rows of an investment, one of each sheet: what one of them says, as its vehicle or its
   * number, can tell which row of another is meant. For a row of one of the sheets, those of the
   * others.
   */
  private search(
    identity: Identity,
    from?: Detail,
  ): { found: readonly Detail[]; open: ReadonlyMap<BookReadRow, string> } {
    const rows = new Map<string, BookReadRow>();
    if (from !== undefined) rows.set(from.sheet, from.row);
    let known = identity;
    let next = this.nextOf(known, rows);
    while (next.found.length > 0) {
      for (const { sheet, row } of next.found) {
        rows.set(sheet, row);
        const { investmentNumber = null, company = null, vehicle = null } = row.values;
        known = {
          investmentNumber: known.investmentNumber ?? investmentNumber,
          company: known.company ?? company,
          vehicle: known.vehicle ?? vehicle,
        };
      }
      next = this.nextOf(known, rows);
    }
    const found = [...this.sheets.keys()].flatMap((sheet) => {
      const row = rows.get(sheet);
      return row === undefined || sheet === from?.sheet ? [] : [{ sheet, row }];
    });
    return { found, open: next.open };
  }

  /**
   * The rows of an investment on the sheets it was not found on yet: by its number, else by its
   * names. And those that could be of it, with what stands in the way.
   */
  private nextOf(
    known: Identity,
    rows: ReadonlyMap<string, BookReadRow>,
  ): { found: Detail[]; open: ReadonlyMap<BookReadRow, string> } {
    const left = [...this.sheets].filter(([sheet]) => !rows.has(sheet));
    const open = new Map<BookReadRow, string>();
    const number = normalizeName(known.investmentNumber ?? '');
    const numbered = left.flatMap(([sheet, { byNumber }]) => {
      const row = number === '' ? undefined : byNumber.get(number);
      return row === undefined ? [] : [{ sheet, row }];
    });
    if (numbered.length > 0) return { found: numbered, open };
    const could = left.map(([sheet, facts]) => ({
      sheet,
      ...rowsNamed(facts, known, this.names),
    }));
    const held = could.flatMap(({ named }) => named.flatMap(({ values }) => values.vehicle ?? []));
    const [first = ''] = held;
    const isSplit =
      known.vehicle === null && held.some((vehicle) => !isSameVehicle(first, vehicle));
    const found = could.flatMap(({ sheet, named, isEither }) => {
      const [row] = named;
      if (row === undefined) return [];
      if (named.length === 1 && !isEither && !(isSplit && has(row, 'vehicle')))
        return [{ sheet, row }];
      const why = isEither ? FORMS : named.length > 1 ? UNCLEAR : SPLIT;
      for (const one of named) open.set(one, why);
      return [];
    });
    return { found, open };
  }

  /** The same facts, for rows that are left out: what those take is not remembered here. */
  apart(): Details {
    const apart = new Details(this.names);
    for (const [name, facts] of this.sheets) apart.sheets.set(name, facts);
    return apart;
  }

  /** Remembers that a row of figures took the facts of this one. */
  meet({ row }: Detail): void {
    this.met.add(row);
  }

  /**
   * Settles which rows are records of their own, once every row of figures has taken what is said
   * of it: of the investments that no schedule has figures for, the first that says when it began
   * or ended, or its number. In a file without any figures a sheet that has such a row is the list
   * of the investments, and a row of it that says too little says so.
   */
  settle(hasFigures: boolean): void {
    for (const [sheet, { rows }] of this.sheets) {
      const isList = !hasFigures && rows.some(canOpen);
      const own = rows.flatMap((from): Opened[] => {
        if (this.met.has(from) || this.unclear.has(from)) return [];
        if (!isList && !(hasFigures && canOpen(from))) return [];
        const { opened, others } = this.completed(sheet, from);
        if (!isList && !(has(opened.row, 'company') && has(opened.row, 'vehicle'))) return [];
        for (const other of others) this.meet(other);
        return [opened];
      });
      this.opened.set(sheet, own);
    }
  }

  /** A row as a record of its own, with what the other sheets say of its investment. */
  private completed(
    sheet: string,
    from: BookReadRow,
  ): { opened: Opened; others: readonly Detail[] } {
    const { investmentNumber = null, company = null, vehicle = null } = from.values;
    const { found: others } = this.search(
      { investmentNumber, company, vehicle },
      { sheet, row: from },
    );
    const values = new Map(Object.entries(from.values));
    const cells = new Map(Object.entries(from.cells));
    const said = others.flatMap((other) =>
      fillFrom(
        other,
        (key) => ({ value: values.get(key) ?? null, cell: cells.get(key) ?? null }),
        ({ key }, { value, cell }) => {
          values.set(key, value);
          if (cell !== null) cells.set(key, cell);
        },
      ),
    );
    const isAlone = canOpen({ ...from, values: Object.fromEntries(values) });
    const { unsaid, ...known } = from;
    const [paid] = others.filter(({ row }) => row.cells.currency !== undefined);
    // The one of the book is only taken for it as long as no sheet says another.
    const isSaid =
      paid !== undefined &&
      !cells.has('currency') &&
      (this.sheets.get(sheet)?.hasCurrency !== true || (isAlone && unsaid !== undefined));
    if (isSaid) {
      values.set('currency', paid.row.values.currency ?? null);
      cells.set('currency', `${paid.sheet}!${paid.row.cells.currency ?? ''}`);
    }
    const left = isAlone
      ? [...values].flatMap(([key, value]) => (value !== null && isFigure(key) ? [key] : []))
      : [];
    for (const key of left) {
      values.delete(key);
      cells.delete(key);
    }
    const isSettled = ({ code, field }: BookFinding): boolean =>
      (isAlone && field !== null && isFigure(field)) ||
      (isSaid && code === 'currency_unsure') ||
      ((code === 'missing' || code === 'names_nothing') &&
        ((isAlone && (field === null || field === DAY_OF.holding)) ||
          (field !== null && (values.get(field) ?? null) !== null)));
    const findings = [...from.findings.filter((finding) => !isSettled(finding)), ...said];
    const row: BookReadRow = {
      ...known,
      values: Object.fromEntries(values),
      cells: Object.fromEntries(cells),
      findings,
      ...(isSaid || unsaid === undefined ? {} : { unsaid }),
    };
    return { opened: { from, row, isAlone, left }, others };
  }

  /** The rows a sheet gives itself. */
  own(sheet: string): readonly Opened[] {
    return this.opened.get(sheet) ?? [];
  }

  /** The rows of one sheet that nothing was taken from, and why. */
  unmet(sheet: string): { row: BookReadRow; reason: string }[] {
    const own = new Set(this.own(sheet).map(({ from }) => from));
    return this.rowsOf(sheet).flatMap((row) =>
      this.met.has(row) || own.has(row)
        ? []
        : [{ row, reason: this.unclear.get(row) ?? NO_FIGURES }],
    );
  }

  /** The rows of one sheet. */
  rowsOf(sheet: string): readonly BookReadRow[] {
    return this.sheets.get(sheet)?.rows ?? [];
  }
}
