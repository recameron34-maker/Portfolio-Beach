import { D } from '@pb/calc';
import type { LineBasis, LineCheck, LineReason, StatementLine, StatementSource } from '@pb/calc';
import { fmtDate } from '../common/dates.js';
import { fmtAmount } from '../common/format.js';

/*
 * What a line of a statement and our record say to each other, in words (docs/08 section 28): what
 * ours is, what sets the two apart, or why they are not compared. The page shows the two amounts
 * in its columns and `says` under them; the question before an approval and the exception after it
 * give the amounts too (`lineInFull`).
 */

/** What each source is called within a sentence. */
const SOURCE_WORDS: Readonly<Record<StatementSource, string>> = {
  capital_account: 'statement',
  schedule: 'schedule',
};

/** Each line within a sentence, before its amount. */
const LINE_WORDS: Readonly<Record<StatementLine, string>> = {
  committed: 'a commitment',
  opening: 'an opening balance',
  contributions: 'contributions in the period',
  distributions: 'distributions in the period',
  paid_in: 'contributions to date',
  received: 'distributions to date',
  recallable: 'recallable distributions to date',
  unfunded: 'an unfunded amount',
  closing: 'a closing balance',
};

const joined = (parts: readonly (string | null)[]): string | null => {
  const said = parts.filter((part) => part !== null);
  return said.length === 0 ? null : said.join(' ');
};

function paymentsWords(line: StatementLine, from: string | null, to: string): string {
  if (from !== null) return `Ours are the payments on record from ${fmtDate(from)} to ${to}.`;
  return line === 'unfunded'
    ? `Ours is the commitment less the payments on record to ${to}.`
    : `Ours are the payments on record to ${to}.`;
}

/** What stands behind our figure of a line. */
function basisWords({ line, basis, from, to }: LineCheck): string | null {
  if (basis === null || to === null) return null;
  const day = fmtDate(to);
  const words: Record<LineBasis, () => string | null> = {
    commitment: () => null,
    statement: () => `Ours is the closing balance of the statement for ${day}.`,
    mark: () => `Ours is the value on record for ${day}.`,
    payments: () => paymentsWords(line, from, day),
    statement_and_payments: () =>
      `Ours is what was stated for ${from === null ? 'an earlier day' : fmtDate(from)}, with the payments on record since, to ${day}.`,
  };
  return words[basis]();
}

/** What the notices due in the period come to, where that helps to find a payment. */
function noticeWords({ because, noticed }: LineCheck, source: string): string | null {
  if (because === 'as_noticed')
    return `The notices due in that time come to what the ${source} gives: the payment of one of them is not on record, or not with that amount and day.`;
  return noticed === null ? null : `The notices due in that time come to ${fmtAmount(noticed)}.`;
}

function whyItDiffers(check: LineCheck, source: string): string | null {
  if (check.because === 'same_difference')
    return 'This is the same difference as in the lines above.';
  if (check.line === 'committed')
    return `If the ${source} is right, correct the commitment in its own form.`;
  return joined([basisWords(check), noticeWords(check, source)]);
}

/** A sentence for each reason that says more than the answer; the others have nothing to add. */
type ByReason = Readonly<Partial<Record<LineReason, string | null>>>;

const sentenceOf = (because: LineReason | null, words: ByReason): string | null =>
  because === null ? null : (words[because] ?? null);

function whyItAgrees({ because, from, to }: LineCheck, source: string): string | null {
  return sentenceOf(because, {
    counted_ahead: `With the payments to ${to === null ? 'some days later' : fmtDate(to)}, which the ${source} counts already.`,
    with_fees: `With the fees and expenses on record, which the ${source} counts too.`,
    net_of_returned: `The ${source} leaves out what came back and may be called again.`,
    year_to_date: `The ${source} gives the year to date: ours are the payments on record from ${from === null ? 'January' : fmtDate(from)}.`,
  });
}

function whyItIsOpen(check: LineCheck, source: string): string | null {
  const { because, ours, to } = check;
  const [by, on] = to === null ? ['', ''] : [` by ${fmtDate(to)}`, ` for ${fmtDate(to)}`];
  return sentenceOf(because, {
    no_period: joined([
      `The ${source} does not say when its period began.`,
      ours === null ? null : basisWords(check),
    ]),
    no_payments: `No payment is on record${by}.`,
    older_payments:
      ours === null
        ? 'Not every payment is on record, and no earlier statement gives this.'
        : 'The first payments may not be on record: those that are come to less.',
    no_closing: `No statement and no value is on record${on}.`,
    no_commitment: 'No commitment is on record.',
    no_value: `No value is on record${on}.`,
  });
}

/** Null where the two are the same and nothing has to be said of it. */
export function says(check: LineCheck, from: StatementSource): string | null {
  const source = SOURCE_WORDS[from];
  switch (check.answer) {
    case 'agrees':
      return whyItAgrees(check, source);
    case 'differs':
      return whyItDiffers(check, source);
    case 'not_compared':
      return whyItIsOpen(check, source);
  }
}

/** One line that differs, by itself: "The statement gives contributions in the period of 500,000, and our record gives 250,000. Ours are ..." */
export function lineInFull(check: LineCheck, from: StatementSource): string {
  const { line, stated, ours } = check;
  const amounts = `The ${SOURCE_WORDS[from]} gives ${LINE_WORDS[line]} of ${fmtAmount(stated)}, and our record gives ${ours === null || D(ours).isZero() ? 'none' : fmtAmount(ours)}.`;
  return joined([amounts, says(check, from)]) ?? amounts;
}
