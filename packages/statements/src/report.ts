import { D } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { choose } from './answers.js';
import type { Answer, Candidate } from './answers.js';
import { meets, nameOn } from './balances.js';
import { commitmentLines, readCommitment } from './commitment.js';
import { doubt, draftOf, isUnread } from './draft.js';
import type { Draft } from './draft.js';
import { wholeUnits } from './facts.js';
import type { Fact } from './facts.js';
import { gap } from './reading.js';
import { holdToAmounts, readReturns } from './returns.js';
import { shownFor } from './say.js';
import type { Sheet } from './sheet.js';
import { stripsOf } from './strips.js';
import type { Strip } from './strips.js';
import type { Concept } from './vocabulary.js';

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
  for (const flow of FLOWS) readFlow(flow, all, draft);
  const now = all.filter(({ prior, moment }) => prior === null && moment !== 'opening');
  const chosen = new Map<string, Fact>();
  for (const [key, concept] of STANDING) {
    const answer = choose(standing(now, concept, 'plain'));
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
  checkValue(chosen, all, draft);
  return draft;
}

/** What stands at a day is right under any heading of the paper's own time, the day itself before others. */
const standing = (now: readonly Fact[], concept: Concept, kind: Fact['kind']): Candidate[] =>
  now
    .filter((fact) => fact.name.concept === concept && fact.kind === kind && !fact.name.bare)
    .map((fact) => ({ fact, rank: 0, order: fact.span === null ? 0 : 1 }));

const isTwelve = ({ span, months }: Fact): boolean => span === 'ltm' || months === 12;

function readFlow(
  { key, before, concepts, words }: Flow,
  all: readonly Fact[],
  draft: Draft,
): void {
  const named = all.filter(({ name, kind }) => concepts.includes(name.concept) && kind === 'plain');
  const pick = (facts: readonly Fact[]): Answer | null =>
    choose(facts.map((fact) => ({ fact, rank: 0 })));
  const now = named.filter(({ prior }) => prior === null);
  const twelve = pick(now.filter(isTwelve));
  if (twelve !== null) draft.figures[key] = twelve.figure;
  else draft.figures[key] = shorter(now, words) ?? gap();
  if (before === null) return;
  const earlier = pick(named.filter((fact) => fact.prior === 'year' && isTwelve(fact)));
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

export function readFund(sheet: Sheet): Draft {
  const draft = draftOf('fund_report');
  draft.figures.period_end = sheet.period.figures.period_end;
  const strips = stripsOf(sheet);
  readNetAssets(strips, draft);
  readCommitment(strips, FUND_LINES, draft, true);
  readReturns(strips, draft, true);
  holdToAmounts(
    { called: 'called_to_date', distributed: 'distributed_to_date', left: 'net_asset_value' },
    draft,
  );
  return draft;
}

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
            rank: owner === 'ours' ? 4 : fact.scope === 'partners' ? 1 : 0,
            order: fact.moment === null ? 1 : 0,
          })),
  );
  const answer = choose(candidates);
  if (answer !== null && isUnread(draft, 'net_asset_value'))
    draft.figures.net_asset_value = answer.figure;
}
