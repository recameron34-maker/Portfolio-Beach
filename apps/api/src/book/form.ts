import { STALE_ROW_VERSION_CODE } from '@pb/contracts';
import type { BookChange, BookFinding, BookKind, BookValues } from '@pb/contracts';
import { opensAloneInForm } from '@pb/validation';
import type { BookLists } from '@pb/validation';
import { DEAL_TAKEN } from '@pb/workflows';
import { ProblemError } from '../common/problem.js';
import { FLOW_FIELDS } from './flows.js';
import { NAMING, POSITION_FIGURES } from './model.js';
import type { PlannedRow } from './model.js';
import { RATE_DOUBTS } from './plan-exchange-rates.js';
import { HELD_FIGURES } from './plan-held.js';
import type { RowInput } from './plan.js';
import { STATED_FIGURES } from './stated.js';
import { checkValues, missingFrom } from './values.js';

/*
 * A form as a row of the book (decision 0041, D6). Laid over the record it changes, it need not
 * send what does not change: what it leaves out stays as the record has it. The figures of a
 * date stay with that date, so a form that names another date starts from none; and a figure
 * that is moved to another investment is named by what the form sends, not by where it was.
 */

export interface Form {
  kind: BookKind;
  /** What the form sends, as it was typed. */
  sent: BookValues;
  /** The record it changes, as the forms show it; null for a new one. */
  held: BookValues | null;
}

/** Kept with the date they were stated at and not with the record (mon.position_statement, mon.fund_holding_value). */
const isDated = (kind: BookKind, field: string): boolean =>
  (kind === 'fund_holding' && HELD_FIGURES.has(field)) ||
  (kind === 'holding' && (field === 'note' || STATED_FIGURES.has(field))) ||
  (kind === 'commitment' &&
    field !== 'committed' &&
    (field === 'note' || STATED_FIGURES.has(field)));

export function rowOfForm(
  { kind, sent, held }: Form,
  lists: BookLists,
): Pick<RowInput, 'given' | 'values' | 'findings'> {
  const checked = checkValues(kind, sent, lists);
  const given = new Set(Object.keys(sent));
  // Only a new investment can be opened by itself: what is on record is changed by what is given.
  const isOpenedAlone = held === null ? opensAloneInForm : (): boolean => false;
  const lacks = (values: BookValues, said: readonly BookFinding[] = []): BookFinding[] =>
    missingFrom(kind, values, said, isOpenedAlone);
  if (held === null)
    return {
      given,
      values: checked.values,
      findings: [...checked.findings, ...lacks(checked.values, checked.findings)],
    };
  const date = checked.values.asOf ?? null;
  const another = date !== null && date !== held.asOf;
  const values: BookValues = {};
  for (const [field, value] of Object.entries(held))
    values[field] = given.has(field)
      ? (checked.values[field] ?? null)
      : another && isDated(kind, field)
        ? null
        : value;
  if (POSITION_FIGURES.has(kind)) nameAnew(values, given);
  if (kind === 'security') inStep(values, given);
  if (kind === 'deal') endsAnew(values, given);
  // What the record itself lacks is no fault of the form, unless the form is there to add it.
  const lacked = new Set(another ? [] : lacks(held).map((f) => f.message));
  const missing = lacks(values, checked.findings);
  return {
    given,
    values,
    findings: [...checked.findings, ...missing.filter((f) => !lacked.has(f.message))],
  };
}

/** What the record says of a figure's place and its amount, once the form says one of them another way. */
function nameAnew(values: BookValues, given: ReadonlySet<string>): void {
  const drop = (fields: readonly string[]): void => {
    for (const field of fields) if (!given.has(field)) values[field] = null;
  };
  // A number names the investment alone, and any other name takes the place of the old number.
  if (given.has('investmentNumber') && (values.investmentNumber ?? null) !== null) drop(NAMING);
  else if (NAMING.some((field) => given.has(field))) drop(['investmentNumber']);
  // An investment is found by its company, whatever fund it is held through.
  if (NAMING.some((field) => given.has(field)) && (values.company ?? null) !== null)
    drop(['fund', 'client']);
  // The column that is filled says what an amount is; the one amount it had says no more.
  if (FLOW_FIELDS.some((field) => field !== 'amount' && given.has(field)))
    drop(['amount', 'flowType']);
}

/**
 * What a class of shares says in two ways: the shares, their cost and the cost of one, and what one
 * converts into. The one the form leaves as it was gives way to the one it says.
 */
function inStep(values: BookValues, given: ReadonlySet<string>): void {
  const says = (field: string): boolean => given.has(field) && (values[field] ?? null) !== null;
  const drop = (field: string): void => {
    if (!given.has(field)) values[field] = null;
  };
  if (says('costPerShare')) drop('cost');
  else if (given.has('sharesHeld') || given.has('cost')) drop('costPerShare');
  // With the shares goes what they cost.
  if (given.has('sharesHeld') && !says('sharesHeld')) drop('cost');
  if (says('conversionPrice')) drop('conversionRatio');
  if (says('conversionRatio')) drop('conversionPrice');
}

/**
 * How a deal ended is said by its outcome and by its stage: the one the form leaves as it was gives
 * way to the one it says. With another outcome goes what was said of the last one: the note of its
 * step, and why it was passed or what we received.
 */
function endsAnew(values: BookValues, given: ReadonlySet<string>): void {
  const drop = (fields: readonly string[]): void => {
    for (const field of fields) if (!given.has(field)) values[field] = null;
  };
  if (given.has('outcome'))
    drop(['stage', 'note', values.outcome === DEAL_TAKEN ? 'passReason' : 'receivedAmount']);
  else if (given.has('stage')) drop(['outcome']);
}

/**
 * A form writes over what its writer saw, and over nothing else: a field that somebody changed
 * after the form was opened is shown again first.
 */
export function requireAsShown(
  shown: BookValues,
  held: BookValues,
  changes: readonly BookChange[],
): void {
  const other = Object.keys(shown).filter(
    (key) => (held[key] ?? null) !== shown[key] && changes.some(({ field }) => field === key),
  );
  if (other.length === 0) return;
  throw new ProblemError(
    412,
    STALE_ROW_VERSION_CODE,
    'Someone changed the record after the form was opened, so nothing was written.',
    other.map((key) => ({
      path: `values.${key}`,
      message: 'Someone changed this after the form was opened. Look at what it is now.',
    })),
  );
}

/**
 * What was typed and looks like a slip is asked about before it counts, for the one figure that
 * every total stands on: an exchange rate. A file shows the same before it is added. Nothing of the
 * form was kept, and it is saved as it is once the person says that it is right (`confirmed`).
 */
export function askFirst({ effect, findings }: PlannedRow, sent: BookValues): void {
  if (effect === 'unchanged') return;
  const doubts = findings.flatMap(({ code, field, message }) =>
    RATE_DOUBTS.has(code) && field !== null && field in sent
      ? [{ path: `values.${field}`, message }]
      : [],
  );
  const [first] = doubts;
  if (first === undefined) return;
  throw new ProblemError(422, 'workflow-precondition', first.message, [
    ...doubts,
    { path: 'confirmed', message: 'If it is right as it is, save it as typed.' },
  ]);
}

/** What a form has to have corrected, each beside its field. Nothing of it was kept. */
export function toCorrect(findings: readonly BookFinding[]): ProblemError {
  const errors = findings
    .filter((f) => f.severity === 'error')
    .map((f) => ({ path: f.field === null ? 'values' : `values.${f.field}`, message: f.message }));
  return new ProblemError(
    400,
    'validation',
    errors.length === 1 ? errors[0]?.message : 'Some of what was entered needs another look.',
    errors,
  );
}
