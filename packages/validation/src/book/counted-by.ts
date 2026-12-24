import type { BookKind } from '@pb/contracts';
import { isMoney } from './columns.js';
import type { BookField } from './kinds.js';
import { DAY_OF, IDENTITY } from './sections.js';

/*
 * What the rows of a sheet are counted and added up by in its control totals (decision 0041,
 * D23): the day their figures are of, for movements their type and the year they fall in, for a plan
 * its years, and always the currency and the vehicle. One place, for the reader keeps the same of a
 * row left out.
 */

/** The fields that part the rows of a kind, by key. */
export interface CountedBy {
  /** The day figures are of: each day has a sum of its own. */
  day?: string;
  /** The day of a movement, or what a plan is for: they are added up by year, for a ledger has hundreds. */
  date?: string;
  /** What a movement is: money paid in and money that came back are never one sum. */
  type?: string;
}

const OF_MOVEMENTS: Partial<Record<BookKind, CountedBy>> = {
  cash_flow: { date: 'date', type: 'flowType' },
  notice: { date: 'dueDate', type: 'noticeType' },
};
const OF_PLANS: Partial<Record<BookKind, CountedBy>> = {
  commitment_plan: { date: 'year' },
  base_case_year: { date: 'periodEnd' },
};

export function countedBy(kind: BookKind): CountedBy {
  const day = DAY_OF[kind];
  return OF_MOVEMENTS[kind] ?? OF_PLANS[kind] ?? (day === undefined ? {} : { day });
}

/** Whether the totals of a sheet need a field of its rows: to add up, to part them by, or to name one. */
export function isInTotals(kind: BookKind, field: BookField): boolean {
  const { day, date, type } = countedBy(kind);
  return (
    isMoney(field) ||
    field.type === 'currency' ||
    IDENTITY[kind].includes(field.key) ||
    ['vehicle', day, date, type].includes(field.key)
  );
}
