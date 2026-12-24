import { D } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import type { BookFinding, BookKind } from '@pb/contracts';
import { namedAt } from './columns.js';
import { fieldsOfHeading } from './headings.js';
import type { Heading } from './headings.js';
import { amountIn } from './ledger-form.js';
import type { ColumnUse } from './recognize.js';
import { say, upper } from './say.js';
import type { GridTable } from './table.js';
import { rowsUnder } from './table.js';

/*
 * "Multiple" is how many times the cost came back only when it is (decision 0041, D51). It heads
 * the multiple of the EBITDA a company is valued at as well, and in a bridge from cost to value
 * what a higher multiple added, in millions. A column headed MOIC says of itself what it is, and
 * the cost and the value beside a bare "Multiple" show whether it is the one or the other.
 */

const FIELD = 'statedMultiple';
/** Kinds that keep the multiple a source states. */
const OF_KINDS: ReadonlySet<BookKind> = new Set(['holding', 'commitment', 'statement'] as const);
/** Headings that can be over no other multiple. */
const SURE = /\b(?:moic|tvpi|mom|tvm|money|cost|invested|paid in|total value)\b/;
/** No investment of a list comes back this many times on most of its rows. */
const FAR = 5;

const OTHER = 'gives how many times the cost came back, and this is another figure';
const BELOW_ZERO =
  'it is not how many times the cost came back, because some of its figures are below zero';
const OF_EBITDA = 'it is the enterprise value over the EBITDA, which is worked out';
const NOT_OF_COST =
  'it is not the value over the cost of its row, so it is the multiple of something else, or what that added to the value';

/** Whether a multiple and what it should be are the same, as far as rounding and costs go. */
function isNear(one: DecimalValue, other: DecimalValue): boolean {
  const off = one.minus(other).abs();
  return off.lte('0.06') || off.lte(other.abs().times('0.15'));
}

const isOfFigure = (heading: Heading, field: string): boolean =>
  fieldsOfHeading('quarter', heading).some(
    (match) => match.field === field && match.strength === 'strong',
  );

/** Reads the multiple of the cost, and says why a column headed only "Multiple" is none. */
export function takeOwnMultiple(
  kind: BookKind,
  table: GridTable,
  uses: readonly ColumnUse[],
): BookFinding[] {
  const bare = uses.find(
    ({ field, strength, column }) =>
      field === FIELD && strength !== 'given' && column.heading.key === 'multiple',
  );
  if (!OF_KINDS.has(kind) || bare === undefined) return [];
  const rows = rowsUnder(table);
  const amounts = (use: ColumnUse | undefined): (DecimalValue | null)[] =>
    rows.map((row) => {
      const amount = use === undefined ? null : amountIn(table.grid.rows[row]?.[use.column.index]);
      return amount === null ? null : D(amount);
    });
  const given = amounts(bare);
  const leave = (reason: string): BookFinding[] => {
    Object.assign(bare, { field: null, strength: null, reason });
    return [];
  };

  const sure = uses.find(
    ({ field, strength, second, column: { heading } }) =>
      field === null && strength !== 'given' && second?.field === FIELD && SURE.test(heading.key),
  );
  if (sure !== undefined) {
    const other = amounts(sure);
    const isSame = given.every((one, i) => one === null || (other[i] ?? null)?.eq(one) === true);
    if (isSame) return [];
    Object.assign(sure, { field: FIELD, strength: 'strong', reason: null });
    return leave(`${namedAt(sure.column)} ${OTHER}`);
  }
  if (given.some((one) => one?.isNegative() === true && !one.isZero())) return leave(BELOW_ZERO);

  const [value, ebitda] = ['ev', 'ebitdaLtm'].map((figure) =>
    amounts(uses.find(({ column }) => isOfFigure(column.heading, figure))),
  );
  const ofEbitda = given.map((one, i) => {
    const [over, under] = [value?.[i] ?? null, ebitda?.[i] ?? null];
    return one === null || over === null || !under?.gt(0)
      ? null
      : one.minus(over.div(under)).abs().lte('0.06');
  });
  const compared = ofEbitda.filter((one) => one !== null);
  if (compared.length > 0 && compared.every(Boolean)) return leave(OF_EBITDA);

  const at = (...fields: string[]): ColumnUse | undefined =>
    uses.find(({ field }) => field !== null && fields.includes(field));
  const [cost, worth, back] = [at('cost', 'paidIn'), at('value'), at('distributions')];
  const units = new Set([cost, worth, back].flatMap((use) => use?.column.heading.unit ?? []));
  if (cost === undefined || worth === undefined || units.size > 1) return [];
  const [costs, values, returned] = [cost, worth, back].map(amounts);
  const seen = { all: 0, near: 0, less: 0, more: 0, far: 0 };
  for (const [i, one] of given.entries()) {
    const [paid, now] = [costs?.[i] ?? null, values?.[i] ?? null];
    if (one === null || paid === null || now === null || !paid.gt(0)) continue;
    const alone = now.div(paid);
    const whole = now.plus(returned?.[i]?.abs() ?? 0).div(paid);
    seen.all += 1;
    if (isNear(one, alone) || isNear(one, whole)) seen.near += 1;
    // What came back can be missing beside the value, and makes the multiple more, never less.
    else if (one.lt(alone)) seen.less += 1;
    else seen.more += 1;
    if (!isNear(one, whole) && one.gte(FAR)) seen.far += 1;
  }
  if (seen.all === 0 || seen.near * 2 >= seen.all) return [];
  if (seen.less > 0 || seen.far * 2 >= seen.all) return leave(NOT_OF_COST);
  if (kind !== 'holding' || seen.near > 0) return [];
  const { column } = bare;
  const message = `${upper(namedAt(column))} is more than the value over the cost on every row. It is read as the stated multiple, which counts what came back already. If it is another figure, leave the column out.`;
  return [say('multiple_differs', 'note', message, FIELD, column.cell)];
}
