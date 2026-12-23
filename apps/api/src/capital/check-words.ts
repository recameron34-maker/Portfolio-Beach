import { D } from '@pb/calc';
import { FLOW_OF_NOTICE } from '@pb/workflows';
import type { NoticeCheck, NoticeCheckRule } from '@pb/workflows';
import { fmtDate } from '../common/dates.js';
import { fmtAmount, fmtShare, joinList, plural } from '../common/format.js';

/*
 * What each check of a notice says, in one or two sentences (docs/18 section 3, decision 0041 D41).
 * The page of the notice and the question before it is taken in read the same words.
 */

/** The notice a check is of, as far as its sentence needs it. */
interface Of {
  noticeType: string;
  dueDate: string;
}

type Noun = 'call' | 'fee' | 'distribution';
const NOUNS: Readonly<Partial<Record<string, Noun>>> = {
  'flow_type.fee': 'fee',
  'flow_type.distribution': 'distribution',
};
const nounOf = ({ noticeType }: Of): Noun =>
  NOUNS[FLOW_OF_NOTICE[noticeType]?.flowType ?? ''] ?? 'call';

/** A share of the commitment to two decimals of a percent, with no zeros behind them. */
const share = (value: string): string => fmtShare(D(value).toDecimalPlaces(4).toFixed());

type Words<R extends NoticeCheckRule> = (
  check: Extract<NoticeCheck, { rule: R }>,
  notice: Of,
) => string;

const WORDS: { readonly [R in NoticeCheckRule]: Words<R> } = {
  may_be_called: ({ left, beside, over }) => {
    if (left === null)
      return 'What may still be called on its due date is not known: what is on record of the account does not say it.';
    const open = D(left).gt(0)
      ? `${fmtAmount(left)} of the commitment may still be called on its due date.`
      : 'Nothing of the commitment may still be called on its due date.';
    if (over === null)
      return `It fits the commitment: ${fmtAmount(left)} may still be called on its due date.`;
    const most = `it is ${fmtAmount(over)} more than may still be called. ${open}`;
    if (beside.length === 0) return `I${most.slice(1)}`;
    const due = joinList(beside.map(({ dueDate }) => fmtDate(dueDate)));
    return `Together with the ${beside.length === 1 ? 'call' : 'calls'} due ${due}, not paid yet, ${most}`;
  },
  same_share: ({ share: own, alike, apart, even }, notice) => {
    const paidOut = nounOf(notice) === 'distribution';
    const same =
      alike.length === 0
        ? ''
        : `, the same as ${joinList(alike)} ${alike.length === 1 ? 'was' : 'were'} ${paidOut ? 'given' : 'asked for'}`;
    const others = apart.map(({ name, share: theirs, dueDate }, i) => {
      const got = paidOut ? '' : 'for ';
      const verb = i > 0 ? '' : paidOut ? 'was given ' : 'was asked ';
      const day = dueDate === notice.dueDate ? '' : ` (due ${fmtDate(dueDate)})`;
      return `${name} ${verb}${got}${share(theirs)}${day}`;
    });
    return [
      `It is ${share(own)} of the commitment${same}.`,
      ...(others.length === 0 ? [] : [`${joinList(others)}.`]),
      ...(even === null ? [] : [`At ${share(even.share)} it would be ${fmtAmount(even.amount)}.`]),
    ].join(' ');
  },
  others_have_theirs: ({ answer, names }, notice) => {
    const noun = nounOf(notice);
    const all = joinList(names);
    const one = names.length === 1;
    if (answer === 'fits')
      return `This ${noun} is on record for our other ${one ? 'account' : 'accounts'} in the fund too: ${all}.`;
    return `${all} ${one ? 'has a commitment' : 'have commitments'} to the fund too, and this ${noun} is not on record for ${one ? 'it' : 'them'}: no notice of it and no payment.`;
  },
  on_record_once: ({ twin }) =>
    twin === null
      ? 'No other notice of this amount is on record near its due date.'
      : `Another notice of the same amount is on record, due ${fmtDate(twin.dueDate)}${twin.isPaid ? ' and paid' : ''}. Check that this is not the same one again.`,
  parts_add_up: ({ answer, sum, by }) => {
    if (answer === 'fits') return 'The parts it is split into add up to its amount.';
    const off = D(by);
    return `The parts it is split into add up to ${fmtAmount(sum)}, which is ${fmtAmount(off.abs().toFixed(2))} ${off.isNegative() ? 'less' : 'more'} than its amount.`;
  },
  // Weekdays: which of them are holidays is not known here, and the agreement counts without those.
  time_to_pay: ({ answer, days, agreed }) => {
    const gives = `It gives ${plural(days, 'weekday')} from the notice to the due date`;
    if (agreed === null)
      return `${gives}. What the fund's agreement asks for is not on record: add it to the fund to have this checked.`;
    const asks = `the fund's agreement asks for ${plural(agreed, 'business day')}`;
    return answer === 'fits' ? `${gives}, and ${asks}.` : `${gives}, but ${asks}.`;
  },
};

export function checkSays(check: NoticeCheck, notice: Of): string {
  const words = WORDS[check.rule] as (check: NoticeCheck, notice: Of) => string;
  return words(check, notice);
}

/** The same, said of a row of a file: there "it" could be anything. */
export const rowSays = (check: NoticeCheck, notice: Of): string =>
  checkSays(check, notice).replace(/^It /, `This ${nounOf(notice)} `);
