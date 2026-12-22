import { normalizeName } from '../linking.js';
import type { BookReadRow } from './reading.js';

/*
 * A sheet that lists investments with facts about them and no figure, beside the schedule that has
 * the figures (decision 0041, D7). Its facts are not records of their own: each fills the gaps of
 * the rows of the same investment, and the cell it came from is named with its sheet.
 */

/** What tells an investment: its number, or its company and the vehicle that holds it. */
export interface Identity {
  investmentNumber: string | null;
  company: string | null;
  vehicle: string | null;
}

export interface Detail {
  sheet: string;
  row: BookReadRow;
}

export class Details {
  private readonly rows: Detail[] = [];
  private readonly byNumber = new Map<string, Detail>();
  private readonly byCompany = new Map<string, Detail[]>();
  private readonly met = new Set<BookReadRow>();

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
    return named.length === 1 ? (named[0] ?? null) : null;
  }

  /** Remembers that a row of figures took the facts of this one. */
  meet({ row }: Detail): void {
    this.met.add(row);
  }

  /** The rows of one sheet that no row of figures is for. */
  unmet(sheet: string): BookReadRow[] {
    return this.rows.flatMap((one) =>
      one.sheet === sheet && !this.met.has(one.row) ? [one.row] : [],
    );
  }
}
