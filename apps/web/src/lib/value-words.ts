import type { InvestmentSummary, ReportedValue } from '@pb/contracts';
import { formatDate, formatMoneyM, joinList } from './format.js';

/*
 * What stands behind a value, in words (docs/08 section 2, "Value on a date"): a page shows the
 * latest Locked valuation with the cash since, so the line under it says which valuation, and what
 * moved. The figures are the API's; nothing is worked out here.
 */

/** Under a value pooled over positions: each one's Locked mark with its own cash since. */
export const NAV_BASIS = 'Locked marks, with cash since';

/** Under an IRR pooled over positions: each one's flows end at the date its value is counted from. */
export const POOLED_IRR_BASIS = 'Pooled cash flows to each Locked mark, XIRR';

/** Money as a page shows it, or null when it would show as nothing. */
const shown = (value: string): string | null => {
  const text = formatMoneyM(value);
  return text === formatMoneyM('0') ? null : text;
};

/** The line under a position's value: when it was Locked and, once cash has moved, how much was. */
export function valueBasis(reported: ReportedValue | null): string {
  if (reported === null) return 'No Locked valuation';
  const date = formatDate(reported.date);
  const locked = `${formatMoneyM(reported.amount)} Locked ${date}`;
  if (reported.usedUp)
    return `No value left: ${formatMoneyM(reported.receivedSince)} received since the ${locked}`;
  const paidIn = shown(reported.paidInSince);
  const received = shown(reported.receivedSince);
  const moved = [
    ...(paidIn === null ? [] : [`plus ${paidIn} paid in`]),
    ...(received === null ? [] : [`less ${received} received`]),
  ];
  return moved.length === 0 ? `Locked ${date}` : `${locked}, ${joinList(moved)} since`;
}

/**
 * What a list says of a position's NAV; nothing for a realized one, or for a value that came
 * without the mark behind it (an answer recorded before the API gave it).
 */
export function navBasis({
  isActive,
  nav,
  reported,
}: Pick<InvestmentSummary, 'isActive' | 'nav' | 'reported'>): string | null {
  return isActive && (reported !== null || nav === null) ? valueBasis(reported) : null;
}

/**
 * The line under a position's gross IRR: its flows up to the date its value is counted from, or
 * every flow when it holds nothing any more (realized, or a value the cash since used up).
 */
export function irrBasis(reported: ReportedValue | null): string {
  return reported === null || reported.usedUp
    ? 'Position cash flows, XIRR'
    : `Position cash flows to ${formatDate(reported.countedFrom)}, XIRR`;
}
