import { D } from '@pb/calc';
import { FIELD_OF_LINE, uuid } from '@pb/contracts';
import type { CheckedLine, CheckedStatement, StatementsAgainstRecord } from '@pb/contracts';
import { bookField } from '@pb/validation';
import type { Tone } from '../../components/ui.js';
import { formatDate, joinList } from '../../lib/format.js';
import { SOURCE_NAMES } from '../../lib/stated-words.js';
import { tableFile } from '../../lib/table-file.js';
import type { TableFile } from '../../lib/table-file.js';
import { amountText, count, lowerFirst } from './book.js';

/*
 * A statement against our record, in words (docs/08 section 28, decision 0041 D41). Which lines
 * differ, by how much and why is the API's to say; how it is shown is said here.
 */

/** The three lists of the page, in the order a person goes through them. */
export const GROUPS = ['differs', 'open', 'agrees'] as const;
export type Group = (typeof GROUPS)[number];

export const GROUP_WORDS: Readonly<Record<Group, { title: string; about: string | null }>> = {
  differs: {
    title: 'Differs from our record',
    about:
      'Nothing is corrected here. If our record is wrong, put it right in its own form. If the statement is wrong, ask whoever sent it.',
  },
  open: {
    title: 'Could not be compared in full',
    about: 'Our record lacks something these lines are compared with. What it has agrees.',
  },
  agrees: { title: 'Agrees with our record', about: null },
};

const isOpen = ({ answer }: CheckedLine): boolean => answer === 'not_compared';

export const groupOf = ({ differs, lines }: CheckedStatement): Group =>
  differs > 0 ? 'differs' : lines.some(isOpen) ? 'open' : 'agrees';

/** What the form of a statement calls the line. */
export const lineName = ({ line }: Pick<CheckedLine, 'line'>): string =>
  bookField('statement', FIELD_OF_LINE[line])?.label ?? line;

/** The head of the column with what was stated. */
export const SAID_BY: Readonly<Record<CheckedStatement['source'], string>> = {
  capital_account: 'Statement',
  schedule: 'Schedule',
};

/** "Sep 30, 2026, capital account statement". */
export const ofWhich = ({ asOf, source }: Pick<CheckedStatement, 'asOf' | 'source'>): string =>
  `${formatDate(asOf)}, ${SOURCE_NAMES[source]}`;

/** What came of a statement, in a few words beside its name. */
export function resultOf(said: CheckedStatement): { tone: Tone; words: string } {
  const { differs, lines } = said;
  if (differs > 0)
    return {
      tone: 'watch',
      words: differs === 1 ? '1 line differs' : `${count(differs)} lines differ`,
    };
  const open = lines.filter(isOpen);
  if (open.length === 0)
    return { tone: 'good', words: lines.length === 1 ? 'Its line agrees' : 'Every line agrees' };
  return {
    tone: 'neutral',
    words:
      open.length === lines.length
        ? 'Nothing to compare it with'
        : `${count(lines.length - open.length)} of ${count(lines.length)} lines compared`,
  };
}

/** The lines our record says nothing to compare with of, named where the lines themselves are folded. */
export function openWords({ lines }: CheckedStatement): string | null {
  const open = lines.filter(isOpen);
  return open.length === 0
    ? null
    : `Not compared: ${joinList(open.map((line) => lowerFirst(lineName(line))))}.`;
}

/** The line itself: by how much the statement gives more or less, or that the two are the same. */
export function differenceOf(line: CheckedLine, currency: string): string {
  if (line.answer === 'not_compared') return 'Not compared';
  if (line.answer === 'agrees' || line.difference === null) return 'Agrees';
  const apart = D(line.difference);
  return `${amountText(apart.abs().toFixed(), currency)} ${apart.isNegative() ? 'less' : 'more'}`;
}

const ANSWERS: Readonly<Record<CheckedLine['answer'], string>> = {
  differs: 'Differs',
  agrees: 'Agrees',
  not_compared: 'Not compared',
};

/**
 * Every line the page shows as one file (decision 0041, D31), a row for each and in the page's
 * order: of every account, or of the one it is opened for.
 */
export function statementsFile(
  { asOf, items }: StatementsAgainstRecord,
  account?: string,
): TableFile {
  const shown = GROUPS.flatMap((group) => items.filter((said) => groupOf(said) === group));
  const [one] = items;
  return tableFile(
    'statements',
    [
      ['Company or fund', 'text', ({ said }) => said.name],
      ['Investment', 'text', ({ said }) => said.number],
      ['Vehicle', 'text', ({ said }) => said.vehicleName],
      ['Client', 'text', ({ said }) => said.clientName],
      ['As of', 'day', ({ said }) => said.asOf],
      ['Source', 'text', ({ said }) => SOURCE_NAMES[said.source]],
      ['Currency', 'text', ({ said }) => said.currency],
      ['Line', 'text', ({ line }) => lineName(line)],
      ['Stated', 'money', ({ line }) => line.stated],
      ['Our record', 'money', ({ line }) => line.ours],
      ['Difference', 'money', ({ line }) => line.difference],
      ['Result', 'text', ({ line }) => ANSWERS[line.answer]],
      ['What ours is', 'text', ({ line }) => line.says],
    ],
    (account === undefined ? shown : items).flatMap((said) =>
      said.lines.map((line) => ({ said, line })),
    ),
    {
      asOf,
      ...(account === undefined
        ? {}
        : { filters: { account }, narrowed: [['Account', one?.name ?? 'One account']] }),
    },
  );
}

/** Whether a payment that is not on record would explain a line: more was stated than we have. */
const PAYMENTS: ReadonlySet<CheckedLine['line']> = new Set([
  'contributions',
  'distributions',
  'paid_in',
  'received',
]);
const PAID_IN: ReadonlySet<CheckedLine['line']> = new Set(['contributions', 'paid_in']);

/**
 * The type of the payment that would explain what differs, or null where none would. A missing
 * payment is the usual reason, so its form is offered; its amount and day are the person's to give.
 */
export function paymentMissing({
  lines,
}: CheckedStatement): 'contribution' | 'distribution' | null {
  const short = lines.find(
    ({ line, answer, difference }) =>
      answer === 'differs' && PAYMENTS.has(line) && difference !== null && D(difference).gt('0'),
  );
  if (short === undefined) return null;
  return PAID_IN.has(short.line) ? 'contribution' : 'distribution';
}

/** How many of the accounts on record have something to compare, and what came of it. */
export function leadWords({ accounts, items }: StatementsAgainstRecord): string {
  const [n, all] = [items.length, count(accounts)];
  if (accounts === 1) return 'The one account on record has a statement to compare.';
  return n === accounts
    ? `Each of the ${all} accounts on record has a statement to compare. The latest of each is shown.`
    : `${count(n)} of ${all} accounts on record ${n === 1 ? 'has' : 'have'} a statement to compare. The latest of each is shown.`;
}

/** What the address of the page may say: the one account whose statements are all shown. */
export function parseStatementsSearch(search: Record<string, unknown>): { account?: string } {
  const account = uuid.safeParse(search.account);
  return account.success ? { account: account.data } : {};
}
