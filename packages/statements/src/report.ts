import { D, ZERO, addDays, addYears, parseIso } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { choose } from './answers.js';
import type { Answer, Candidate } from './answers.js';
import { NO_TIME, meets, nameOn } from './balances.js';
import { commitmentLines, readCommitment } from './commitment.js';
import { doubt, draftOf, isUnread, note } from './draft.js';
import type { Draft } from './draft.js';
import { roomFor, wholeUnits } from './facts.js';
import type { Clock, Fact } from './facts.js';
import { strangersIn } from './headings.js';
import { wordsOf } from './names.js';
import { gap } from './reading.js';
import { holdToAmounts, readReturns } from './returns.js';
import { shownFor } from './say.js';
import type { Sheet } from './sheet.js';
import { stripsOf } from './strips.js';
import type { Strip } from './strips.js';
import type { Concept } from './vocabulary.js';
import { withOwners } from './whose.js';
import { plainWords } from './words.js';

/*
 * A quarterly report, on one company or on a whole fund. A company's sales and earnings are asked
 * for over twelve months: a report that has them for the quarter only leaves a gap that says so.
 * What a company owns and owes stands at a day. A fund's report is read like a statement of the
 * whole fund's account.
 */

// One company.

interface Flow {
  key: string;
  /** The same a year earlier, where the record asks for it. */
  before: string | null;
  concepts: readonly Concept[];
  words: string;
}
const FLOWS: readonly Flow[] = [
  { key: 'revenue_ltm', before: 'revenue_ltm_prior_year', concepts: ['revenue'], words: 'revenue' },
  {
    key: 'ebitda_ltm',
    before: 'ebitda_ltm_prior_year',
    concepts: ['ebitda', 'adjusted_ebitda'],
    words: 'EBITDA',
  },
  { key: 'capex_ltm', before: null, concepts: ['capex'], words: 'capital expenditure' },
];

const STANDING = [
  ['enterprise_value', 'enterprise_value'],
  ['net_debt', 'net_debt'],
  ['cash', 'cash'],
  ['total_equity', 'total_equity'],
  ['gross_debt', 'gross_debt'],
  ['fund_fair_value', 'fund_fair_value'],
  ['fund_cost', 'fund_cost'],
] as const satisfies readonly (readonly [string, Concept])[];

export function readCompany(sheet: Sheet, company: string | null = null): Draft {
  const draft = draftOf('company_report');
  draft.figures.period_end = sheet.period.figures.period_end;
  const whole = sheet.facts.filter(({ account, single }) => account === null && !single);
  const all = whole
    .filter(({ basis }) => basis === null)
    .map((fact) => asAmount(besideIt(fact, company)));
  const plans = whole.filter(({ basis, prior }) => basis === 'plan' && prior === null);
  const flows = new Map<string, Fact>();
  const { start, end } = sheet.period;
  for (const flow of FLOWS) readFlow(flow, all, { draft, flows, plans, start, end });
  checkMargin(flows, all, draft);
  const { facts: now, doubts } = signed(
    all.filter(({ prior, moment }) => prior === null && moment !== 'opening').map(withoutLess),
  );
  const chosen = new Map<string, Fact>();
  for (const [key, concept] of STANDING) {
    const answer = choose(
      concept === 'fund_fair_value' ? valued(now) : standing(now, concept, 'plain', doubts),
    );
    if (answer === null) {
      const isIt = (fact: Fact): boolean => fact.value !== null && isOf(fact, concept, 'plain');
      const [plan, other] = [plans.find(isIt), latestOf(all.filter(isIt))];
      if (plan !== undefined) draft.figures[key] = gap(PLAN_ONLY, plan.found);
      else if (other !== null) draft.figures[key] = gap(OTHER_DAY, other.found);
      continue;
    }
    draft.figures[key] = answer.figure;
    if (answer.fact.value !== null) chosen.set(key, answer.fact);
  }
  const owned = choose(standing(now, 'ownership', 'percent'), 'percent');
  if (owned !== null) draft.figures.sponsor_ownership_pct = owned.figure;
  const people = choose(
    standing(now, 'headcount', 'plain').filter(({ fact }) => fact.places === 0),
    'count',
  );
  if (people !== null) draft.figures.headcount = people.figure;
  checkDebt(chosen, draft);
  checkValue(chosen, now, draft);
  return draft;
}

const PLAN_ONLY = 'The paper gives a plan for it and not what it was.';

/**
 * The words over a column may name a part of the company, or another it is held against:
 * "Northern region", "Peer median". Its own name says nothing new.
 */
function besideIt(fact: Fact, company: string | null): Fact {
  const { name, text } = fact.heading;
  const own = new Set(wordsOf(company ?? ''));
  const others = name === null ? strangersIn(text).filter((word) => !own.has(word)) : [];
  return { ...fact, aside: others.length > 0 ? text : null };
}

// Signs. A statement of cash flows prints what was spent in brackets, and a bridge what it takes off.

/** What is spent, owed or paid for something is an amount, whichever way it is printed. */
const AMOUNTS: ReadonlySet<Concept> = new Set<Concept>(['capex', 'gross_debt', 'fund_cost']);
const TAKEN_OFF: ReadonlySet<Concept> = new Set<Concept>(['net_debt', 'cash', 'minority']);

const isBelow = ({ value }: Fact): boolean => value?.startsWith('-') === true;
const turned = (fact: Fact): Fact =>
  fact.value === null
    ? fact
    : { ...fact, value: isBelow(fact) ? fact.value.slice(1) : `-${fact.value}` };
const asAmount = (fact: Fact): Fact =>
  AMOUNTS.has(fact.name.concept) && isBelow(fact) ? turned(fact) : fact;

/** "Less: net debt (91.5)" is a net debt of 91.5: the brackets say again that it is taken off. */
const withoutLess = (fact: Fact): Fact =>
  fact.label.sign === '-' && TAKEN_OFF.has(fact.name.concept) && isBelow(fact)
    ? turned(fact)
    : fact;

/** "Net debt / (net cash)": the word in brackets is what brackets around the figure mean. */
const CASH_IN_BRACKETS = /\(\s?(?:net )?cash\s?\)/i;
const DEBT_IN_BRACKETS = /\(\s?(?:net )?debt\s?\)/i;
const DEBT_OR_CASH = 'The paper prints it in brackets, which may mean cash in hand or a debt.';
const OVERDRAWN =
  'The paper prints it in brackets, which may mean that it is taken off or that it is owed.';

/**
 * Which way net debt and cash are printed. What they make settles it: debt less cash, or what a
 * company is worth less what its owners have. Then the label does, and with neither a figure in
 * brackets is not sure.
 */
function signed(now: readonly Fact[]): { facts: Fact[]; doubts: Map<Fact, string> } {
  const doubts = new Map<Fact, string>();
  const facts = now.map((fact) => {
    const { concept } = fact.name;
    if (concept !== 'net_debt' && concept !== 'cash') return fact;
    const beside = (other: Concept): Fact | undefined => {
      const all = now.filter(({ name, table }) => name.concept === other && table === fact.table);
      return all.find(({ column }) => column === fact.column) ?? all[0];
    };
    const proven = provenBy(fact, beside);
    if (proven !== null) return proven;
    const { text } = fact.label;
    if (concept === 'cash') {
      if (!isBelow(fact)) return fact;
      const cash = turned(fact);
      doubts.set(cash, OVERDRAWN);
      return cash;
    }
    if (DEBT_IN_BRACKETS.test(text)) return turned(fact);
    if (isBelow(fact) && !CASH_IN_BRACKETS.test(text)) doubts.set(fact, DEBT_OR_CASH);
    return fact;
  });
  return { facts, doubts };
}

/** The figure with the sign that makes a sum with those beside it come out, or null when none does. */
function provenBy(fact: Fact, beside: (concept: Concept) => Fact | undefined): Fact | null {
  const bothWays = (one: Fact | undefined): Fact[] => (one === undefined ? [] : [one, turned(one)]);
  const comesOut = (whole: Fact, off: readonly Fact[], left: Fact): boolean => {
    const amounts = [whole, ...off, left].map(wholeOf);
    if (amounts.some((amount) => amount === null)) return false;
    const [all, ...others] = amounts.map((amount) => amount ?? ZERO);
    const rest = others.pop();
    if (all === undefined || rest === undefined) return false;
    const made = others.reduce((sum, one) => sum.minus(one), all);
    return meets(made, rest, [whole, ...off, left]);
  };
  const debt = beside('gross_debt');
  const isNet = fact.name.concept === 'net_debt';
  const [value, equity, others] = (['enterprise_value', 'total_equity', 'minority'] as const).map(
    beside,
  );
  const byDebt = (one: Fact): boolean =>
    debt !== undefined &&
    bothWays(beside(isNet ? 'cash' : 'net_debt')).some((other) =>
      isNet ? comesOut(debt, [other], one) : comesOut(debt, [one], other),
    );
  const byValue = (one: Fact): boolean =>
    isNet &&
    value !== undefined &&
    equity !== undefined &&
    comesOut(value, others === undefined ? [one] : [one, others], equity);
  for (const comes of [byDebt, byValue]) {
    const [one, two] = bothWays(fact).filter(comes);
    if (one !== undefined && two === undefined) return one;
  }
  return null;
}

/** An amount in whole units, or as printed where the paper names no scale: enough to hold sums against each other. */
const wholeOf = (fact: Fact): DecimalValue | null =>
  wholeUnits(fact.scale === null ? { ...fact, scale: 'ones' } : fact);

const OTHER_DAY = 'The paper gives it for another day than its own.';

/** The last printed one of some figures of other days than the paper's own. */
function latestOf(facts: readonly Fact[]): Fact | null {
  const dayOf = ({ heading, label }: Fact): string => heading.asOf ?? label.asOf ?? '';
  const others = facts.filter(({ prior, value }) => prior !== null && value !== null);
  return others.toSorted((a, b) => dayOf(b).localeCompare(dayOf(a)))[0] ?? null;
}

const isOf = ({ name, kind }: Fact, concept: Concept, asked: Fact['kind']): boolean =>
  name.concept === concept && kind === asked && !name.bare;

/** What stands at a day is right under any heading of the paper's own time, the day itself before others. */
const standing = (
  now: readonly Fact[],
  concept: Concept,
  kind: Fact['kind'],
  doubts: ReadonlyMap<Fact, string> = new Map(),
): Candidate[] =>
  now
    .filter((fact) => isOf(fact, concept, kind))
    .map((fact) => ({
      fact,
      rank: 0,
      order: (fact.span === null ? 0 : 1) + (fact.ownYear === null ? 0 : 2),
      doubt: doubts.get(fact) ?? null,
    }));

/** "Fair value" is our investment's beside what it cost, or beside our share of the company. */
function valued(now: readonly Fact[]): Candidate[] {
  const ours = new Set(
    now
      .filter(({ name }) => name.concept === 'fund_cost' || name.concept === 'ownership')
      .map(({ table }) => table),
  );
  const alone = now.filter(
    ({ name, kind }) => name.concept === 'fund_fair_value' && kind === 'plain' && name.bare,
  );
  return [
    ...standing(now, 'fund_fair_value', 'plain'),
    ...alone.map((fact): Candidate => {
      const beside = ours.has(fact.table);
      const doubt = beside ? null : `The paper says "${nameOn(fact)}" and not of what.`;
      return { fact, rank: beside ? 0 : 1, order: fact.span === null ? 0 : 1, doubt };
    }),
  ];
}

/**
 * Twelve months by name, by their days, or as a year alone over a column of a paper that ends with
 * one. What names no time is of the paper's own, which may be titled with twelve months itself.
 */
function isTwelve(fact: Fact, { start, end }: Pick<Clock, 'start' | 'end'>): boolean {
  const { span, months, prior, heading } = fact;
  if (span === 'ltm' || months === 12) return true;
  if (span !== null || end === null) return false;
  if (heading.year === null)
    return prior === null && start !== null && addYears(start, 1) === addDays(end, 1);
  return end.endsWith('-12-31') && heading.year === parseIso(end).year - (prior === 'year' ? 1 : 0);
}

interface Flowing extends Pick<Clock, 'start' | 'end'> {
  draft: Draft;
  flows: Map<string, Fact>;
  /** What was planned for the paper's own time. */
  plans: readonly Fact[];
}

function readFlow(
  { key, before, concepts, words }: Flow,
  all: readonly Fact[],
  { draft, flows, plans, start, end }: Flowing,
): void {
  const named = all.filter(({ name, kind }) => concepts.includes(name.concept) && kind === 'plain');
  // "LTM Dec-26" says more than "FY26", which may end on another day.
  const orderOf = ({ span, ownYear }: Fact): number =>
    span === 'ltm' ? 0 : ownYear === null ? 1 : 2;
  const pick = (facts: readonly Fact[]): Answer | null =>
    choose(facts.map((fact) => ({ fact, rank: 0, order: orderOf(fact) })));
  const years = named.filter((fact) => isTwelve(fact, { start, end }));
  const now = years.filter(({ prior }) => prior === null);
  const twelve = pick(now);
  if (twelve !== null) {
    draft.figures[key] = twelve.figure;
    flows.set(key, twelve.fact);
  } else {
    const plan = plans.find(
      (fact) =>
        concepts.includes(fact.name.concept) &&
        fact.kind === 'plain' &&
        fact.value !== null &&
        isTwelve(fact, { start, end }),
    );
    draft.figures[key] =
      plan === undefined ? (otherTimes(named, years, words) ?? gap()) : gap(PLAN_ONLY, plan.found);
  }
  if (before === null) return;
  // With another figure for its last year than for the last twelve months, its years are of other days.
  const apart = now.some(
    (fact) =>
      twelve?.fact.span === 'ltm' && fact.span !== 'ltm' && fact.value !== twelve.fact.value,
  );
  const earlier = pick(
    years.filter(({ prior, span }) => prior === 'year' && (!apart || span === 'ltm')),
  );
  if (earlier !== null) draft.figures[before] = earlier.figure;
}

const TIMES: Readonly<Record<string, string>> = {
  quarter: 'the quarter',
  month: 'the month',
  year: 'the year to date',
  period: 'the period',
  to_date: 'the time since the start',
};

/** What there is when nothing is of the twelve months asked for: a gap that says what the paper has instead. */
function otherTimes(
  named: readonly Fact[],
  years: readonly Fact[],
  words: string,
): Draft['figures'][string] | null {
  const now = named.filter(({ prior }) => prior === null);
  const said = now.find(({ span, value }) => span !== null && value !== null);
  const untimed =
    said === undefined
      ? choose(
          now.map((fact) => ({
            fact,
            rank: 0,
            doubt: 'The paper does not say that it is for twelve months.',
          })),
        )
      : null;
  if (untimed !== null) return untimed.figure;
  const instead = (what: string, { found }: Fact): Draft['figures'][string] =>
    gap(`The paper gives ${words} for ${what}.`, found);
  // What it was a year ago has a field of its own.
  const isOther = ({ prior }: Fact): boolean => prior !== 'year';
  const year = latestOf(years.filter(isOther));
  if (year !== null) return instead('twelve months that end on another day than its own', year);
  if (said !== undefined)
    return instead(`${TIMES[said.span ?? ''] ?? 'another time'} and not for twelve months`, said);
  const other = latestOf(named.filter(isOther));
  return other === null ? null : instead('another time than its own', other);
}

/** The margin the paper prints in the same column has to be what the two figures make. */
function checkMargin(flows: ReadonlyMap<string, Fact>, all: readonly Fact[], draft: Draft): void {
  const [sales, earned] = [flows.get('revenue_ltm'), flows.get('ebitda_ltm')];
  const named = earned?.name.concept === 'ebitda' ? 'ebitda_margin' : 'adjusted_ebitda_margin';
  const margin = all.find(
    ({ name, value, kind, table, column }) =>
      name.concept === named &&
      value !== null &&
      kind === 'percent' &&
      table === earned?.table &&
      column === earned.column,
  );
  if (sales === undefined || earned === undefined || !margin?.value) return;
  const [whole, part] = [wholeOf(sales), wholeOf(earned)];
  if (whole === null || part === null || whole.isZero()) return;
  const made = part.div(whole);
  const half = D('0.5').div(D('10').pow(margin.places + 2));
  const room = half.plus(made.abs().mul(roomIn(earned, part).plus(roomIn(sales, whole))));
  const agrees = made.minus(D(margin.value)).abs().lte(room);
  const { show, unit } = shownFor([sales, earned]);
  const percent = (value: DecimalValue): string => `${value.mul('100').toFixed(margin.places)}%`;
  draft.checks.push({
    name: 'EBITDA margin',
    agrees,
    says: `${show(part)} of EBITDA over ${show(whole)} of revenue${unit} is ${percent(made)}, ${agrees ? 'as the paper says' : `and the paper says ${percent(D(margin.value))}`}.`,
  });
  if (!agrees)
    doubt(
      draft,
      ['revenue_ltm', 'ebitda_ltm'],
      'The margin the paper prints is not what its revenue and EBITDA make.',
    );
}

/** Half of the last printed place of a figure, as a share of it. */
const roomIn = (fact: Fact, whole: DecimalValue): DecimalValue =>
  whole.isZero() ? ZERO : roomFor([fact]).div(whole.abs());

/** Debt less cash is net debt. */
function checkDebt(chosen: ReadonlyMap<string, Fact>, draft: Draft): void {
  const [debt, cash, net] = ['gross_debt', 'cash', 'net_debt'].map((key) => chosen.get(key));
  if (debt === undefined || cash === undefined || net === undefined) return;
  subtract(
    { name: 'Debt less cash', of: 'of debt', off: 'of cash', left: 'net debt' },
    { of: debt, off: [cash], left: net },
    ['gross_debt', 'cash', 'net_debt'],
    draft,
  );
}

/** What the company is worth less what it owes is what its owners have, with any part of others taken off. */
function checkValue(chosen: ReadonlyMap<string, Fact>, all: readonly Fact[], draft: Draft): void {
  const [value, debt, equity] = ['enterprise_value', 'net_debt', 'total_equity'].map((key) =>
    chosen.get(key),
  );
  if (value === undefined || debt === undefined || equity === undefined) return;
  const minority = all.find(
    ({ name, prior, value: digits }) =>
      name.concept === 'minority' && prior === null && digits !== null,
  );
  subtract(
    {
      name: 'Enterprise value less net debt',
      of: 'of enterprise value',
      off: 'of net debt',
      left: 'total equity',
    },
    { of: value, off: minority === undefined ? [debt] : [debt, minority], left: equity },
    ['enterprise_value', 'net_debt', 'total_equity'],
    draft,
  );
}

function subtract(
  words: { name: string; of: string; off: string; left: string },
  facts: { of: Fact; off: readonly Fact[]; left: Fact },
  keys: readonly string[],
  draft: Draft,
): void {
  const used = [facts.of, ...facts.off, facts.left];
  const amounts = used.map(wholeUnits);
  const whole = amounts[0];
  const left = amounts[amounts.length - 1];
  const off = amounts.slice(1, -1);
  if (!whole || !left || off.some((one) => one === null)) return;
  const made = off.reduce<DecimalValue>((sum, one) => sum.minus(one ?? D('0')), whole);
  const agrees = meets(made, left, used);
  const { show, unit } = shownFor(used);
  const taken = off.map((one, index) => {
    const value = one ?? D('0');
    const name = index === 0 ? words.off : `of "${nameOn(facts.off[index] ?? facts.of)}"`;
    return ` ${value.isNegative() ? '+' : '-'} ${show(value.abs())} ${name}`;
  });
  draft.checks.push({
    name: words.name,
    agrees,
    says: `${show(whole)} ${words.of}${taken.join('')} = ${show(made)}, ${agrees ? `as the ${words.left} says` : `and the ${words.left} says ${show(left)}: ${show(made.minus(left).abs())} apart`}${unit}.`,
  });
  if (!agrees) doubt(draft, keys, `${words.name} is another figure than the ${words.left}.`);
}

// A whole fund.

const FUND_LINES = commitmentLines({
  commitment: 'total_commitments',
  contributed: 'called_to_date',
  distributed: 'distributed_to_date',
  unfunded: 'unfunded',
});

const OURS = 'It is our own part, and the paper does not give the whole fund\u2019s.';
const HALVES =
  'The report gives our own figures beside the fund\u2019s. Read it as a capital account statement for those.';

export function readFund(paper: Sheet, fund: string | null, investor: string | null): Draft {
  const sheet = withOwners(paper, investor);
  const strips = ofThisFund(stripsOf(sheet), fund);
  const ours = strips.filter(({ owner }) => owner === 'ours');
  // In its own report the lines that do not say whose they are, are the fund's.
  const own = strips
    .filter(({ owner }) => owner !== 'ours')
    .map((strip) => ({ ...strip, mixed: false }));
  const { draft, silent } = standingOf(own);
  draft.figures.period_end = sheet.period.figures.period_end;
  const proven = holdToAmounts(
    { called: 'called_to_date', distributed: 'distributed_to_date', left: 'net_asset_value' },
    draft,
    silent,
  );
  doubt(
    draft,
    silent.filter((key) => !proven.includes(key)),
    NO_TIME,
  );
  for (const [key, { page, quote }] of Object.entries(standingOf(ours).draft.figures)) {
    if (page === null || quote === null) continue;
    note(draft, HALVES);
    if (isUnread(draft, key)) draft.figures[key] = gap(OURS, { page, quote });
  }
  return draft;
}

/** Its value, its commitments and its returns, and the lines that do not say what time they are of. */
function standingOf(strips: readonly Strip[]): { draft: Draft; silent: string[] } {
  const draft = draftOf('fund_report');
  readNetAssets(strips, draft);
  const silent = readCommitment(strips, FUND_LINES, draft, { ofWhole: true });
  readReturns(strips, draft, true);
  return { draft, silent };
}

/**
 * The strips that can be the fund's own. A table with a row or a column for each of several names
 * lists the fund's companies, or the manager's other funds, and its total is of those: only the
 * strip named after this fund is this fund's.
 */
function ofThisFund(strips: readonly Strip[], fund: string | null): Strip[] {
  const lists = new Set(strips.flatMap(({ table, account }) => (account === null ? [] : [table])));
  const words = fund === null ? [] : plainWords(fund);
  const numbers = words.filter((word) => NUMERAL.test(word));
  const isOwn = ({ account }: Strip): boolean => {
    const own = account === null ? [] : plainWords(account);
    return (
      own.length > 0 &&
      own.every((word) => words.includes(word)) &&
      numbers.every((number) => own.includes(number))
    );
  };
  return strips.flatMap((strip): Strip[] => {
    if (!lists.has(strip.table)) return [strip];
    const list = strips.filter(({ table }) => table === strip.table);
    const own = list.filter(isOwn);
    if (new Set(own.map(placeOf)).size !== 1) return [];
    if (own.includes(strip)) return [{ ...strip, account: null, owner: 'whole' }];
    // Lines under a list of nothing but this fund are this fund's as well.
    const lone = list.every((other) => own.includes(other) || !(other.total || other.account));
    return lone ? [strip] : [];
  });
}
/** The row or the column a strip stands in: "Fund size" and "NAV" of one row may be two strips. */
const placeOf = ({ facts: [first] }: Strip): string =>
  first?.across === true ? `row ${String(first.row)}` : `column ${String(first?.column)}`;
const NUMERAL = /^(?:[ivx]{1,5}|\d{1,3})$/;

/** What the fund is worth at the end of the period: all partners' before the limited partners' alone. */
function readNetAssets(strips: readonly Strip[], draft: Draft): void {
  const candidates = strips.flatMap(({ owner, facts, account, total }): Candidate[] =>
    owner === 'other' || (account !== null && !total)
      ? []
      : facts
          .filter(
            ({ name, kind, moment, label, single }) =>
              name.concept === 'balance' &&
              kind === 'plain' &&
              !single &&
              (moment === 'closing' || (moment === null && !name.bare)) &&
              label.carry !== 'gross',
          )
          .map((fact) => ({
            fact,
            rank: fact.scope === 'partners' ? 1 : 0,
            order: fact.moment === null ? 1 : 0,
          })),
  );
  const answer = choose(candidates);
  if (answer !== null && isUnread(draft, 'net_asset_value'))
    draft.figures.net_asset_value = answer.figure;
}
