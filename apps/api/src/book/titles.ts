import type { BookKind, BookValues } from '@pb/contracts';
import type { BookLists } from '@pb/validation';
import { fmtDate } from '../common/dates.js';
import { joinList } from '../common/format.js';
import { partsOf } from './flows.js';
import { FIGURE_KINDS, entityName, holderName } from './model.js';
import type { DraftRow, Text } from './model.js';
import { legible } from './values.js';

/* One line that names a row or a record: the same words in a file, a form's list and the audit trail. */

const label = (lists: BookLists, domain: string, code: Text): string | null =>
  code === null ? null : (lists.get(domain)?.find((t) => t.code === code)?.label ?? code);

const joined = (...parts: (string | null | undefined)[]): string =>
  parts.filter((part) => part !== null && part !== undefined && part !== '').join(', ');

/** What a row is about as it writes it, when it is not linked to anything. */
function asWritten(kind: BookKind, values: Readonly<Record<string, Text>>): string {
  if (kind === 'fund_holding')
    return `${values.company ?? 'A company'} held by ${values.fund ?? 'a fund'}`;
  const ofFund = FIGURE_KINDS.has(kind) && (values.company ?? null) === null;
  if (kind === 'commitment' || (ofFund && (values.fund ?? null) !== null))
    return joined(
      `${values.fund ?? 'A fund'} for ${values.vehicle ?? 'a vehicle'}`,
      values.client ?? null,
    );
  const what =
    (kind === 'deal' ? values.name : null) ??
    values.company ??
    values.fund ??
    values.name ??
    values.fullName ??
    values.sponsor ??
    values.client ??
    values.investmentNumber ??
    null;
  const vehicle = values.vehicle ?? null;
  if (what === null) return vehicle ?? 'No name';
  return vehicle === null ? what : `${what} in ${vehicle}`;
}

/** The date a figure is about, by the field that gives it. */
const DATE_OF: Partial<Record<BookKind, string>> = {
  cash_flow: 'date',
  mark: 'asOf',
  statement: 'asOf',
  quarter: 'periodEnd',
  notice: 'dueDate',
  base_case: 'caseDate',
  base_case_year: 'periodEnd',
  security: 'termsFrom',
  reserve: 'asOf',
  limit: 'asOf',
};

/** What moved: every amount of the row by its type, or the type alone when there is none. */
function flowTypes(values: BookValues, lists: BookLists): string | null {
  const types = partsOf(values).flatMap((part) => label(lists, 'flow_type', part.type) ?? []);
  return types.length > 0 ? joinList(types) : label(lists, 'flow_type', values.flowType ?? null);
}

/** What a figure is, beside whose it is and its date. */
function whatOf(kind: BookKind, values: BookValues, lists: BookLists): string | null {
  if (kind === 'cash_flow') return flowTypes(values, lists);
  if (kind === 'notice') return label(lists, 'notice_type', values.noticeType ?? null);
  if (kind === 'limit') return label(lists, 'limit_measure', values.measure ?? null);
  if (kind === 'security') return values.securityClass ?? null;
  if (kind !== 'security_right') return null;
  return joined(values.securityClass, label(lists, 'right_type', values.rightType ?? null));
}

export function titleOf(
  row: Pick<DraftRow, 'kind' | 'subject' | 'holders' | 'values'>,
  lists: BookLists,
): string {
  const { subject, values, holders } = row;
  const several = row.kind === 'quarter' && holders.length > 1;
  const what =
    several || subject === null
      ? several
        ? (values.company ?? asWritten(row.kind, values))
        : asWritten(row.kind, values)
      : subject.kind === 'base_case'
        ? holderName(subject.position)
        : entityName(subject);
  const date = values[DATE_OF[row.kind] ?? ''] ?? null;
  const type = whatOf(row.kind, values, lists);
  const when =
    date === null ? (row.kind === 'commitment_plan' ? values.year : null) : fmtDate(date);
  return legible(joined(what, type, when).slice(0, 400));
}
