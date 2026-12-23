import { D } from '@pb/calc';
import type { BookFinding, BookKind } from '@pb/contracts';
import { UNIT_WORDS } from './measures.js';
import { isOfPlans, isOtherCase } from './plan-words.js';
import type { BookCell } from './reading.js';
import { moneyWords, say } from './say.js';
import { numberParts } from './values.js';
import type { Unit } from './values.js';

/*
 * One figure of a column that is written in another way than the rest (decision 0041, D7 and D48):
 * "12.5" for twelve and a half million among whole amounts, a whole amount in a column of millions,
 * "0.125" among percentages. How a figure is written is worked out for its column, so such a one is
 * read as it stands and can be a million times too small. Nothing proves which is meant: its row
 * says what it is read as and what stands beside it, and whoever knows the investment sees it.
 */

/** One figure of a column as it was read, with the cell it stands in. */
export interface ReadFigure {
  /** Where the cell stands: "D3". */
  at: string;
  cell: BookCell;
  value: string;
}

/** Fewer others do not show what is usual in a column. */
const FEWEST_OTHERS = 3;
/** How many times the middle amount, or how small a part of it, is still one of the usual ones. */
const USUAL = '100';
/** How many times beyond the nearest usual amount one lies that is written in another unit. */
const FAR = '20';
/** And how many times beyond the usual ones it can lie once its unit is put right. */
const NEAR = '3';
const UNITS_APART = ['1000', '1000000'];
/** From here on an amount is small and still likely wherever small ones are: a fee, a last payment. */
const LIKELY = '1000';
/** What is written off is often kept at one, and nought is no amount. */
const NOTHING = '1';

/** The amounts that are hardly ever a thousandth of the others beside them. */
const SELDOM_SMALL: ReadonlySet<string> = new Set([
  'committed',
  'planned',
  'sizeTarget',
  'sizeHardCap',
  'sizeFinal',
  'targetCommitment',
  'revenueLtm',
  'ev',
]);
const isSeldomSmall = (kind: BookKind, field: string): boolean =>
  // One class of shares can cost little beside another: a strip of common beside the preferred.
  SELDOM_SMALL.has(field) || (field === 'cost' && kind !== 'security');

/** What is said of each amount of a column that fits the others only in another unit. */
export function oddAmounts(
  figures: readonly ReadFigure[],
  { kind, field, unit }: { kind: BookKind; field: string; unit: Unit },
): Map<string, BookFinding> {
  const said = new Map<string, BookFinding>();
  const sizes = figures.map(({ value }) => D(value).abs());
  const amounts = sizes.filter((size) => size.gt(NOTHING)).sort((a, b) => a.cmp(b));
  const middle = amounts[Math.floor(amounts.length / 2)];
  if (middle === undefined) return said;
  const usual = amounts.filter(
    (size) => size.times(USUAL).gte(middle) && size.lte(middle.times(USUAL)),
  );
  const [from, to] = [usual[0], usual.at(-1)];
  if (usual.length < FEWEST_OTHERS || from === undefined || to === undefined) return said;
  const smallest = isSeldomSmall(kind, field) ? null : LIKELY;
  figures.forEach(({ at, cell, value }, i) => {
    const size = sizes[i];
    if (size === undefined || size.lte(NOTHING)) return;
    const isSmall = size.times(FAR).lte(from) && (smallest === null || size.lt(smallest));
    const isLarge = unit !== '1' && size.gte(to.times(FAR));
    if (!isSmall && !isLarge) return;
    const fits = UNITS_APART.some((apart) => {
      const other = isSmall ? size.times(apart) : size.div(apart);
      return other.times(NEAR).gte(from) && other.lte(to.times(NEAR));
    });
    if (!fits) return;
    const words = UNIT_WORDS[unit];
    const [because, instead] =
      unit === '1'
        ? ['', 'put the whole amount in its place']
        : [`, because its column is in ${words}`, `write it in ${words} like the others`];
    const others = `most other amounts there are between ${moneyWords(from.toFixed(2))} and ${moneyWords(to.toFixed(2))}`;
    const message = `"${cell.text.trim()}" is read as ${moneyWords(value)}${because}, and ${others}. If it is written in another unit, ${instead}.`;
    said.set(at, say('odd_amount', 'warning', message, field, at));
  });
  return said;
}

/** Below this a percentage is written with a nought before its point: "0.125". */
const ONE_PERCENT = '0.01';
const inPercent = (share: string, times = '100'): string => `${D(share).times(times).toFixed()}%`;

/**
 * What is said of each share below one percent, where the numbers of its column are percentages:
 * beside 12.5 and 18 the cell "0.125" can be an eighth. Beside small stakes it is one of them.
 */
export function oddShares(figures: readonly ReadFigure[], field: string): Map<string, BookFinding> {
  const said = new Map<string, BookFinding>();
  const others = figures.filter(({ value }) => D(value).gte(ONE_PERCENT));
  const [first, ...more] = others.map(({ value }) => D(value));
  if (first === undefined) return said;
  const largest = more.reduce((most, one) => (one.gt(most) ? one : most), first);
  for (const { at, cell, value } of figures) {
    const share = D(value);
    if (share.isZero() || share.gte(ONE_PERCENT) || cell.percent) continue;
    if (numberParts(cell.text)?.suffix !== null) continue;
    if (share.times('100').gt(largest.times(NEAR))) continue;
    const message = `"${cell.text.trim()}" is read as ${inPercent(value)}, as the other percentages of its column are written. If ${inPercent(value, '10000')} is meant, correct the figure.`;
    said.set(at, say('odd_share', 'warning', message, field, at));
  }
  return said;
}

/** What is said of the row of a plan whose note names another case; null when it names none. */
export function noteOfOtherCase(
  kind: BookKind,
  note: { value: string | null; cell: string | null } | undefined,
): BookFinding | null {
  const text = note?.value ?? null;
  if (note === undefined || text === null || !isOfPlans(kind) || !isOtherCase(text)) return null;
  const message = `The note says "${text}". Only the base case is kept: leave this row out if its figures are of another case.`;
  return say('other_case', 'warning', message, 'note', note.cell);
}
