import { D } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import type { BookKind } from '@pb/contracts';
import { OF_OUR_HOLDING } from './heading-words.js';
import { fieldsOfHeading } from './headings.js';
import type { Heading } from './headings.js';
import { amountIn } from './ledger-form.js';
import type { ColumnUse } from './recognize.js';
import { rowsUnder } from './table.js';
import type { GridTable } from './table.js';

/*
 * Whose the figures of a line are: our position in an investment, or what the company itself earns,
 * owes and is worth. A monitoring list has the two beside each other, and each is a record of its
 * own kind (`second-kind.ts`). Here is what makes them certain, by their headings alone.
 */

export type Side = 'ours' | 'theirs';
export const sideOf = (kind: BookKind | null | undefined): Side | null =>
  kind === 'quarter' ? 'theirs' : kind === 'holding' || kind === 'mark' ? 'ours' : null;

/** What an entry has, behind the name of the one it has its rows with: "Monitoring, our value". */
const HAS: Partial<Record<BookKind, string>> = {
  quarter: 'company figures',
  mark: 'our value',
  holding: 'our position',
};
/** The name of what a sheet holds besides. A person answers for it by its name, so no other has it. */
export function nameBehind(first: string, kind: BookKind, taken: ReadonlySet<string>): string {
  const name = `${first}, ${HAS[kind] ?? kind}`;
  let own = name;
  for (let count = 2; taken.has(own); count += 1) own = `${name} (${count})`;
  return own;
}
/** Whether an entry is what the sheet of another one holds besides. */
export const isSecondOf = (name: string, first: string): boolean =>
  Object.values(HAS).some(
    (has) => name === `${first}, ${has}` || name.startsWith(`${first}, ${has} (`),
  );
/** The figures an entry has, in words. */
export const figuresOfKind = (kind: BookKind | null): string | null =>
  kind === 'quarter' ? 'the figures of the company' : (HAS[kind ?? 'company'] ?? null);

/** Whose the figures are and when they are of, which both kinds take. */
export const OF_BOTH: ReadonlySet<string> = new Set([
  'company',
  'investmentNumber',
  'vehicle',
  'currency',
  'asOf',
  'periodEnd',
]);
export const THEIR_FIGURES: ReadonlySet<string> = new Set([
  'revenueLtm',
  'ebitdaLtm',
  'ev',
  'netDebt',
]);
export const PAID: ReadonlySet<string> = new Set(['cost', 'paidIn']);
/** "Sales" can be what we sold, and "Turnover" that of a portfolio. */
const COULD_BE_OURS = /\b(?:sales?|turnover|ventes)\b/;

/** A heading and what it gives of a kind. */
export interface Match {
  field: string | null;
  strength: string | null;
  heading: Heading;
}
export const matchesOf = (uses: readonly ColumnUse[]): Match[] =>
  uses.map(({ field, strength, column: { heading } }) => ({ field, strength, heading }));
/** All that some headings could give of a side, before any cell is looked at. */
export const couldGive = (side: Side, headings: readonly Heading[]): Match[] =>
  headings.flatMap((heading) =>
    fieldsOfHeading(side === 'theirs' ? 'quarter' : 'holding', heading).map(
      ({ field, strength }) => ({ field, strength, heading }),
    ),
  );

/** Whether a heading says itself that the figure is of our investment: "Carried at", "Our value". */
const saysOurs = ({ heading }: Match): boolean =>
  fieldsOfHeading('quarter', heading).some(({ reason }) => reason === OF_OUR_HOLDING);

/**
 * Whether some figures are of a side, by their headings alone. "Value" beside the revenue of a
 * company can be the value of all of it, and "Cost" what it spends: the two together are ours, and
 * one of them is where its heading says so.
 */
export function areCertain(side: Side, matches: readonly Match[]): boolean {
  const isSure = ({ strength }: Match): boolean => strength === 'strong' || strength === 'given';
  if (side === 'theirs')
    return matches.some(
      (one) =>
        THEIR_FIGURES.has(one.field ?? '') && (isSure(one) || !COULD_BE_OURS.test(one.heading.key)),
    );
  const sure = matches.filter(isSure);
  const paid = sure.filter(({ field }) => PAID.has(field ?? ''));
  const values = sure.filter(({ field }) => field === 'value');
  return (paid.length > 0 && values.length > 0) || [...paid, ...values].some(saysOurs);
}

/** Whether what a line calls a cost is what the company spends: its revenue without its EBITDA. */
export const isSpentOn = (
  cost: DecimalValue,
  revenue: DecimalValue,
  ebitda: DecimalValue,
): boolean => {
  const spent = revenue.minus(ebitda);
  return spent.minus(cost).abs().lte(spent.abs().times('0.01'));
};

/** Whether a table is certain to have both, by what each kind makes of its columns. */
export function hasBothKinds(
  table: GridTable,
  ours: readonly ColumnUse[],
  theirs: readonly ColumnUse[],
): boolean {
  if (!areCertain('ours', matchesOf(ours)) || !areCertain('theirs', matchesOf(theirs)))
    return false;
  const at = (uses: readonly ColumnUse[], ...fields: string[]): number | undefined =>
    uses.find(({ field }) => fields.includes(field ?? ''))?.column.index;
  const places = [at(ours, ...PAID), at(theirs, 'revenueLtm'), at(theirs, 'ebitdaLtm')];
  const lines = rowsUnder(table).flatMap((row) => {
    const [cost = null, revenue = null, ebitda = null] = places.map((index) =>
      index === undefined ? null : amountIn(table.grid.rows[row]?.[index]),
    );
    return cost === null || revenue === null || ebitda === null
      ? []
      : [isSpentOn(D(cost), D(revenue), D(ebitda))];
  });
  return lines.length === 0 || !lines.every(Boolean);
}
