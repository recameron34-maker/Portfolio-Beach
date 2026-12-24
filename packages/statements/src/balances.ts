import { D, ZERO, dateWords } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { alsoSays, choose, figureOf, sameFigure } from './answers.js';
import type { Candidate } from './answers.js';
import { doubt, isUnread, note } from './draft.js';
import type { Draft } from './draft.js';
import { roomFor, saysTime, wholeUnits } from './facts.js';
import type { Fact } from './facts.js';
import type { PaperPeriod } from './period.js';
import { gap } from './reading.js';
import type { ReadFigure } from './reading.js';
import { rollOf } from './roll.js';
import type { Roll } from './roll.js';
import { listed, said, shownFor } from './say.js';
import type { Sheet } from './sheet.js';
import { MIXED, OF_THE_WHOLE, timedStripsOf } from './strips.js';
import type { Strip, TimedStrip } from './strips.js';
import type { Concept } from './vocabulary.js';
import { isOurShare } from './whose.js';

/*
 * The five lines that carry an account from the start of its period to the end. They are always
 * taken from one column, because only the figures of one column add up: ours before one that does
 * not say whose it is, and the time the paper is for before a longer or a shorter one.
 */

export const BALANCE_KEYS = [
  'beginning_capital_balance',
  'contributions_in_period',
  'distributions_in_period',
  'net_gain_loss',
  'ending_capital_balance',
] as const;

export function readBalances(
  sheet: Sheet,
  all: readonly Strip[],
  draft: Draft,
  /** Lines a sum shows to be since inception, and those among them: none of the period, if it has others. */
  apart: ReadonlySet<Fact> = new Set(),
): void {
  const { period } = sheet;
  const rest = all.map((strip) => ({
    ...strip,
    facts: strip.facts.filter((fact) => !apart.has(fact)),
  }));
  const strips = timedStripsOf(rest, period).some(tells) ? rest : all;
  const timed = timedStripsOf(strips, period);
  const owned = strips.some(({ owner }) => owner === 'ours');
  const rank = (strip: TimedStrip): number[] => [
    strip.owner === 'whole' ? 2 : strip.owner === 'unknown' && owned ? 1 : 0,
    rankOfTime(strip, period),
    // "Local Currency" and "Tax Basis" come after a column whose words are all known.
    strip.facts.some(({ aside }) => aside !== null) ? 1 : 0,
    strip.roll.check === null ? 1 : 0,
    // All of the vehicle before its limited partners alone, and one account before several together.
    strip.owner === 'whole' ? Number(isOfPartners(strip)) : Number(strip.total),
  ];
  const able = timed
    .filter((strip) => strip.owner !== 'other' && rankOfTime(strip, period) < NEVER && tells(strip))
    .map((strip) => ({ strip, rank: rank(strip), ties: strip.roll.check?.agrees === true }))
    .toSorted((a, b) => compare(a.rank, b.rank) || Number(b.ties) - Number(a.ties));
  const [first] = able;
  if (first === undefined) {
    // A summary of balances alone: the whole fund's with our share of it, or our own.
    if (readApart(sheet, strips, draft, sharesIn(strips).length > 0)) readShare(strips, draft);
    else noteShare(strips, draft);
    return;
  }
  const { strip: best } = first;
  if (best.owner === 'whole' && hasOwn(strips)) {
    readApart(sheet, strips, draft, false);
    leaveWhole(best.roll, draft);
    noteShare(strips, draft);
    checkShare(best.roll.closing, strips, draft);
    return;
  }
  if (best.owner === 'whole' && !readShare(strips, draft)) return;
  const equals = able.filter((one) => compare(one.rank, first.rank) === 0).map((one) => one.strip);
  const accounts = [...new Set(equals.flatMap(({ account }) => account ?? []))];
  if (accounts.length > 1) {
    leaveOut(draft, severalAccounts(accounts));
    return;
  }
  const roll = pooled(best, equals);
  answer(roll, draft);
  readParts(best.facts, roll, draft);
  if (roll.opening === null || roll.closing === null)
    readApart(sheet, strips, draft, best.owner === 'whole');
  // Without the balance they start from, only their own words say what time the lines are of.
  if (roll.opening === null && ![...roll.adds.keys()].some(saysTime))
    doubt(draft, MOVEMENTS, NO_TIME);
  if (roll.check !== null) {
    draft.checks.push({ name: OPENING_TO_CLOSING, ...roll.check });
    if (!roll.check.agrees)
      doubt(draft, BALANCE_KEYS, 'The lines between the two balances do not add up.');
  }
  if (best.mixed) doubt(draft, BALANCE_KEYS, MIXED);
  sayRival(best, equals, draft);
  checkClosings(best, timed, draft);
  if (best.owner !== 'whole') noteShare(strips, draft);
  sayTime(best, period, draft);
}

/** What the check of an account is called: whether the lines between its two balances add up. */
export const OPENING_TO_CLOSING = 'Opening to closing balance';
export const NO_TIME = 'The paper does not say whether it is for the period or since inception.';

const isOfPartners = ({ facts }: Strip): boolean => facts[0]?.scope === 'partners';

/** Our own balance stands beside the account of the whole fund. */
const hasOwn = (strips: readonly Strip[]): boolean =>
  strips.some(({ owner, facts }) => owner === 'ours' && facts.some(isClosing));
/** "Net asset value" on a statement is the one it is made for, though it does not say so. */
const isClosing = ({ name, kind, label, moment }: Fact): boolean =>
  name.concept === 'balance' &&
  kind === 'plain' &&
  label.carry !== 'gross' &&
  (moment === 'closing' || (moment === null && !name.bare));

/** What only the whole fund has: a gap that quotes its line. */
function leaveWhole({ opening, contributions, distributions, gain }: Roll, draft: Draft): void {
  const of = [opening, contributions[0], distributions[0], gain[0]];
  BALANCE_KEYS.slice(0, of.length).forEach((key, index) => {
    const fact = of[index];
    if (fact && isUnread(draft, key)) draft.figures[key] = gap(OF_THE_WHOLE, fact.found);
  });
}

const compare = (a: readonly number[], b: readonly number[]): number =>
  a.map((value, index) => value - (b[index] ?? 0)).find((difference) => difference !== 0) ?? 0;

/** A strip says something of the period when it has a movement, or a balance at its start. */
const tells = ({ roll }: TimedStrip): boolean =>
  roll.opening !== null ||
  roll.contributions.length + roll.distributions.length + roll.gain.length > 0;

const NEVER = 9;
/** How well a time answers "in the period": the paper's own first, and never since inception. */
function rankOfTime({ span, start, roll }: TimedStrip, period: PaperPeriod): number {
  if (span === 'to_date') return NEVER;
  // Loose lines that say no time come after an account that opens and says which it is for.
  if (span === null && roll.opening === null) return 5;
  if (span === null || span === 'period') return 1;
  if (start !== null && start === period.start) return 0;
  if (span === 'ltm') return NEVER;
  return { quarter: period.start === null ? 0 : 2, month: 3, year: 4 }[span];
}

export const severalAccounts = (accounts: readonly string[], total = false): string =>
  `The statement lists ${String(accounts.length)} accounts, ${listed(accounts)}, and ${total ? 'no total' : 'does not say which is ours'}.`;

function leaveOut(draft: Draft, why: string): void {
  for (const key of BALANCE_KEYS) draft.figures[key] = gap(why);
  note(draft, why);
}

/** The account of a strip, with what stands apart from it: the balances on a page of their own, or one card a figure. */
function pooled(best: TimedStrip, equals: readonly TimedStrip[]): Roll {
  if (best.roll.opening !== null && best.roll.closing !== null) return best.roll;
  const facts = [...new Set(equals.flatMap((strip) => strip.facts))].filter(
    ({ kind }) => kind === 'plain',
  );
  const isAt = (moment: Fact['moment']) => (fact: Fact) =>
    fact.name.concept === 'balance' && fact.moment === moment;
  const [opening, ...others] = facts.filter(isAt('opening'));
  const [closing, ...more] = facts.filter(isAt('closing'));
  if (opening === undefined || closing === undefined) return best.roll;
  const roll = rollOf([opening, ...facts.filter(({ moment }) => moment === null), closing]);
  const alone = others.length + more.length === 0;
  return roll.check?.agrees === true || (alone && roll.gain.length > 0) ? roll : best.roll;
}

// The answers.

function answer(roll: Roll, draft: Draft): void {
  const add = (fact: Fact): DecimalValue | undefined => roll.adds.get(fact);
  const minus = (fact: Fact): DecimalValue | undefined => add(fact)?.neg();
  const { figures } = draft;
  figures.beginning_capital_balance = balance(roll.opening);
  figures.ending_capital_balance = balance(roll.closing);
  figures.contributions_in_period = whole(roll.contributions, add, 'contributions');
  figures.distributions_in_period = whole(roll.distributions, minus, 'distributions');
  figures.net_gain_loss = gainOf(roll);
}

const balance = (fact: Fact | null): ReadFigure =>
  fact === null ? gap() : figureOf({ fact }, 'money');

type Adds = (fact: Fact) => DecimalValue | undefined;

/** A movement one line gives, or why it is not answered when several lines make it up. */
export function whole(facts: readonly Fact[], adds: Adds, what: string): ReadFigure {
  const [only] = facts;
  if (only === undefined) return gap();
  if (facts.length === 1) return figureOf({ fact: only, adds: adds(only) }, 'money');
  return gap(`The paper gives the ${what} in parts and no total: ${partsOf(facts, adds)}.`);
}

/** "Realized gain 500,000 and Management fees -45,000, together 455,000". */
function partsOf(facts: readonly Fact[], adds: Adds): string {
  const { show, unit } = shownFor(facts);
  const parts = facts.map((fact) => `${nameOn(fact)} ${show(adds(fact) ?? ZERO)}`);
  const sum = facts.reduce((total, fact) => total.plus(adds(fact) ?? ZERO), ZERO);
  return `${listed(parts)}, together ${show(sum)}${unit}`;
}
/** A line's own words, without the colon they may end in. */
export const nameOn = ({ label, heading, across }: Fact): string => {
  const text = (across ? heading.named : label.text).trim();
  return text.endsWith(':') ? text.slice(0, -1).trim() : text;
};

function gainOf({ gain, beside, adds, check }: Roll): ReadFigure {
  const add: Adds = (fact) => adds.get(fact);
  const [only] = gain;
  if (only === undefined || gain.length > 1) return whole(gain, add, 'gain');
  const why =
    beside.length > 0
      ? `This is before what the paper lists beside it: ${partsOf([only, ...beside], add)}.`
      : only.name.concept === 'gain' || check?.agrees === true
        ? null
        : `The paper calls it "${nameOn(only)}" and gives no net gain.`;
  return figureOf({ fact: only, adds: add(only), doubt: why }, 'money');
}

/** What the gain is made of. A cost is answered as what it costs, however it is printed. */
const PARTS: readonly { key: string; concept: Concept; cost: boolean }[] = [
  { key: 'fees_in_period', concept: 'fees_and_expenses', cost: true },
  { key: 'management_fees', concept: 'management_fees', cost: true },
  { key: 'partnership_expenses', concept: 'partnership_expenses', cost: true },
  { key: 'carried_interest', concept: 'carried_interest', cost: true },
  { key: 'investment_income', concept: 'income', cost: false },
  { key: 'realized_gain', concept: 'realized', cost: false },
  { key: 'unrealized_gain', concept: 'unrealized', cost: false },
];

/** What moved, and so is of some time. */
const MOVEMENTS: readonly string[] = [
  'contributions_in_period',
  'distributions_in_period',
  'net_gain_loss',
  ...PARTS.map(({ key }) => key),
];

/** "Net investment loss", "Net operating income (expense)": income less what the fund spent. */
const AFTER_COSTS = /\b(?:net|operating)\b/i;

function readParts(facts: readonly Fact[], roll: Roll, draft: Draft): void {
  const from = roll.opening === null ? -1 : facts.indexOf(roll.opening);
  const to = roll.closing === null ? -1 : facts.indexOf(roll.closing);
  const between = (from >= 0 && to > from ? facts.slice(from + 1, to) : facts).filter(
    ({ under, single, moment }) =>
      !single &&
      moment === null &&
      under?.concept !== 'contributions' &&
      under?.concept !== 'distributions',
  );
  const costs = new Set(PARTS.filter(({ cost }) => cost).map(({ concept }) => concept));
  const minus = between.some(
    ({ name, value }) => costs.has(name.concept) && value?.startsWith('-') === true,
  );
  for (const { key, concept, cost } of PARTS) {
    const found = between.filter(({ name }) => name.concept === concept);
    const [first] = found;
    if (first === undefined) continue;
    const adds: Adds = (fact) => {
      const value = wholeUnits(fact);
      return cost && minus ? value?.neg() : (value ?? undefined);
    };
    const figure = figureOf({ fact: first, adds: adds(first) }, 'money');
    draft.figures[key] = !found.every((fact) => sameFigure(fact, first))
      ? gap(`The paper has several lines for it: ${partsOf(found, adds)}.`)
      : concept === 'income' && AFTER_COSTS.test(first.label.text)
        ? { ...figure, sure: false, why: figure.why ?? 'The paper gives it after fees and costs.' }
        : figure;
  }
  const fees = between.filter(
    ({ name }) => costs.has(name.concept) && name.concept !== 'carried_interest',
  );
  if (isUnread(draft, 'fees_in_period') && fees.length > 1)
    draft.figures.fees_in_period = gap(
      'The paper gives fees and expenses on lines of their own and no total.',
    );
}

/**
 * Balances that stand apart from the lines of the period, as a summary has them. The whole fund's
 * are asked for only where our share of it is answered with them. Whether one of them is.
 */
function readApart(
  { facts }: Sheet,
  strips: readonly Strip[],
  draft: Draft,
  wholes: boolean,
): boolean {
  const owned = strips.some(({ owner }) => owner === 'ours');
  const all = strips.filter(({ owner }) => owner !== 'other');
  const accounts = [
    ...new Set(all.flatMap(({ account, total }) => (total ? [] : (account ?? [])))),
  ];
  const shared = wholes && !hasOwn(strips);
  let ofWhole = false;
  const before = facts.filter(({ moment, prior }) => moment === 'opening' && prior === 'period');
  for (const [key, moment] of [
    ['beginning_capital_balance', 'opening'],
    ['ending_capital_balance', 'closing'],
  ] as const) {
    if (!isUnread(draft, key)) continue;
    const isIt = (fact: Fact): boolean =>
      moment === 'closing'
        ? isClosing(fact)
        : fact.name.concept === 'balance' &&
          fact.kind === 'plain' &&
          fact.label.carry !== 'gross' &&
          fact.moment === moment;
    const candidates = all.flatMap(({ facts: own, owner, total, mixed }) =>
      own.filter(isIt).map((fact): Candidate => ({
        fact,
        rank: owner === 'whole' ? 2 : owner === 'unknown' && owned ? 1 : 0,
        order: (fact.moment === null ? 1 : 0) + (total ? 2 : 0),
        doubt: mixed ? MIXED : null,
      })),
    );
    if (moment === 'opening')
      candidates.push(...before.filter(isIt).map((fact) => ({ fact, rank: 1 })));
    if (candidates.length === 0) continue;
    const mine = candidates.filter(({ rank }) => shared || rank !== 2);
    const answer = choose(mine);
    if (accounts.length > 1) draft.figures[key] = gap(severalAccounts(accounts));
    else if (mine.length === 0) draft.figures[key] = gap(OF_THE_WHOLE, candidates[0]?.fact.found);
    else draft.figures[key] = answer?.figure ?? gap();
    ofWhole ||= mine.some(({ fact, rank }) => rank === 2 && fact === answer?.fact);
  }
  return ofWhole;
}

// What speaks against them.

/** Another column that could as well be ours, or the same account told differently elsewhere. */
function sayRival(best: TimedStrip, equals: readonly TimedStrip[], draft: Draft): void {
  const rival = equals.find((other) => other !== best && differs(best.roll, other.roll));
  if (rival === undefined) return;
  const [mine, theirs] = differs(best.roll, rival.roll) ?? [];
  if (mine === undefined || theirs === undefined) return;
  const why =
    rival.table === best.table && best.facts[0]?.across !== true
      ? `Two columns could both be ours, and nothing over them says which: "${mine.found.quote}" in one, "${theirs.found.quote}" in the other.`
      : alsoSays(mine, theirs);
  note(draft, why);
  doubt(draft, BALANCE_KEYS, why);
}

/** The first figure two accounts both state and state differently. */
function differs(a: Roll, b: Roll): [Fact, Fact] | null {
  const pairs = [
    [a.closing, b.closing],
    [a.opening, b.opening],
    [a.gain[0], b.gain[0]],
    [a.contributions[0], b.contributions[0]],
    [a.distributions[0], b.distributions[0]],
  ] as const;
  const odd = pairs.find(
    ([one, two]) =>
      one !== null &&
      one?.name.concept === two?.name.concept &&
      one !== undefined &&
      two &&
      !sameFigure(one, two),
  );
  const [one, two] = odd ?? [];
  return one && two ? [one, two] : null;
}

/** The quarter, the year and the time since inception all end on the same day, so on the same balance. */
function checkClosings(best: TimedStrip, strips: readonly TimedStrip[], draft: Draft): void {
  const { closing } = best.roll;
  const value = closing === null ? null : wholeUnits(closing);
  if (closing === null || value === null) return;
  const others = strips.filter(
    ({ table, owner, account, total, span }) =>
      table === best.table &&
      owner === best.owner &&
      account === best.account &&
      total === best.total &&
      span !== best.span,
  );
  const closings = others.flatMap(({ roll }) => roll.closing ?? []);
  const odd = closings.find((other) => other !== closing && !sameFigure(other, closing));
  const columns = new Set([closing, ...closings].map(({ column }) => column));
  if (columns.size < 2) return;
  const { show, unit } = shownFor([closing, ...closings]);
  const other = odd === undefined ? null : wholeUnits(odd);
  draft.checks.push({
    name: 'One closing balance in every column',
    agrees: odd === undefined,
    says:
      other === null
        ? `The ${String(columns.size)} columns that end on this day all close on ${show(value)}${unit}.`
        : `One column closes on ${show(value)} and another on ${show(other)}: ${show(other.minus(value).abs())} apart${unit}.`,
  });
  if (odd !== undefined)
    doubt(
      draft,
      ['ending_capital_balance'],
      'Another column for the same day closes on another balance.',
    );
}

const sharesIn = (strips: readonly Strip[]): Fact[] =>
  strips.flatMap(({ owner, facts }) => (owner === 'other' ? [] : facts.filter(isOurShare)));

const WHOLE_ONLY =
  'The balances are those of the whole vehicle, and the paper gives neither our share nor our own account.';

/** Balances of the whole vehicle are of use only with our share of it. Whether the paper gives one. */
function readShare(strips: readonly Strip[], draft: Draft): boolean {
  const share = choose(
    sharesIn(strips).map((fact) => ({ fact, rank: 0 })),
    'percent',
  );
  if (share === null) {
    leaveOut(draft, WHOLE_ONLY);
    return false;
  }
  draft.figures.investor_share_pct = share.figure;
  note(draft, 'The balances are those of the whole vehicle, and the paper gives our share of it.');
  return true;
}

/** Our balance beside the whole fund's: our percentage of the one should make the other. */
function checkShare(closing: Fact | null, strips: readonly Strip[], draft: Draft): void {
  const own = strips.find(({ owner }) => owner === 'ours')?.facts.find(isClosing);
  const [share, ...others] = sharesIn(strips);
  if (!closing || !own || !share?.value || others.length > 0) return;
  const [whole, ours] = [wholeUnits(closing), wholeUnits(own)];
  if (whole === null || ours === null) return;
  const part = D(share.value);
  const made = whole.times(part);
  // As exact as the percentage is printed: 2.5% is anything from 2.45% to 2.55%.
  const room = whole.abs().times(D('0.005').div(D('10').pow(share.places)));
  const agrees = made
    .minus(ours)
    .abs()
    .lte(room.plus(roomFor([closing, own])));
  const { show, unit } = shownFor([closing, own]);
  const sum = `${said(part.times('100'), share.places)}% of ${show(whole)} = ${show(made)}`;
  draft.checks.push({
    name: 'Our share of the balance',
    agrees,
    says: agrees
      ? `${sum}, as the paper says${unit}.`
      : `${sum}, and the paper says ${show(ours)}: ${show(made.minus(ours).abs())} apart${unit}. Fees and carried interest that are not the same for every investor can explain it.`,
  });
  if (!agrees)
    doubt(draft, ['ending_capital_balance'], 'Our share of the whole balance is another figure.');
}

function noteShare(strips: readonly Strip[], draft: Draft): void {
  const [share] = sharesIn(strips);
  if (share === undefined) return;
  const why = `The paper prints a share, "${share.found.quote}", beside balances that are taken as our own.`;
  note(draft, why);
  draft.figures.investor_share_pct = gap(why);
}

/** Says which time the lines are for when it is not the one the paper is for. */
function sayTime({ span, start }: TimedStrip, period: PaperPeriod, draft: Draft): void {
  if (span !== 'year' && span !== 'month' && span !== 'quarter') return;
  if (start === null || start === period.start) return;
  const time = { year: 'the year to date', month: 'the last month', quarter: 'the quarter' }[span];
  if (period.start === null && span === 'quarter') return;
  note(
    draft,
    `The lines of the period are for ${time}, from ${dateWords(start)}: the paper gives no others.`,
  );
  if (period.start !== null)
    doubt(
      draft,
      BALANCE_KEYS.filter((key) => key !== 'ending_capital_balance'),
      `It is for ${time}, and the paper is for the time from ${dateWords(period.start)}.`,
    );
}

/** The amounts of some lines added up, or null when the unit of one is not known. */
export function sumOf(facts: readonly Fact[]): DecimalValue | null {
  let sum = ZERO;
  for (const fact of facts) {
    const value = fact.value === null ? ZERO : wholeUnits(fact);
    if (value === null) return null;
    sum = sum.plus(value.abs());
  }
  return sum;
}

/** Whether two amounts are one, within what rounding their lines can do. */
export const meets = (a: DecimalValue, b: DecimalValue, facts: readonly Fact[]): boolean =>
  a.minus(b).abs().lte(roomFor(facts));
