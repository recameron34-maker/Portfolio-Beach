import type { UnderwritingHeld, UnderwritingWaitingCase } from '@pb/contracts';
import { ApiError } from '../../api/client.js';
import { describeActionError } from '../../app/mutations.js';
import { formatDate, plural } from '../../lib/format.js';
import type { FileColumn } from '../../lib/table-file.js';
import { byLine } from '../deal/underwriting.js';

/*
 * The words of the base cases that wait for a second person (docs/04 M9, docs/18 section 13).
 */

export const WAITING_TITLE = 'Base cases to confirm';

/**
 * To the owner of a private portal, who loads the book alone: the second person is the owner's own
 * other seat (decision 0041, D5), and the audit trail says so.
 */
export const SECOND_LOOK =
  'If you work alone, choose "Take a second look" beside your name and confirm them here.';

/** What confirms every case the reader may confirm, with how many of those listed that is. */
export const confirmAllLabel = (mine: number, all: number): string =>
  mine === all ? `Confirm all ${mine}` : `Confirm ${mine} of ${all}`;

/** Which of the list are not confirmed with the others, said before they are. */
export const leftOutWords = (n: number): string | null =>
  n === 0 ? null : `${n} of the list ${n === 1 ? 'is' : 'are'} left out. The list says why.`;

export const confirmedWords = (cases: readonly UnderwritingWaitingCase[]): string => {
  const [only] = cases;
  return cases.length === 1 && only !== undefined
    ? `The base case of ${only.companyName} is confirmed`
    : `${plural(cases.length, 'base case')} confirmed`;
};

/** Why none was confirmed: a list that is out of date says so, and is read again by then. */
export const notConfirmed = (error: unknown): string =>
  error instanceof ApiError && error.status === 412
    ? 'Nothing was confirmed: a base case changed since you opened this list. It is up to date now, so look it over again.'
    : `Confirm: ${describeActionError(error)}`;

/** In place of the button of a case the reader cannot confirm. */
export const HELD_WORDS: Readonly<Record<UnderwritingHeld, string>> = {
  role: '',
  own_figures: 'Entered by you',
  no_source: 'Names no source',
  plan_past_exit: 'Plan past its exit',
};

/** What moves each of those on, said once under the list. */
export function heldLines(cases: readonly UnderwritingWaitingCase[]): string[] {
  const n = (held: UnderwritingHeld): number => cases.filter((one) => one.held === held).length;
  const isOne = cases.length === 1;
  const lines: string[] = [];
  const own = n('own_figures');
  if (own > 0) {
    const figures = isOne
      ? 'its figures'
      : `the figures of ${own === cases.length ? `all ${own}` : `${own} of these`}`;
    lines.push(`You entered ${figures}. A second person confirms ${own === 1 ? 'it' : 'them'}.`);
  }
  const bare = n('no_source');
  if (bare > 0)
    lines.push(
      `${isOne ? 'It' : bare} ${bare === 1 ? 'names' : 'name'} no source. Open the investment and edit the draft: name its document, or say where the model is kept.`,
    );
  const late = n('plan_past_exit');
  if (late > 0)
    lines.push(
      `${isOne ? 'It' : late} ${late === 1 ? 'has' : 'have'} a year of the plan after the planned exit. Open the investment and correct one of the two dates.`,
    );
  return lines;
}

/** What a Draft would do to a case that stands: nothing is said of a first one. */
export function whatItIs({ kind, caseDate }: UnderwritingWaitingCase['case']): string | null {
  if (kind === 'entry') return null;
  return kind === 'correction'
    ? `Corrects the case of ${formatDate(caseDate)}`
    : 'A new underwriting';
}

/** The list as a file: a row for each case, with how many dates its plan has. */
export const WAITING_FILE: readonly FileColumn<UnderwritingWaitingCase>[] = [
  ['Company', 'text', (one) => one.companyName],
  ['Investment', 'text', (one) => one.investmentNumber],
  ['Vehicle', 'text', (one) => one.vehicleName],
  ['Case date', 'day', (one) => one.case.caseDate],
  ['What it is', 'text', (one) => whatItIs(one.case) ?? 'The first case'],
  ['Planned exit', 'day', (one) => one.case.plannedExitDate],
  ['Exit multiple', 'multiple', (one) => one.case.exitMultiple],
  ['Gross MOIC', 'multiple', (one) => one.case.grossMoic],
  ['Gross IRR', 'percent', (one) => one.case.grossIrr],
  ['Dates of its plan', 'count', (one) => one.case.points.length],
  ['Entered by', 'text', (one) => byLine(one.case.enteredBy, one.case.enteredAt)],
  ['What it waits for', 'text', (one) => (one.held === null ? null : HELD_WORDS[one.held])],
];

/** What opens or closes the plans of the whole list, which may be a list of one. */
export const plansLabel = (isOpen: boolean, cases: number): string =>
  `${isOpen ? 'Hide' : 'Show'} ${cases === 1 ? 'its plan' : 'every plan'}`;

/** What the button that opens the rest of a case says: how much of a plan there is to look at. */
export const planLabel = (points: number): string =>
  points === 0 ? 'No plan dates' : plural(points, 'plan date');
