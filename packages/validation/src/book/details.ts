import type { BookFinding } from '@pb/contracts';
import { normalizeName } from '../linking.js';
import { opensAlone } from './kinds.js';
import type { BookReadRow } from './reading.js';
import { say } from './say.js';

/*
 * A sheet that lists investments with facts about them and no figure, beside the schedule that has
 * the figures (decision 0041, D7). Its facts are not records of their own: each fills the gaps of
 * the rows of the same investment, and the cell it came from is named with its sheet. An investment
 * without a row in any schedule, as one that was sold years ago, is a row of its own (D8).
 */

/** What tells an investment: its number, or its company and the vehicle that holds it. */
export interface Identity {
  investmentNumber: string | null;
  company: string | null;
  vehicle: string | null;
}

/** What figures have of themselves: another sheet gives them neither their day nor their currency. */
export const OF_THE_FIGURES: ReadonlySet<string> = new Set(['asOf', 'currency']);

export interface Detail {
  sheet: string;
  row: BookReadRow;
}

const has = ({ values }: BookReadRow, field: string): boolean => (values[field] ?? null) !== null;

/** Whether a row says enough of an investment to open it without a figure, once its names are given. */
const canOpen = (row: BookReadRow): boolean =>
  opensAlone(
    'holding',
    (key) => has(row, key) || row.findings.some((f) => f.severity === 'error' && f.field === key),
  );

/** Of rows that are taken for their investment alone, since no figure is given for it. */
export const WITHOUT_FIGURES = 'without_figures';
export function withoutFigures(rows: number): BookFinding[] {
  if (rows === 0) return [];
  const each =
    rows === 1 ? '1 row states no figure and is' : `${rows} rows state no figure and are each`;
  const message = `${each} taken for the investment alone. What was paid in and what it is worth come from other rows, or later.`;
  return [say(WITHOUT_FIGURES, 'note', message)];
}

const NO_FIGURES =
  'No sheet of this file gives figures for this investment. With its vehicle and its investment date it goes in without them.';
const UNCLEAR =
  'More than one row here could be of the figures for it, so none is used. Give its vehicle or its ID beside the figures.';

export class Details {
  private readonly rows: Detail[] = [];
  private readonly byNumber = new Map<string, Detail>();
  private readonly byCompany = new Map<string, Detail[]>();
  private readonly met = new Set<BookReadRow>();
  /** Rows of which more than one could be of the same figures. */
  private readonly unclear = new Set<BookReadRow>();

  add(sheet: string, rows: readonly BookReadRow[]): void {
    for (const row of rows) {
      const detail = { sheet, row };
      const { investmentNumber, company } = row.values;
      this.rows.push(detail);
      const number = normalizeName(investmentNumber ?? '');
      if (number !== '' && !this.byNumber.has(number)) this.byNumber.set(number, detail);
      const name = normalizeName(company ?? '');
      if (name !== '') this.byCompany.set(name, [...(this.byCompany.get(name) ?? []), detail]);
    }
  }

  /** The facts of an investment, or null when no sheet or more than one row could be of it. */
  of({ investmentNumber, company, vehicle }: Identity): Detail | null {
    const number = normalizeName(investmentNumber ?? '');
    const byNumber = number === '' ? undefined : this.byNumber.get(number);
    if (byNumber !== undefined) return byNumber;
    const held = normalizeName(vehicle ?? '');
    const named = (this.byCompany.get(normalizeName(company ?? '')) ?? []).filter(({ row }) => {
      const other = normalizeName(row.values.vehicle ?? '');
      const own = normalizeName(row.values.investmentNumber ?? '');
      return (held === '' || other === '' || held === other) && (number === '' || own === '');
    });
    if (named.length > 1) for (const { row } of named) this.unclear.add(row);
    return named.length === 1 ? (named[0] ?? null) : null;
  }

  /** The same facts, for rows that are left out: what those take is not remembered here. */
  apart(): Details {
    const apart = new Details();
    for (const { sheet, row } of this.rows) apart.add(sheet, [row]);
    return apart;
  }

  /** Remembers that a row of figures took the facts of this one. */
  meet({ row }: Detail): void {
    this.met.add(row);
  }

  /** The rows of one sheet that no row of figures took anything from, and why. */
  unmet(sheet: string): { row: BookReadRow; reason: string }[] {
    return this.rowsOf(sheet).flatMap((row) => {
      if (this.met.has(row)) return [];
      return { row, reason: this.unclear.has(row) ? UNCLEAR : NO_FIGURES };
    });
  }

  /**
   * The rows a sheet gives itself: of the investments that no schedule has figures for. In a file
   * without any it is the list of the investments, and a row that says too little says so.
   */
  own(sheet: string, hasFigures: boolean): BookReadRow[] {
    const rows = this.rowsOf(sheet);
    if (!hasFigures) return rows.some(canOpen) ? rows : [];
    return rows.filter(
      (row) =>
        !this.met.has(row) &&
        !this.unclear.has(row) &&
        has(row, 'company') &&
        has(row, 'vehicle') &&
        canOpen(row),
    );
  }

  /** The rows of one sheet. */
  rowsOf(sheet: string): BookReadRow[] {
    return this.rows.flatMap((one) => (one.sheet === sheet ? [one.row] : []));
  }
}
