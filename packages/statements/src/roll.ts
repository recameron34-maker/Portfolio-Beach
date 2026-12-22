import { D, ZERO } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import type { Scale } from './amounts.js';
import { wholeUnits } from './facts.js';
import type { Fact } from './facts.js';
import { said } from './say.js';
import type { Concept } from './vocabulary.js';

/*
 * An account from its opening balance to its closing one. The lines between are printed in many
 * ways: money paid out and fees with a minus or without, a net gain before its parts or after
 * them or not at all, subtotals of cash. Only one way of reading them adds up to the closing
 * balance, so each way there is a reason for is tried in turn, and what adds up says which line
 * is a total and which way each figure counts. When none adds up, the plainest way says by how
 * much it is off.
 */

export interface Roll {
  opening: Fact | null;
  closing: Fact | null;
  /** The lines of each movement: one is the whole of it, several are its parts. */
  contributions: Fact[];
  distributions: Fact[];
  gain: Fact[];
  /** Fees and carried interest that a stated gain leaves out. */
  beside: Fact[];
  /** What each line adds, in whole units. */
  adds: ReadonlyMap<Fact, DecimalValue>;
  check: { agrees: boolean; says: string } | null;
}

/** What each total can be a total of. */
const COSTS: readonly Concept[] = [
  'management_fees',
  'partnership_expenses',
  'fees_and_expenses',
  'offsets',
];
const GAINS: readonly Concept[] = [
  ...COSTS,
  'income',
  'realized',
  'unrealized',
  'realized_and_unrealized',
  'carried_interest',
  'other_movement',
];
const FLOWS: readonly Concept[] = [
  'contributions',
  'contributions_part',
  'distributions',
  'distributions_part',
];
const HOLDS: Readonly<Partial<Record<Concept, readonly Concept[]>>> = {
  contributions: ['contributions_part', 'contributions'],
  distributions: ['distributions_part', 'distributions'],
  net_flows: FLOWS,
  fees_and_expenses: COSTS,
  income: ['income', ...COSTS],
  realized_and_unrealized: ['realized', 'unrealized'],
  gain: [...GAINS, 'gain'],
  net_change: [...FLOWS, ...GAINS, 'net_flows', 'gain'],
};
const MOVES: ReadonlySet<Concept> = new Set<Concept>([
  ...FLOWS,
  ...GAINS,
  'net_flows',
  'gain',
  'net_change',
]);

/** A line with what it counts as in one way of reading the paper, and what it adds. */
interface Line {
  fact: Fact;
  concept: Concept;
  adds: DecimalValue;
}

export function rollOf(facts: readonly Fact[]): Roll {
  const { opening, closing, moves } = segmentOf(facts);
  const ways = moves.length === 0 ? [] : waysOf(moves);
  const start = opening === null ? null : wholeUnits(opening);
  const end = closing === null ? null : wholeUnits(closing);
  const [plain = []] = ways;
  if (opening === null || closing === null || start === null || end === null || ways.length === 0)
    return { opening, closing, ...sorted(plain), check: null };
  const off = (way: readonly Line[]): DecimalValue =>
    way.reduce((total, { adds }) => total.plus(adds), start).minus(end);
  const fits = (way: readonly Line[]): boolean =>
    off(way)
      .abs()
      .lte(roomFor([opening, closing, ...way.map(({ fact }) => fact)]));
  const way = ways.find(fits) ?? plain;
  const roll = sorted(way);
  return { opening, closing, ...roll, check: checkOf(roll, opening, closing, off(way), fits(way)) };
}

/** Half of the last printed place of every line, and never less than one unit. */
export function roomFor(facts: readonly Fact[]): DecimalValue {
  const half = facts.reduce((total, { scale, places }) => {
    const unit = wholeUnits({ value: '1', scale: scale ?? 'ones' }) ?? ZERO;
    return total.plus(unit.div(D('10').pow(places)).div('2'));
  }, ZERO);
  return half.gt('1') ? half : D('1');
}

// Which lines stand between the two balances.

function segmentOf(facts: readonly Fact[]): {
  opening: Fact | null;
  closing: Fact | null;
  moves: Fact[];
} {
  const isBalance = (fact: Fact, moment: 'opening' | 'closing'): boolean =>
    fact.name.concept === 'balance' && fact.moment === moment && fact.value !== null;
  const plain = (moment: 'opening' | 'closing'): number[] => {
    const all = facts.flatMap((fact, at) => (isBalance(fact, moment) ? [at] : []));
    // A balance before carried interest is a step on the way when one after it is printed too.
    const net = all.filter((at) => facts[at]?.label.carry !== 'gross');
    return net.length > 0 ? net : all;
  };
  const [openings, closings] = [plain('opening'), plain('closing')];
  const moving = (from: number, to: number): Fact[] =>
    facts.slice(from, to).filter(({ name, single }) => MOVES.has(name.concept) && !single);
  // The last pair in order is the newest of several quarters set one under the other.
  for (const close of closings.toReversed()) {
    const open = openings.filter((at) => at < close).at(-1);
    if (open === undefined) continue;
    const between = moving(open, close);
    if (between.length > 0)
      return { opening: facts[open] ?? null, closing: facts[close] ?? null, moves: between };
  }
  return {
    opening: facts[openings[0] ?? -1] ?? null,
    closing: facts[closings[0] ?? -1] ?? null,
    moves: moving(0, facts.length),
  };
}

// The ways to read them.

/** Every way of reading the lines there is a reason for, the plainest first. */
function waysOf(moves: readonly Fact[]): Line[][] {
  const ways: Line[][] = [];
  for (const under of moves.some(isUnderFlow) ? [true, false] : [true])
    for (const sign of SIGNS) {
      const costs = moves.filter(({ name }) => isCost(name.concept));
      const lines = moves.map((fact) => {
        const concept = under && isUnderFlow(fact) ? partOf(fact) : fact.name.concept;
        return { fact, concept, adds: sign(concept, wholeUnits(fact) ?? ZERO, costs) };
      });
      ways.push(...readings(lines));
    }
  return ways;
}

const isUnderFlow = ({ under, name }: Fact): boolean =>
  (under?.concept === 'contributions' || under?.concept === 'distributions') &&
  !FLOWS.includes(name.concept) &&
  isCost(name.concept);
const partOf = ({ under }: Fact): Concept =>
  under?.concept === 'distributions' ? 'distributions_part' : 'contributions_part';
const isCost = (concept: Concept): boolean =>
  concept === 'carried_interest' || (concept !== 'offsets' && COSTS.includes(concept));

type Sign = (concept: Concept, value: DecimalValue, costs: readonly Fact[]) => DecimalValue;
const paysIn = (concept: Concept): boolean =>
  concept === 'contributions' || concept === 'contributions_part' || concept === 'offsets';
const paysOut = (concept: Concept): boolean =>
  concept === 'distributions' || concept === 'distributions_part';

const SIGNS: readonly Sign[] = [
  // By meaning. Where one cost is printed with a minus, one without is a cost given back.
  (concept, value, costs) => {
    if (paysIn(concept)) return value.abs();
    if (paysOut(concept)) return value.abs().neg();
    const minus = costs.some((fact) => fact.value?.startsWith('-') === true);
    return isCost(concept) && !minus ? value.neg() : value;
  },
  // As printed, but for money out printed without a minus.
  (concept, value) =>
    (paysOut(concept) || isCost(concept)) && value.gt(ZERO) ? value.neg() : value,
  (concept, value) => (paysOut(concept) ? value.neg() : value),
  (_concept, value) => value,
];

/** The lines that count, for one choice of signs: totals without their parts, or parts without totals. */
function readings(lines: readonly Line[]): Line[][] {
  const tops = withoutParts(lines);
  const change = tops.filter(({ concept }) => concept !== 'net_change');
  const gain = change.some(({ concept }) => concept === 'gain');
  const flows = change.filter(({ concept }) => FLOWS.includes(concept) || concept === 'net_flows');
  const stated = change.filter(({ concept }) => concept === 'gain');
  const costs = change.filter(({ concept }) => isCost(concept) || concept === 'offsets');
  const held = (line: Line): boolean =>
    change.some((total) => total !== line && HOLDS[total.concept]?.includes(line.concept) === true);
  const holds = (line: Line): boolean =>
    change.some((part) => part !== line && HOLDS[line.concept]?.includes(part.concept) === true);
  return [
    change,
    change.filter((line) => !held(line)),
    ...(gain
      ? [
          [...flows, ...stated],
          [...flows, ...stated, ...costs],
        ]
      : []),
    change.filter((line) => !holds(line)),
    // "Net increase in partners' capital" is the gain where nothing else is.
    ...(gain
      ? []
      : [tops.filter(({ concept }) => FLOWS.includes(concept) || concept === 'net_change')]),
  ].filter((way) => way.length > 0);
}

/** The lines without those a total beside them adds up. */
function withoutParts(lines: readonly Line[]): Line[] {
  const tops: Line[] = [];
  let skip = 0;
  lines.forEach((line, index) => {
    if (skip > 0) {
      skip -= 1;
      return;
    }
    const kinds = HOLDS[line.concept];
    if (kinds === undefined) {
      tops.push(line);
      return;
    }
    const before = runOf(tops.toReversed(), kinds);
    const behind = matching(before, line);
    // Cash in and out, and the whole change, are asked for line by line: their sum is dropped.
    const step = line.concept === 'net_flows' || line.concept === 'net_change';
    if (behind > 0) {
      if (step) return;
      tops.splice(tops.length - behind, behind);
    } else {
      const after = matching(runOf(lines.slice(index + 1), kinds), line);
      if (step && after > 0) return;
      // One line after a total is a part of it only when it is no total of its own kind.
      skip = after === 1 && lines[index + 1]?.concept === line.concept ? 0 : after;
    }
    tops.push(line);
  });
  return tops;
}

function runOf(lines: readonly Line[], kinds: readonly Concept[]): Line[] {
  const end = lines.findIndex(({ concept }) => !kinds.includes(concept));
  return lines.slice(0, end === -1 ? lines.length : end);
}

/** How many lines of a run, from its near end, add up to a total: the most that do. */
function matching(run: readonly Line[], total: Line): number {
  let sum = ZERO;
  let most = 0;
  run.forEach((line, index) => {
    sum = sum.plus(line.adds);
    const room = roomFor([total.fact, ...run.slice(0, index + 1).map(({ fact }) => fact)]);
    if (sum.minus(total.adds).abs().lte(room) && !total.adds.isZero()) most = index + 1;
  });
  return most;
}

/** The lines of one way by what they are part of. */
function sorted(
  way: readonly Line[],
): Pick<Roll, 'contributions' | 'distributions' | 'gain' | 'beside' | 'adds'> {
  const of = (test: (concept: Concept) => boolean): Fact[] =>
    way.filter(({ concept }) => test(concept)).map(({ fact }) => fact);
  const stated = of((concept) => concept === 'gain');
  const rest = of(
    (concept) => !FLOWS.includes(concept) && concept !== 'net_flows' && concept !== 'gain',
  );
  return {
    contributions: of((concept) => concept === 'contributions' || concept === 'contributions_part'),
    distributions: of((concept) => concept === 'distributions' || concept === 'distributions_part'),
    gain: stated.length > 0 ? stated : rest,
    beside: stated.length > 0 ? rest : [],
    adds: new Map(way.map(({ fact, adds }) => [fact, adds])),
  };
}

// What it says.

const SCALES: Readonly<Record<Scale, string | null>> = {
  ones: null,
  thousands: 'in thousands',
  millions: 'in millions',
  billions: 'in billions',
};

function checkOf(
  roll: Pick<Roll, 'contributions' | 'distributions' | 'gain' | 'beside' | 'adds'>,
  opening: Fact,
  closing: Fact,
  off: DecimalValue,
  agrees: boolean,
): { agrees: boolean; says: string } {
  const all = [opening, closing, ...roll.adds.keys()];
  const [scale] = new Set(all.map((fact) => fact.scale));
  const same = all.every((fact) => fact.scale === scale);
  const unit = same && scale !== null && scale !== undefined ? scale : 'ones';
  const one = wholeUnits({ value: '1', scale: unit }) ?? D('1');
  const places = Math.max(...all.map((fact) => (fact.scale === unit ? fact.places : 0)));
  const show = (value: DecimalValue): string => said(value.abs().div(one), places);
  const sum = (facts: readonly Fact[]): DecimalValue =>
    facts.reduce((total, fact) => total.plus(roll.adds.get(fact) ?? ZERO), ZERO);
  const term = (facts: readonly Fact[], words: (value: DecimalValue) => string): string => {
    const value = sum(facts);
    return value.isZero() ? '' : ` ${value.lt(ZERO) ? '-' : '+'} ${show(value)} ${words(value)}`;
  };
  const others = [...roll.gain, ...roll.beside];
  const flows = [...roll.adds.keys()].filter((fact) => fact.name.concept === 'net_flows');
  const start = wholeUnits(opening) ?? ZERO;
  const end = wholeUnits(closing) ?? ZERO;
  const left = [
    `${start.lt(ZERO) ? '-' : ''}${show(start)} at the start`,
    term(roll.contributions, () => 'contributed'),
    term(roll.distributions, () => 'distributed'),
    term(flows, () => 'of cash in and out'),
    term(others, (value) =>
      others.length > 1
        ? 'of gains, income and costs'
        : value.lt(ZERO)
          ? 'of net loss'
          : 'of net gain',
    ),
  ].join('');
  const made = end.plus(off);
  const result = `${made.lt(ZERO) ? '-' : ''}${show(made)}`;
  const printed = `${end.lt(ZERO) ? '-' : ''}${show(end)}`;
  const tail = SCALES[unit] === null ? '.' : ` (${SCALES[unit] ?? ''}).`;
  const verdict = off.isZero()
    ? `, as the paper says${tail}`
    : `, and the paper says ${printed}: ${show(off)} apart${agrees ? `, which rounding explains` : ''}${tail}`;
  return { agrees, says: `${left} = ${result}${verdict}` };
}
