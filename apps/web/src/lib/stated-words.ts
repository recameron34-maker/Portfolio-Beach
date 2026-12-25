import type { FundCommitmentRow, ReportedValue, StatementBeside } from '@pb/contracts';
import { formatDate, formatMoneyM, formatMoneyMIn, formatPct, joinList } from './format.js';
import { differs } from './value-words.js';

/*
 * What a source states of a position, and how that stands to what is on record on the same date,
 * in words (docs/06 section 2, "As stated"; docs/08 section 18). The amounts are the API's.
 */

/** What each kind of source is called within a sentence, as on the page where a file is added. */
export const SOURCE_NAMES: Readonly<Record<StatementBeside['source'], string>> = {
  capital_account: 'capital account statement',
  schedule: 'holdings schedule',
};

type Apart = StatementBeside['apart'][number];

const FIGURES: Readonly<Record<Apart['figure'], string>> = {
  paid_in: 'paid in',
  received: 'received',
};

function apartWords({ figure, by, onRecord, heldOn }: Apart, currency: string): string {
  const amount = formatMoneyMIn(by, currency);
  const what = FIGURES[figure];
  if (onRecord === 'more') return `${amount} more is on record as ${what} than it states.`;
  const some = `${amount} of what it states as ${what}`;
  if (onRecord === 'as_fees') return `${some} is on record as fees and expenses.`;
  if (onRecord === 'later')
    return `${some} moved after its date: the payments on record add up to it from ${formatDate(heldOn)}.`;
  return `${some} is not on record.`;
}

/**
 * What a reader who compares the two lines has to know: each difference of more than 2% and what
 * it comes from, and that our own multiple rests on stated totals where payments are missing. A
 * statement is in the currency of its position, and so are these words.
 */
export function besideWords(said: StatementBeside): string[] {
  return [
    ...said.apart.map((apart) => apartWords(apart, said.currency)),
    ...(said.payments === 'stated' && said.ours.multiple !== null
      ? ['The multiple of our record counts what is stated, not only the payments on record.']
      : []),
  ];
}

/**
 * The line under a value that a source states and no mark of ours stands behind, as of a client's
 * own commitment (docs/08 rule 18.9).
 */
export function statedValueBasis(
  { amount, date, paidInSince, receivedSince, usedUp }: ReportedValue,
  source: StatementBeside['source'],
): string {
  const from = `${formatDate(date)}, ${SOURCE_NAMES[source]}`;
  if (Number(paidInSince) === 0 && Number(receivedSince) === 0) return `Stated for ${from}`;
  const stated = `${formatMoneyM(amount)} stated for ${from}`;
  return usedUp
    ? `No value left: ${formatMoneyM(receivedSince)} received since the ${stated}`
    : `${stated}, with the payments since`;
}

/**
 * The statement that says what may still be called of a fund, brought to today by the payments
 * since (docs/08 rule 18.7): the one the totals beside it are from, or while payments are missing
 * the latest that gives it. Null where none does, and it is worked out from what was called.
 */
export function openBasis(
  { payments, stated, unfunded }: Pick<FundCommitmentRow, 'payments' | 'stated' | 'unfunded'>,
  statements: readonly StatementBeside[],
): string | null {
  if (payments === 'dated' || unfunded === null) return null;
  const from = statements.find((said) =>
    payments === 'missing'
      ? said.stated.unfunded !== null
      : said.asOf === stated?.asOf && said.source === stated.source,
  );
  if (from === undefined || from.stated.unfunded === null) return null;
  const words = payments === 'missing' ? 'From the latest statement that gives it,' : 'Stated for';
  const since = differs(unfunded, from.stated.unfunded) ? ', with the payments since' : '';
  return `${words} ${formatDate(from.asOf)}${since}`;
}

/** What a source states besides the figures the two lines compare; null when that is nothing. */
export function alsoStated({ stated, ours, currency }: StatementBeside): string | null {
  const money = (amount: string | null): string => formatMoneyMIn(amount, currency);
  const { committed, cost, recallable, ownership, ...compared } = stated;
  const { paidIn } = compared;
  const parts = [
    ...(committed === null
      ? []
      : [
          `a commitment of ${money(committed)}${
            differs(committed, ours.committed) ? ` (${money(ours.committed)} on record)` : ''
          }`,
        ]),
    ...(cost === null || (paidIn !== null && !differs(cost, paidIn))
      ? []
      : [`a cost of ${money(cost)}`]),
    ...(recallable === null ? [] : [`${money(recallable)} that may be called again`]),
    ...(ownership === null ? [] : [`ownership of ${formatPct(ownership)}`]),
  ];
  const also = Object.values(compared).some((figure) => figure !== null) ? 'also ' : '';
  return parts.length === 0 ? null : `It ${also}states ${joinList(parts)}.`;
}
