import { D, ZERO, parseIso } from '@pb/calc';
import type { DecimalValue, IsoDate } from '@pb/calc';
import { choose } from './answers.js';
import type { Answer, Candidate } from './answers.js';
import { NO_TIME, meets, nameOn } from './balances.js';
import { commitmentLines, readCommitment } from './commitment.js';
import { doubt, draftOf, isUnread, note } from './draft.js';
import type { Draft } from './draft.js';
import { roomFor, wholeUnits } from './facts.js';
import type { Fact } from './facts.js';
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

export function readCompany(sheet: Sheet): Draft {
  const draft = draftOf('company_report');
  draft.figures.period_end = sheet.period.figures.period_end;
  const all = sheet.facts.filter(
    ({ basis, account, single }) => basis === null && account === null && !single,
  );
  const flows = new Map<string, Fact>();
  for (const flow of FLOWS) readFlow(flow, all, { draft, flows, end: sheet.period.end });
  checkMargin(flows, all, draft);
  const now = bridged(
    all.filter(({ prior, moment }) => prior === null && moment !== 'opening').map(withoutLess),
  );
  const chosen = new Map<string, Fact>();
  for (const [key, concept] of STANDING) {
    const answer = choose(
      concept === 'fund_fair_value' ? valued(now) : standing(now, concept, 'plain'),
    );
    if (answer === null) continue;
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

const TAKEN_OFF: ReadonlySet<Concept> = new Set<Concept>([
  'net_debt',
  'gross_debt',
  'cash',
  'minority',
  'fund_cost',
]);
const turned = (fact: Fact): Fact =>
  fact.value === null
    ? fact
    : { ...fact, value: fact.value.startsWith('-') ? fact.value.slice(1) : `-${fact.value}` };

/** "Less: net debt (91.5)" is a net debt of 91.5: the brackets say again that it is taken off. */
const withoutLess = (fact: Fact): Fact =>
  fact.label.sign === '-' &&
  TAKEN_OFF.has(fact.name.concept) &&
  fact.value?.startsWith('-') === true
    ? turned(fact)
    : fact;

/**
 * A bridge from the value of a company to its equity may print its net debt in brackets and leave
 * out the word. The figure is a debt when only that makes the sum, and cash in hand when only that does.
 */
function bridged(now: readonly Fact[]): Fact[] {
  const of = (concept: Concept, table: number): Fact | undefined =>
    now.find((fact) => fact.name.concept === concept && fact.table === table);
  return now.map((fact) => {
    if (fact.name.concept !== 'net_debt') return fact;
    const [value, equity] = [of('enterprise_value', fact.table), of('total_equity', fact.table)];
    const others = of('minority', fact.table);
    if (value === undefined || equity === undefined) return fact;
    const makes = (debt: Fact): boolean => {
      const [whole, owed, left] = [value, debt, equity].map(wholeOf);
      if (!whole || !owed || !left) return false;
      const rest = others === undefined ? null : wholeOf(others);
      return meets(whole.minus(owed).minus(rest ?? '0'), left, [value, debt, equity]);
    };
    return !makes(fact) && makes(turned(fact)) ? turned(fact) : fact;
  });
}

/** An amount in whole units, or as printed where the paper names no scale: enough to hold sums against each other. */
const wholeOf = (fact: Fact): DecimalValue | null =>
  wholeUnits(fact.scale === null ? { ...fact, scale: 'ones' } : fact);

/** What stands at a day is right under any heading of the paper's own time, the day itself before others. */
const standing = (now: readonly Fact[], concept: Concept, kind: Fact['kind']): Candidate[] =>
  now
    .filter((fact) => fact.name.concept === concept && fact.kind === kind && !fact.name.bare)
    .map((fact) => ({ fact, rank: 0, order: fact.span === null ? 0 : 1 }));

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

/** Twelve months by name, by their days, or as a year alone over a column of a paper that ends with one. */
function isTwelve({ span, months, prior, heading }: Fact, end: IsoDate | null): boolean {
  if (span === 'ltm' || months === 12) return true;
  if (span !== null || heading.year === null || end?.endsWith('-12-31') !== true) return false;
  return heading.year === parseIso(end).year - (prior === 'year' ? 1 : 0);
}

function readFlow(
  { key, before, concepts, words }: Flow,
  all: readonly Fact[],
  { draft, flows, end }: { draft: Draft; flows: Map<string, Fact>; end: IsoDate | null },
): void {
  const named = all.filter(({ name, kind }) => concepts.includes(name.concept) && kind === 'plain');
  const pick = (facts: readonly Fact[]): Answer | null =>
    choose(facts.map((fact) => ({ fact, rank: 0 })));
  const now = named.filter(({ prior }) => prior === null);
  const twelve = pick(now.filter((fact) => isTwelve(fact, end)));
  if (twelve !== null) {
    draft.figures[key] = twelve.figure;
    flows.set(key, twelve.fact);
  } else draft.figures[key] = shorter(now, words) ?? gap();
  if (before === null) return;
  const earlier = pick(named.filter((fact) => fact.prior === 'year' && isTwelve(fact, end)));
  if (earlier !== null) draft.figures[before] = earlier.figure;
}

const TIMES: Readonly<Record<string, string>> = {
  quarter: 'the quarter',
  month: 'the month',
  year: 'the year to date',
  period: 'the period',
  to_date: 'the time since the start',
};

/** What there is when nothing is of twelve months: a gap that says what the paper has instead. */
function shorter(now: readonly Fact[], words: string): Draft['figures'][string] | null {
  const said = now.find(({ span, value }) => span !== null && value !== null);
  if (said !== undefined) {
    const time = TIMES[said.span ?? ''] ?? 'another time';
    return gap(`The paper gives ${words} for ${time} and not for twelve months.`, said.found);
  }
  const answer = choose(
    now.map((fact) => ({
      fact,
      rank: 0,
      doubt: 'The paper does not say that it is for twelve months.',
    })),
  );
  return answer?.figure ?? null;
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
  const silent = readCommitment(strips, FUND_LINES, draft, true);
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
