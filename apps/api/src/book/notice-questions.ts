import { addDays } from '@pb/calc';
import { noticeChecks, paymentsFor, whatStandsOut } from '@pb/workflows';
import type { NoticeCheck, NoticeCheckRule, NoticeOfAccount } from '@pb/workflows';
import { rowSays } from '../capital/check-words.js';
import { accountsIn } from './held-account.js';
import type { PlannedAccount } from './held-account.js';
import { factNow, finding, hasError, mention } from './model.js';
import type { Commitment, DraftRow, Holder, NoticeWrite } from './model.js';
import type { Plan } from './plan.js';
import { isWalled } from './record.js';

/*
 * What stands out about a notice before it is taken in (decision 0041 D41): more than what may
 * still be called, another share of the commitment than an account of ours beside it was asked
 * for, fewer days than the agreement of the fund asks for. The rule and the words are those of the
 * page of the notice (capital/notice-checks.ts). It is asked and holds nothing back.
 *
 * Only that page says which account has no notice, because the next file may hold it; that the same
 * notice is on record twice is said by the comparison itself (plan-notices.ts), and that its parts
 * do not add up by the reader of the paper.
 */

const ASKED: Readonly<Partial<Record<NoticeCheckRule, 'amount' | 'dueDate'>>> = {
  may_be_called: 'amount',
  same_share: 'amount',
  time_to_pay: 'dueDate',
};

/** A payment may still be on its way: after that a notice is history, and nothing about it is asked. */
const isRecent = ({ input }: Plan, dueDate: string): boolean =>
  dueDate >= addDays(input.today, -input.settlement.daysAfterDue);

/** Our other accounts in a fund. One behind a wall is never brought up beside another. */
const othersIn = (plan: Plan, holder: Commitment): Commitment[] =>
  plan.positions
    .inFund(holder.fund)
    .filter((one) => one !== holder && !isWalled(plan.input.record, one));

/** Whose figures are read beside those of the accounts the notices are for. */
export function askedBeside(plan: Plan): Holder[] {
  const of = plan.rows.flatMap(({ kind, done, subject, values }) =>
    kind === 'notice' &&
    done !== true &&
    subject?.kind === 'commitment' &&
    isRecent(plan, values.dueDate ?? '')
      ? [subject]
      : [],
  );
  return [...new Set(of.flatMap((holder) => othersIn(plan, holder)))];
}

/** Asks about every notice that is still to be paid, once every row of the file is compared. */
export function askAboutNotices(plan: Plan): void {
  const open = plan.rows.flatMap((row): { row: DraftRow; write: NoticeWrite }[] =>
    row.kind !== 'notice' || row.done === true || hasError(row)
      ? []
      : row.writes.flatMap((write) =>
          write.what === 'notice' && isRecent(plan, write.dueDate) ? [{ row, write }] : [],
        ),
  );
  if (open.length === 0) return;
  const accountIn = accountsIn(plan);
  const known = new Map<Holder, PlannedAccount>();
  const accountOf = (holder: Holder): PlannedAccount => {
    const account = known.get(holder) ?? accountIn(holder);
    known.set(holder, account);
    return account;
  };
  for (const { row, write } of open) {
    const own = accountOf(write.holder);
    const notice = own.notices.find((one) => one.write === write);
    if (notice === undefined || isAnswered(plan, own, notice)) continue;
    const others = new Map(
      (write.holder.kind === 'commitment' ? othersIn(plan, write.holder) : []).map((one) => [
        nameOf(one),
        one,
      ]),
    );
    const checks = noticeChecks(
      {
        notice,
        parts: [],
        own: { ...own, name: '', notices: own.notices.map((one) => paidOrNot(plan, own, one)) },
        others: [...others].flatMap(([name, holder]) => {
          const { committed, ...account } = accountOf(holder);
          return committed === null ? [] : [{ ...account, name, committed }];
        }),
        agreed: agreedDays(write.holder),
      },
      plan.input.noticeChecks,
    );
    for (const check of whatStandsOut(checks)) {
      const field = ASKED[check.rule];
      if (field === undefined) continue;
      finding(row, 'warning', 'stands_out', rowSays(check, write), field);
      for (const name of namesIn(check)) {
        const other = others.get(name);
        if (other !== undefined) mention(row, other);
      }
    }
  }
}

/** What a sentence calls an account in the fund of the notice: as its page does. */
const nameOf = ({ vehicle, client }: Commitment): string =>
  client === null ? vehicle.name : `${vehicle.name} (${client.name})`;

/** The other accounts a check names. */
const namesIn = (check: NoticeCheck): string[] =>
  check.rule === 'same_share' ? [...check.alike, ...check.apart.map(({ name }) => name)] : [];

/** The business days between a notice and its due date by the agreement of its fund. */
function agreedDays(holder: Holder): number | null {
  const days = holder.kind === 'commitment' ? factNow(holder.fund, 'noticeDays') : null;
  return days === null ? null : Number(days);
}

/** Whether a payment of the account could be the one that answers a notice (docs/18 section 3). */
const isAnswered = (
  { input }: Plan,
  { payments }: PlannedAccount,
  notice: NoticeOfAccount,
): boolean =>
  paymentsFor(
    { ...notice, state: 'Received', currency: input.currency },
    payments,
    input.settlement,
  ).some(({ daysFromDue }) => daysFromDue <= input.settlement.daysAfterDue);

const paidOrNot = (plan: Plan, account: PlannedAccount, one: NoticeOfAccount): NoticeOfAccount => ({
  ...one,
  isPaid: one.isPaid || (isRecent(plan, one.dueDate) && isAnswered(plan, account, one)),
});
