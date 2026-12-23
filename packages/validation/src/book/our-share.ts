import { D } from '@pb/calc';
import type { BookKind } from '@pb/contracts';
import { isMoney, placeOf } from './columns.js';
import { headingKey } from './headings.js';
import { bookField } from './kinds.js';
import { amountIn } from './ledger-form.js';
import type { ColumnUse } from './recognize.js';
import type { GridTable } from './table.js';
import { rowsUnder } from './table.js';

/*
 * The whole fund's amount beside our part of it (decision 0041, D51). Every notice states both, so
 * the lists made from them do too: "Total call | Our % | Our share". Only our part is ours, and the
 * other one is forty times as much.
 */

const keysOf = (words: string): ReadonlySet<string> => new Set(words.split('|').map(headingKey));
const OWN = ['our', 'lp', 'our lp', 'investor', 'our pro rata', 'attributable', 'our own'];
const PART =
  'share|portion|part|amount|call|capital call|drawdown|distribution|proceeds|contribution|commitment|payment|cash|share amount|share of call|share of commitment';
/** Headings of our part of what is asked for, paid or promised. */
const OURS = keysOf(
  [
    ...OWN.flatMap((own) => PART.split('|').map((part) => `${own} ${part}`)),
    'pro rata share|pro rata amount|pro rata|share of call|our pro rata|amount due from us|due from us|payable by us|due to us',
  ].join('|'),
);
/** What says that an amount is of everybody together. */
const WHOLE = /\b(?:total|gross|fund|fund-level|100 ?%|whole|overall|aggregate|all|full)\b/i;
/** Kinds with one amount of ours on a row. */
const OF_KINDS: ReadonlySet<BookKind> = new Set(['cash_flow', 'notice', 'commitment'] as const);
const OF_THE_FUND = 'it is of the whole fund, and the record keeps our part of it, which';

/** Gives our part of an amount its field where the amount of the whole fund had it. */
export function takeOurShare(kind: BookKind, table: GridTable, uses: readonly ColumnUse[]): void {
  if (!OF_KINDS.has(kind)) return;
  const amountOf = (use: ColumnUse, row: number): string | null => {
    const cell = table.grid.rows[row]?.[use.column.index];
    return cell?.percent === true ? null : amountIn(cell);
  };
  const rows = rowsUnder(table);
  const ours = uses.filter(({ field, strength, column }) => {
    if (field !== null || strength === 'given' || !OURS.has(column.heading.key)) return false;
    return !column.heading.percent;
  });
  const [own] = ours;
  if (own === undefined || ours.length > 1) return;
  const amounts = uses.filter(({ field, strength }) => {
    const known = field === null || strength === 'given' ? undefined : bookField(kind, field);
    return known !== undefined && isMoney(known);
  });
  // "Amount" beside "Our share" is the fund's as well, where it is the only other one.
  const said = amounts.filter(({ column }) => WHOLE.test(column.heading.text));
  const wholes = said.length === 0 && amounts.length === 1 ? amounts : said;
  for (const whole of wholes) {
    const both = rows.flatMap((row) => {
      const [all, part] = [amountOf(whole, row), amountOf(own, row)];
      return all === null || part === null ? [] : [{ all: D(all).abs(), part: D(part).abs() }];
    });
    // Our part is no more than the whole on any row, and less on one at least.
    if (both.length === 0 || both.some(({ all, part }) => part.gt(all))) continue;
    if (both.every(({ all, part }) => part.eq(all))) continue;
    own.field = whole.field;
    own.strength = 'strong';
    own.reason = null;
    delete own.unknown;
    whole.field = null;
    whole.strength = null;
    whole.reason = `${OF_THE_FUND} ${placeOf(own.column)} gives`;
    return;
  }
}
