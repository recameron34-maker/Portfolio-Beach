import { D, dateWords } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import type { Scale } from './amounts.js';
import { roomFor, unitOf, wholeUnits } from './facts.js';
import type { Fact } from './facts.js';
import type { FigureKind } from './figures.js';
import { gap } from './reading.js';
import type { ReadFigure } from './reading.js';

/*
 * From facts to an answer. A figure is answered with the digits that are printed and the sign its
 * own meaning gives it; what is not known about it, and what else on the paper says otherwise,
 * is kept beside it as the reason a person should look.
 */

export interface Candidate {
  fact: Fact;
  /** The lower answers better. Candidates of one rank answer the same question and have to agree. */
  rank: number;
  /** Below its rank, which of several that agree is quoted. */
  order?: number;
  /** What it adds, in whole units, where its sign is known from more than its print. */
  adds?: DecimalValue | undefined;
  doubt?: string | null;
}

export const SCALE_UNKNOWN =
  'The paper does not say whether its amounts are whole, in thousands or in millions.';
export const CURRENCY_UNKNOWN = 'The paper does not name its currency.';

/** A reason with an amount in the middle of it, to say and to find again. */
interface Around {
  from: string;
  to: string;
}
const IN_FULL: Around = {
  from: 'The unit the paper names would make one of its amounts ',
  to: ': they may be printed in full.',
};
const IN_THOUSANDS: Around = {
  from: 'The paper does not name the unit of its amounts, and in whole units the largest would be only ',
  to: ': they may be in thousands.',
};
/** The unit named on the paper makes an amount too large to be one of its kind. */
export const mayBeInFull = (amount: string): string => `${IN_FULL.from}${amount}${IN_FULL.to}`;
/** No unit is named, and the amounts are small for what they are of. */
export const mayBeInThousands = (amount: string): string =>
  `${IN_THOUSANDS.from}${amount}${IN_THOUSANDS.to}`;

function foundIn(why: string, { from, to }: Around): string | null {
  const at = why.indexOf(from);
  const end = at === -1 ? -1 : why.indexOf(to, at);
  return end === -1 ? null : why.slice(at, end + to.length);
}

/** What is not certain of a figure: its unit and its currency are those of the whole paper. */
export interface Doubts {
  unit: string | null;
  currency: boolean;
  rest: string | null;
}

export function doubtsOf(why: string | null): Doubts {
  if (why === null) return { unit: null, currency: false, rest: null };
  const unit = why.includes(SCALE_UNKNOWN)
    ? SCALE_UNKNOWN
    : (foundIn(why, IN_FULL) ?? foundIn(why, IN_THOUSANDS));
  const rest = why
    .replace(CURRENCY_UNKNOWN, '')
    .replace(unit ?? '', '')
    .replace(/ {2,}/g, ' ')
    .trim();
  return { unit, currency: why.includes(CURRENCY_UNKNOWN), rest: rest === '' ? null : rest };
}
export const DASH = 'The paper prints a dash here.';

/** An answer with the fact it was made from, for the sums that check it. */
export interface Answer {
  fact: Fact;
  figure: ReadFigure;
}

/** The best of some candidates as an answer, or null when there is none. */
export function choose(
  candidates: readonly Candidate[],
  kind: FigureKind = 'money',
): Answer | null {
  // "EBITDA" is meant before "EBITDA (pre-IFRS 16)", and "LTM" before "LTM Pro forma", wherever a
  // paper has both.
  const plain = candidates.filter(
    ({ fact }) => fact.value !== null && fact.label.aside === null && fact.aside === null,
  );
  const printed = plain.length > 0 ? plain : candidates.filter(({ fact }) => fact.value !== null);
  const [first, ...others] = (printed.length > 0 ? printed : candidates).toSorted(
    (a, b) => a.rank - b.rank || (a.order ?? 0) - (b.order ?? 0) || a.fact.at - b.fact.at,
  );
  if (first === undefined) return null;
  // "$187" on a card and "187.4" in the table are one figure, and the table has more of it to show.
  const best = others
    .filter(
      ({ rank, order, fact }) =>
        rank === first.rank && (order ?? 0) === (first.order ?? 0) && sameFigure(fact, first.fact),
    )
    .reduce((one, next) => (tellsMore(next.fact, one.fact) ? next : one), first);
  const other = printed.find(
    ({ fact, rank }) => rank === best.rank && !sameFigure(fact, best.fact),
  );
  const conflict = other === undefined ? null : alsoSays(best.fact, other.fact);
  return { fact: best.fact, figure: figureOf(best, kind, conflict) };
}

/** Whether a fact prints more of a figure than another, or as much of it with a label on its own line. */
function tellsMore(a: Fact, b: Fact): boolean {
  const [fine, other] = [finenessOf(a), finenessOf(b)];
  if (fine !== other) return fine > other;
  return a.label.text !== '' && b.label.text === '';
}
/** How many decimals a figure has, or would have in billions. */
const finenessOf = ({ value, scale, kind }: Fact): number =>
  value === null
    ? 0
    : placesOf(value) + (kind === 'plain' ? 9 - ZEROS.indexOf(scale ?? 'ones') * 3 : 0);
const ZEROS: readonly Scale[] = ['ones', 'thousands', 'millions', 'billions'];

/** "The paper also has "Commitment 30,000,000" on page 3." */
export function alsoSays(first: Fact, other: Fact): string {
  const { page, quote } = other.found;
  return `The paper also has "${quote}"${page === first.found.page ? '' : ` on page ${String(page)}`}.`;
}

export function figureOf(
  { fact, adds, doubt }: Omit<Candidate, 'rank'>,
  kind: FigureKind,
  conflict: string | null = null,
): ReadFigure {
  if (fact.value === null) return gap(DASH, fact.found);
  const value =
    adds === undefined ? fact.value : signed(fact.value, adds.isNegative() && !adds.isZero());
  const money = kind === 'money';
  const { aside } = fact.label;
  const { named, rival } = fact.heading;
  const { ownYear } = fact;
  const doubts = [
    conflict,
    doubt ?? null,
    rival === null
      ? null
      : `It stands between two names, "${named}" over it and "${rival}" under it.`,
    aside === null ? null : `Its label says more than is known here: "${aside}".`,
    fact.aside === null ? null : `The words over it say more than is known here: "${fact.aside}".`,
    ownYear === null
      ? null
      : `The company counts in years of its own: "${ownYear.name}" is taken to end on ${dateWords(ownYear.end)}.`,
    money && fact.scale === null ? SCALE_UNKNOWN : null,
    money && fact.currency === null ? CURRENCY_UNKNOWN : null,
  ].filter((one) => one !== null);
  const whole = money ? wholeUnits({ value, scale: fact.scale }) : null;
  return {
    value,
    unit: money
      ? fact.scale !== null && fact.currency === 'USD'
        ? unitOf(fact.scale)
        : null
      : kind === 'percent'
        ? 'PCT'
        : kind === 'count'
          ? 'COUNT'
          : null,
    ...fact.found,
    sure: doubts.length === 0,
    why: doubts.length === 0 ? null : doubts.join(' '),
    amount: whole?.toFixed() ?? null,
    ...(money && fact.ownUnit ? { ownUnit: true } : {}),
  };
}

/** Printed digits with the sign asked for. */
const signed = (digits: string, negative: boolean): string =>
  `${negative ? '-' : ''}${digits.replace('-', '')}`;

/** Whether two facts state one figure: the same, or one a rounding of the other. */
export function sameFigure(a: Fact, b: Fact): boolean {
  if (a.value === null || b.value === null) return a.value === b.value;
  if (a.kind !== 'plain' || b.kind !== 'plain') {
    const places = Math.min(placesOf(a.value), placesOf(b.value));
    return D(a.value)
      .minus(D(b.value))
      .abs()
      .lte(D('0.5').div(D('10').pow(places)));
  }
  const [one, two] = [wholeUnits(a), wholeUnits(b)];
  if (one === null || two === null) return D(a.value).abs().eq(D(b.value).abs());
  return one
    .abs()
    .minus(two.abs())
    .abs()
    .lte(roomFor([a, b]));
}
const placesOf = (digits: string): number => digits.split('.')[1]?.length ?? 0;

/** An answer that something on the paper speaks against. */
export function doubted(figure: ReadFigure, why: string): ReadFigure {
  if (figure.value === null) return figure;
  return { ...figure, sure: false, why: figure.why === null ? why : `${figure.why} ${why}` };
}

/** An answer without some of the reasons to look at it: what they rested on is no longer so. */
export function undoubted(figure: ReadFigure, reasons: readonly string[]): ReadFigure {
  if (figure.value === null || figure.why === null) return figure;
  const why = reasons
    .reduce((left, reason) => left.replace(reason, ''), figure.why)
    .replace(/ {2,}/g, ' ')
    .trim();
  if (why === figure.why) return figure;
  return { ...figure, sure: why === '', why: why === '' ? null : why };
}
