/**
 * Where an IRR lies, in floating point: a place to look, never an answer. `irr.ts` takes the place
 * from here and works the rate out in decimals. Not exported from the package.
 *
 * What comes in and what goes out are weighed apart, each discounted at a growth of so much a day
 * (ln(1 + rate) over the days of a year), and set against each other by the logarithm of one over
 * the other, the lead: above zero where what comes in is worth more, zero at an IRR. Weighed apart,
 * nothing is lost where the two nearly cancel. As a logarithm the lead neither overflows nor fades,
 * over any span of years, and it is so close to a straight line that Newton's steps find its zero
 * within a few looks.
 */

/** What comes in, or what goes out: the total of each of its days, in days after the first of all. */
export interface Side {
  readonly first: number;
  readonly last: number;
  readonly days: readonly { readonly day: number; readonly size: number }[];
}

/**
 * Two of the rates looked at, the lower first, between which the lead changes its sign: as growths
 * a day, each as near to its rate as floating point comes.
 */
export interface Crossing {
  readonly from: number;
  readonly to: number;
  /** Whether what comes in is worth more at the lower of the two. */
  readonly ahead: boolean;
}

interface Look {
  readonly lead: number;
  /** The mean day of what comes in, and of what goes out, each day counting by what it is worth. */
  readonly coming: number;
  readonly going: number;
}

/** A lead no larger than this may be all rounding: thousands of flows over decades leave less. */
const ROUNDING = 1e-12;
/** Steps to the zero of a lead; a handful is usual, and the halvings among them end the rest. */
const MOST_STEPS = 100;

/** The logarithm of what a side is worth on the first day, and the mean day of that worth. */
function weigh({ first, last, days }: Side, growth: number): { log: number; mean: number } {
  // Counted from the day that is discounted least, so that no factor is above one.
  const from = growth >= 0 ? first : last;
  let worth = 0;
  let moment = 0;
  for (const { day, size } of days) {
    const part = size * Math.exp(-growth * (day - from));
    worth += part;
    moment += part * (day - from);
  }
  return { log: Math.log(worth) - growth * from, mean: from + moment / worth };
}

function look(inflows: Side, outflows: Side, growth: number): Look {
  const coming = weigh(inflows, growth);
  const going = weigh(outflows, growth);
  return { lead: coming.log - going.log, coming: coming.mean, going: going.mean };
}

/*
 * The rates looked at, by their place: a tenth of a point apart from -99.99% to 200.01%, then 25
 * points apart from 225% to 10,000%. The two ends are taken a hair outside, so a rate exactly there
 * is between two looks.
 */
const LAST_FINE = 3000;
const LAST_PLACE = 3392;
function rateAt(place: number): number {
  if (place === 0) return -0.9999000000001;
  if (place === LAST_PLACE) return 100.0000001;
  return place <= LAST_FINE ? -0.9999 + place / 1000 : 2.25 + (place - LAST_FINE - 1) / 4;
}
/** The digits after the point that the longest of them has: written to so many, each is exact. */
const RATE_PLACES = 13;
/** Where a rate stands among the places: a fraction between two of them. */
const placeOf = (rate: number): number =>
  rate <= rateAt(LAST_FINE) ? (rate + 0.9999) * 1000 : LAST_FINE + 1 + (rate - 2.25) * 4;

/**
 * How far the growth can rise from a look before a lead can have closed. It closes by as many days
 * as the mean day of the side ahead lies after that of the other side. As the growth rises both
 * means move toward their first days, so the mean of the side ahead counts as it is at the most.
 * The other's never passes its first day (`most`), and moves by its variance, which is no more than
 * the square of half its span (`bend`). Each bound gives a distance, and the farther one holds.
 */
function clearance(lead: number, ahead: number, behind: number, other: Side): number {
  const most = ahead - other.first;
  if (most <= 0) return Infinity;
  const now = ahead - behind;
  const bend = ((other.last - other.first) / 2) ** 2;
  const reach = Math.sqrt(now * now + 2 * bend * lead);
  // One root of lead = now x + bend x^2 / 2, written so that nothing cancels.
  const bent = now > 0 ? (2 * lead) / (now + reach) : (reach - now) / bend;
  return Math.max(lead / most, bent);
}

/**
 * Where the lead changes its sign from one of the rates above to the next. Rates at which it is
 * certain to have the sign of the look before are passed over: what is found is what a look at
 * every one of them finds, in a few dozen looks as a rule where that takes 3,393. The signs decide
 * whether there is a rate at all, so one that rounding could have turned is taken from `exactSign`,
 * which works it out in decimals. A rate that is itself a root has no sign: the next one decides.
 */
export function crossings(
  inflows: Side,
  outflows: Side,
  basis: number,
  exactSign: (rate: string) => number,
): Crossing[] {
  const found: Crossing[] = [];
  let last: { growth: number; ahead: boolean } | null = null;
  let place = 0;
  while (place <= LAST_PLACE) {
    const rate = rateAt(place);
    const growth = Math.log1p(rate) / basis;
    const { lead, coming, going } = look(inflows, outflows, growth);
    place++;
    const certain = Math.max(0, Math.abs(lead) - ROUNDING);
    const sign = certain > 0 ? lead : exactSign(rate.toFixed(RATE_PLACES));
    if (sign === 0) continue;
    const ahead = sign > 0;
    if (last !== null && last.ahead !== ahead) {
      found.push({ from: last.growth, to: growth, ahead: last.ahead });
    }
    last = { growth, ahead };
    const clear = ahead
      ? clearance(certain, coming, going, outflows)
      : clearance(certain, going, coming, inflows);
    // Never past the last: a rate of exactly 10,000% is told from none by a look just outside it.
    const next = Math.floor(placeOf(Math.expm1((growth + clear) * basis))) + 1;
    place = Math.max(place, Math.min(next, LAST_PLACE));
  }
  return found;
}

/**
 * The growth at which the lead is zero within a crossing, as near as floating point comes, and the
 * days by which it closes there. Newton's steps from the guess, or from the middle when the guess
 * lies outside, with a halving wherever a step would leave what is left of the crossing.
 */
export function zeroOf(
  inflows: Side,
  outflows: Side,
  { from, to, ahead }: Crossing,
  guess: number,
): { growth: number; closing: number } {
  let low = from;
  let high = to;
  let growth = guess > low && guess < high ? guess : (low + high) / 2;
  let nearest = Infinity;
  for (let steps = 1; ; steps++) {
    const { lead, coming, going } = look(inflows, outflows, growth);
    if (lead > 0 === ahead) low = growth;
    else high = growth;
    const closing = coming - going;
    const next = growth + lead / closing;
    const inside = next >= low && next <= high;
    // Within rounding and no nearer than the look before: floating point has no more to say.
    const off = Math.abs(lead);
    if (off === 0 || (off <= ROUNDING && off >= nearest) || steps === MOST_STEPS) {
      return { growth: inside ? next : growth, closing };
    }
    nearest = off;
    growth = inside ? next : (low + high) / 2;
  }
}
