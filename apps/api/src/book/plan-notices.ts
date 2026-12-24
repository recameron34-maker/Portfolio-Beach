import { D, daysBetween } from '@pb/calc';
import type { BookKind, CapitalNoticeState } from '@pb/contracts';
import { fmtDate } from '../common/dates.js';
import { fmtAmount } from '../common/format.js';
import { saidOfNotice, saidToReplace } from './asked.js';
import { currencyOf } from './currency.js';
import { linkFigure } from './holders.js';
import { finding, hasError, holderName, isHolder, mention } from './model.js';
import type { DraftRow, Holder, NoticeOnRecord, NoticeWrite } from './model.js';
import { compareFields, givenTwice, heldBeside } from './plan-flows.js';
import type { KindPlanner, Plan } from './plan.js';
import { isWalled } from './record.js';

/*
 * The capital calls and distributions a sponsor gave notice of (decision 0041, D6). A notice is
 * known by its position, its type, its two dates and its amount, and is matched with the record the
 * way a cash flow is: each once. Its form puts it right until operations have reviewed it or its
 * payment has settled it (docs/18 section 3), and so does a paper or a list that is said to replace
 * it (D39): a call that was sent again with another amount is one call.
 */

export const NOTICE_PLANNERS = {
  notice: {
    link: linkNotice,
    alsoRead: (plan) => heldBeside(plan, 'notice'),
    compare: compareNotice,
    settle: settleNotices,
  },
} satisfies Partial<Record<BookKind, KindPlanner>>;

/** The states before the review. */
const NOT_REVIEWED: ReadonlySet<string> = new Set<CapitalNoticeState>(['Received', 'Extracted']);

type NoticeSays = Omit<NoticeWrite, 'what' | 'holder' | 'corrects' | 'movedFrom'>;

function linkNotice(plan: Plan, row: DraftRow): void {
  plan.notYet(row, 'issueDate');
  linkFigure(plan, row, row.values.issueDate ?? null);
}

function compareNotice(plan: Plan, row: DraftRow): void {
  const says = readNotice(row);
  const holder = row.subject;
  if (says === null || holder === null || !isHolder(holder)) return;
  if (row.recordId !== null) return compareForm(plan, row, holder, says);
  const twin = plan.twinOf(row, `${holder.id}|${keyOf(says)}`);
  const same = plan.figures.notices
    .get(holder.id)
    ?.find((on) => inCommon(on, says) === ALL && !plan.taken.has(on.id));
  if (same !== undefined) {
    plan.taken.add(same.id);
    row.figure = same.id;
    row.figureIsNew = false;
    return;
  }
  if (twin !== null) givenTwice(row, twin, 'notice');
  row.figureIsNew = true;
  row.writes.push({ what: 'notice', holder, ...says, corrects: null, movedFrom: null });
}

/** What the row says of its notice; null when something of it is missing or cannot be. */
function readNotice(row: DraftRow): NoticeSays | null {
  const { noticeType = null, issueDate = null, dueDate = null, amount = null } = row.values;
  if (noticeType === null || issueDate === null || dueDate === null || amount === null) return null;
  if (dueDate < issueDate)
    finding(
      row,
      'error',
      'due_before_notice',
      `The due date, ${fmtDate(dueDate)}, is before the date of the notice, ${fmtDate(issueDate)}. Correct one of the two.`,
      'dueDate',
    );
  if (D(amount).isZero())
    finding(
      row,
      'error',
      'no_amount',
      'The amount is zero, so there is nothing to pay or to receive. Leave this row out, or give the amount.',
      'amount',
    );
  return hasError(row) ? null : { noticeType, issueDate, dueDate, amount: D(amount).toFixed(2) };
}

/* ---- What of it is on record ---- */

const SAYS = ['issueDate', 'dueDate', 'amount'] as const;
const ALL = SAYS.length;
/** How many of its dates and its amount a notice on record shares with one of the same type. */
const inCommon = (on: NoticeOnRecord, says: NoticeSays): number =>
  on.noticeType === says.noticeType ? SAYS.filter((field) => on[field] === says[field]).length : 0;

/** What a notice is known by, wherever it stands. */
const keyOf = ({ noticeType, issueDate, dueDate, amount }: NoticeSays): string =>
  [noticeType, issueDate, dueDate, amount].join('|');

/**
 * A corrected file comes back with a day, an amount or the investment put right. The notice it had
 * before is still on record and no row gives it any more: a person says whether it is that one put
 * right, and where nobody can or did, the row says so, or there would be two.
 */
function settleNotices(plan: Plan): void {
  const { sameFlowDays, record } = plan.input;
  const left = (holder: Holder): NoticeOnRecord[] =>
    (plan.figures.notices.get(holder.id) ?? []).filter(({ id }) => !plan.taken.has(id));
  /** As many euros as dollars are two amounts. */
  const moneyOf = (holder: Holder, says: NoticeSays): string =>
    `${currencyOf(plan, holder)}|${keyOf(says)}`;
  // One that stands behind a wall is never brought up beside another investment.
  const elsewhere = new Map(
    heldBeside(plan, 'notice')
      .filter((holder) => !isWalled(record, holder))
      .flatMap((holder) =>
        left(holder).map((on) => [moneyOf(holder, on), { holder, on }] as const),
      ),
  );
  const near = (a: string, b: string): boolean => Math.abs(daysBetween(a, b)) <= sameFlowDays;
  /** One of its facts was put right, or both its days by a few. */
  const putRight = (on: NoticeOnRecord, says: NoticeSays): boolean =>
    inCommon(on, says) === ALL - 1 ||
    (on.noticeType === says.noticeType &&
      on.amount === says.amount &&
      near(on.issueDate, says.issueDate) &&
      near(on.dueDate, says.dueDate));
  for (const row of plan.rows) {
    if (row.kind !== 'notice' || row.done || hasError(row)) continue;
    for (const write of row.writes) {
      if (write.what !== 'notice' || write.corrects !== null) continue;
      const here = left(write.holder).find((on) => putRight(on, write));
      const other = here === undefined ? elsewhere.get(moneyOf(write.holder, write)) : undefined;
      const on = here ?? other?.on;
      if (on === undefined) continue;
      if (here !== undefined && mayBePutRight(on, write)) {
        const said = saidOfNotice(row);
        if (said === null)
          plan.asked?.settle('sameNotice', row, () => {
            saidToReplace(row);
          });
        const now = saidOfNotice(row);
        if (now === 'yes') correctOnRecord(plan, row, write, on);
        if (now !== null) continue;
      }
      if (other !== undefined) mention(row, other.holder);
      const whose = other === undefined ? '' : `, under ${holderName(other.holder)}`;
      const known = `On record is a ${plan.term('notice_type', on.noticeType)} of ${fmtAmount(on.amount)} with the notice date ${fmtDate(on.issueDate)} and the due date ${fmtDate(on.dueDate)}${whose}`;
      finding(row, 'warning', 'same_money', `${known}${ifItIsTheSame(on)}`);
    }
  }
}

/** Whether what a row says may take the place of what is on record, as the form of the notice may. */
const mayBePutRight = (on: NoticeOnRecord, { amount }: NoticeSays): boolean =>
  NOT_REVIEWED.has(on.state) && (!on.inParts || on.amount === amount);

/** The row corrects the notice on record instead of adding one of its own. */
function correctOnRecord(plan: Plan, row: DraftRow, write: NoticeWrite, on: NoticeOnRecord): void {
  plan.taken.add(on.id);
  row.figure = on.id;
  row.figureIsNew = false;
  const { noticeType, issueDate, dueDate, amount } = on;
  const now = {
    noticeType: write.noticeType,
    issueDate: write.issueDate,
    dueDate: write.dueDate,
    amount: write.amount,
  };
  compareFields(row, { noticeType, issueDate, dueDate, amount }, now, {
    from: write.holder,
    to: write.holder,
  });
  row.writes.splice(row.writes.indexOf(write), 1, { ...write, corrects: on });
}

/** What to do about a notice on record that may be the same one. */
function ifItIsTheSame(on: NoticeOnRecord): string {
  if (isPaid(on)) return ', and it is paid. If this is the same notice, leave this row out.';
  if (!NOT_REVIEWED.has(on.state))
    return ', and it was reviewed. If this is the same notice, leave this row out and go on with that one on the capital activity page.';
  return '. If this is the same notice, correct that one in its form and leave this row out.';
}

const isPaid = ({ state }: NoticeOnRecord): boolean =>
  state === ('Reconciled' satisfies CapitalNoticeState);

/** Why the form of a notice does not change it any more. */
function takenOn(on: NoticeOnRecord): string {
  if (!isPaid(on))
    return 'This notice has been reviewed, so its form does not change it any more. Go on with it on the capital activity page.';
  const paid = 'This notice is paid, so its form does not change it any more.';
  return on.fundedHere
    ? paid
    : `${paid} If the payment on record is not its own, say so on the page of the notice: it is open again then, and so is its form.`;
}

/** The form of a notice on record: its type, its dates, its amount, and where it belongs. */
function compareForm(plan: Plan, row: DraftRow, holder: Holder, says: NoticeSays): void {
  const from = row.holders.at(-1) ?? holder;
  const on = plan.figures.notices.get(from.id)?.find(({ id }) => id === row.recordId);
  if (on === undefined) return;
  row.figure = on.id;
  row.figureIsNew = false;
  const { noticeType, issueDate, dueDate, amount, currency } = on;
  compareFields(
    row,
    { noticeType, issueDate, dueDate, amount, currency },
    { ...says, currency: row.currency },
    { from, to: holder },
  );
  const changed = [...row.changes];
  plan.noteOf(row);
  if (changed.length === 0) return;
  if (!NOT_REVIEWED.has(on.state)) return finding(row, 'error', 'taken_on', takenOn(on));
  if (on.inParts && changed.some(({ field }) => field !== 'issueDate' && field !== 'dueDate'))
    return finding(
      row,
      'error',
      'in_parts',
      'This notice is split into parts that add up to its amount, so its form changes its dates and nothing else.',
    );
  row.writes.push({
    what: 'notice',
    holder,
    ...says,
    corrects: on,
    movedFrom: from === holder ? null : from,
  });
}
