import { D } from '@pb/calc';
import { readAccount } from './account.js';
import { doubted } from './answers.js';
import { bankLines } from './bank.js';
import { BALANCE_KEYS } from './balances.js';
import { doubt } from './draft.js';
import type { Draft } from './draft.js';
import type { Fact } from './facts.js';
import type { PaperKind } from './figures.js';
import { readHoldings } from './holdings.js';
import { partsOf, titlesOf } from './kind.js';
import type { PaperPart, Title, TitleKind } from './kind.js';
import { namesOf } from './names.js';
import type { PaperNames } from './names.js';
import { mainHalf, readNotice } from './notice.js';
import type { Paper } from './paper.js';
import { NOT_STATED, gap } from './reading.js';
import type { PaperReading, ReadFigure } from './reading.js';
import { readCompany, readFund } from './report.js';
import { grouped, listed } from './say.js';
import { sheetOf } from './sheet.js';
import type { Sheet } from './sheet.js';
import { noticeSheet } from './stated.js';
import { stripsOf, timedStripsOf } from './strips.js';
import { COMPANY_WORDS, isMoney } from './vocabulary.js';
import type { Concept } from './vocabulary.js';
import { accountSheet, withOwners } from './whose.js';

export interface ReadOptions {
  /** The kind a person says it is, when they know better than its title. */
  as?: PaperKind;
}

/** Reads a paper: what it is, whose, and every figure its kind is read for, each with its page and its words. */
export function readPaper(paper: Paper, options: ReadOptions = {}): PaperReading {
  if (paper.lines.length === 0) return unread(paper, null, [NOTHING_TO_READ]);
  const parts = partsOf(paper, titlesOf(paper));
  const part = partFor(parts, options.as);
  const own = part === undefined ? paper : pagesOf(paper, parts, part);
  const sheets = sheetsOf(own);
  const settled = settle(options.as ?? null, part?.title ?? null, sheets);
  const { kind, evidence } = settled;
  if (kind === null) return unread(paper, settled.why, blankNotes(paper));
  const sheet = sheets[kind];
  const title = part?.title ?? null;
  const bank = bankLines(sheet().lines);
  const names = namesOf({
    sheet: sheet(),
    strips: stripsOf(sheet()),
    title,
    kind,
    bank,
  });
  const draft = draftFor(kind, sheets, names);
  if (
    kind === 'capital_account' &&
    names.investor.why === NOT_STATED &&
    OF_ALL.test(title?.text ?? '')
  )
    doubt(draft, BALANCE_KEYS, NOBODY_NAMED);
  doubtScale(draft, kind);
  doubtFullAmounts(draft, kind, sheet().facts);
  const { currency, notes } = currencyOf(draft, sheet().facts);
  return withScans(paper, {
    kind,
    evidence,
    ...names,
    currency,
    figures: draft.figures,
    checks: draft.checks,
    notes: [
      ...blankNotes(paper),
      ...scanNotes(paper),
      ...otherParts(parts, part),
      ...totalsOf(sheet().parts),
      ...notes,
      ...draft.notes,
      ...(bank.size > 0 ? [PAYMENT_DETAILS] : []),
    ],
    holdings: draft.holdings,
  });
}

/** "Statement of Changes in Partners' Capital": the account of all of them together. */
const OF_ALL =
  /\b(?:partners|members|shareholders|investors)['\u2019] (?:capital|equity)\b|\bnet assets\b/i;
const NOBODY_NAMED =
  'The title is the one of a whole vehicle\u2019s account, and the paper names no investor.';

const NOTHING_TO_READ =
  'No page of this paper has text on it that can be read: it is a scan or a picture, or its letters are stored in a way that cannot be told. Ask the sender for the original file, or enter the figures by hand.';
const PAYMENT_DETAILS =
  'The paper says where to pay. Those lines are left out here: check them with the manager by phone before any money moves.';

function unread(paper: Paper, why: string | null, notes: readonly string[]): PaperReading {
  const none = gap();
  return {
    kind: null,
    evidence: [],
    fund: none,
    investor: none,
    manager: none,
    company: none,
    currency: null,
    figures: {},
    checks: [],
    notes: [...notes, ...(why === null ? [] : [why])],
    holdings: [],
  };
}

/** What a page has that was not read: a picture, or amounts turned another way than the rest. */
function blankNotes({ blankPages, sideways = [], lines }: Paper): string[] {
  if (lines.length === 0) return [];
  return [
    ...ofPages(
      blankPages,
      'has no text that can be read: it is a scan or a picture. Look at it yourself.',
      'have no text that can be read: they are scans or pictures. Look at them yourself.',
    ),
    ...ofPages(
      sideways,
      'has amounts printed another way round than the rest of it, and they were not read. Look at them yourself.',
      'have amounts printed another way round than the rest of them, and they were not read. Look at them yourself.',
    ),
  ];
}
const ofPages = (pages: readonly number[], one: string, several: string): string[] => {
  const named = listed(pages.map(String));
  if (pages.length === 0) return [];
  return [pages.length === 1 ? `Page ${named} ${one}` : `Pages ${named} ${several}`];
};

const scanNotes = ({ recognized = [] }: Paper): string[] =>
  ofPages(
    recognized,
    'is a picture, and a machine recognized its words. Compare every figure with the page before you accept it.',
    'are pictures, and a machine recognized their words. Compare every figure with the page before you accept it.',
  );
const RECOGNIZED =
  'The page is a picture, and a machine recognized its words: a digit may be wrong. Compare it with the page.';

/** Nothing on a scan is sure, whatever its label: the digits themselves are a machine's reading. */
function withScans({ recognized = [] }: Paper, reading: PaperReading): PaperReading {
  if (recognized.length === 0) return reading;
  const look = (figure: ReadFigure): ReadFigure =>
    figure.page !== null && recognized.includes(figure.page) ? doubted(figure, RECOGNIZED) : figure;
  const { fund, investor, manager, company, figures, holdings } = reading;
  return {
    ...reading,
    fund: look(fund),
    investor: look(investor),
    manager: look(manager),
    company: look(company),
    figures: Object.fromEntries(Object.entries(figures).map(([key, one]) => [key, look(one)])),
    holdings: holdings.map((one) => ({ ...one, cost: look(one.cost), value: look(one.value) })),
  };
}

/** Above this a figure is not an investor's account, a notice, a company or a fund, in whole units. */
const MOST: Readonly<Record<PaperKind, string>> = {
  capital_account: '10000000000',
  capital_call: '10000000000',
  distribution: '10000000000',
  company_report: '1000000000000',
  fund_report: '1000000000000',
};

/** "(In thousands)" left standing over amounts that are printed in full. */
function doubtScale(draft: Draft, kind: PaperKind): void {
  const scaled = Object.entries(draft.figures).flatMap(([key, { value, amount }]) =>
    value === null || amount === null || D(value).eq(D(amount)) ? [] : [{ key, amount: D(amount) }],
  );
  const beyond = scaled.find(({ amount }) => amount.abs().gt(MOST[kind]));
  if (beyond === undefined) return;
  doubt(
    draft,
    scaled.map(({ key }) => key),
    `The unit the paper names would make one of its amounts ${grouped(beyond.amount.toFixed())}: they may be printed in full.`,
  );
}

/** Below this the largest amount of a paper is more likely printed in thousands than in full. */
const LEAST: Readonly<Partial<Record<PaperKind, string>>> = {
  capital_account: '1000000',
  company_report: '10000000',
  fund_report: '10000000',
};

/** "Total commitments $1,250,000" of a whole fund, on a paper that never says what unit it prints. */
function doubtFullAmounts(draft: Draft, kind: PaperKind, facts: readonly Fact[]): void {
  const least = LEAST[kind];
  const plain = facts.filter(
    ({ kind: one, value, name }) => one === 'plain' && value !== null && isMoney(name.concept),
  );
  if (least === undefined || plain.length === 0 || !plain.every(({ sized }) => sized)) return;
  const money = Object.entries(draft.figures).flatMap(([key, { amount }]) =>
    amount === null ? [] : [{ key, amount: D(amount).abs() }],
  );
  const [largest] = money.toSorted((a, b) => b.amount.cmp(a.amount));
  if (largest === undefined || largest.amount.gte(least)) return;
  doubt(
    draft,
    money.map(({ key }) => key),
    `The paper does not name the unit of its amounts, and in whole units the largest would be only ${grouped(largest.amount.toFixed())}: they may be in thousands.`,
  );
}

// What it is.

const TITLED: Readonly<Record<PaperKind, TitleKind>> = {
  capital_account: 'capital_account',
  capital_call: 'capital_call',
  distribution: 'distribution',
  company_report: 'report',
  fund_report: 'report',
};

/** The part of the file that is of the kind asked for, or its first. */
const partFor = (parts: readonly PaperPart[], as: PaperKind | undefined): PaperPart | undefined =>
  (as === undefined ? undefined : parts.find(({ title }) => title.kind === TITLED[as])) ?? parts[0];

/** The pages of one paper of a file, without those of the others. */
function pagesOf(paper: Paper, parts: readonly PaperPart[], part: PaperPart): Paper {
  if (parts.length < 2) return paper;
  const own = parts.filter(({ title }) => title.kind === part.title.kind);
  return {
    ...paper,
    lines: paper.lines.filter(({ page }) => own.some(({ from, to }) => page >= from && page <= to)),
  };
}

const KIND_WORDS: Readonly<Record<TitleKind, string>> = {
  capital_account: 'a capital account statement',
  capital_call: 'a capital call notice',
  distribution: 'a distribution notice',
  report: 'a report',
};

function otherParts(parts: readonly PaperPart[], part: PaperPart | undefined): string[] {
  const others = parts.filter(({ title }) => title.kind !== part?.title.kind);
  return others.map(
    ({ title, from }) =>
      `The file also holds ${KIND_WORDS[title.kind]}, from page ${String(from)}, that is not read here.`,
  );
}

/** The paper read against the names of each kind, each once and only when it is asked for. */
type Sheets = Readonly<Record<PaperKind, () => Sheet>>;

function sheetsOf(paper: Paper): Sheets {
  const once = (make: () => Sheet): (() => Sheet) => {
    let made: Sheet | null = null;
    return () => (made ??= make());
  };
  const account = once(() => accountSheet(paper));
  return {
    capital_account: account,
    fund_report: account,
    company_report: once(() => sheetOf(paper, COMPANY_WORDS)),
    capital_call: once(() => noticeSheet(paper, false)),
    distribution: once(() => noticeSheet(paper, true)),
  };
}

/** "Class A | Class B | Total": which of them is answered. */
const totalsOf = (parts: readonly string[]): string[] =>
  parts.length === 0
    ? []
    : [`The paper gives ${listed(parts)} apart. The figures here are their totals.`];

interface Settled {
  kind: PaperKind | null;
  evidence: string[];
  why: string | null;
}

/** By the word of a person, by the title, or by what the figures are. */
function settle(as: PaperKind | null, title: Title | null, sheets: Sheets): Settled {
  const titled = title === null ? [] : [title.text];
  if (as !== null) return { kind: as, evidence: titled, why: null };
  if (title !== null && title.kind !== 'report') {
    const kind = title.netted ? mainHalf(sheets.capital_call()) : title.kind;
    return { kind, evidence: titled, why: null };
  }
  const report = reportKind(sheets, title);
  if (title !== null)
    return {
      kind: report.kind,
      evidence: report.kind === null ? titled : [...titled, ...report.evidence],
      why:
        report.kind === null
          ? `The paper is titled "${title.text}" and has neither a company\u2019s figures nor a fund\u2019s in a form that can be read. Choose what it is, or enter its figures by hand.`
          : null,
    };
  return byFigures(sheets, report);
}

const FUND_FIGURES: ReadonlySet<Concept> = new Set<Concept>([
  'tvpi',
  'dpi',
  'rvpi',
  'net_irr',
  'commitment',
  'unfunded',
  'contributions',
  'distributions',
]);
const COMPANY_FIGURES: ReadonlySet<Concept> = new Set<Concept>([
  'revenue',
  'ebitda',
  'adjusted_ebitda',
  'enterprise_value',
  'net_debt',
  'capex',
  'headcount',
  'gross_debt',
]);

/** The different things of a list that a paper has figures for, each by its own words. */
function namedIn(facts: readonly Fact[], concepts: ReadonlySet<Concept>): string[] {
  const seen = new Map<Concept, string>();
  for (const { name, value, label, heading, across } of facts)
    if (value !== null && concepts.has(name.concept) && !seen.has(name.concept))
      seen.set(name.concept, across ? heading.named : label.text);
  return [...seen.values()];
}

/** A report with a fund's own figures is a fund's, whatever it says of its companies. */
function reportKind(sheets: Sheets, title: Title | null): Settled {
  const { facts } = sheets.fund_report();
  const fund = namedIn(facts, FUND_FIGURES);
  // A report that has all of them for us alone is the statement of our account by another name.
  const ofFund = stripsOf(withOwners(sheets.fund_report()))
    .filter(({ owner }) => owner !== 'ours')
    .flatMap((strip) => strip.facts);
  const kind = namedIn(ofFund, FUND_FIGURES).length === 0 ? 'capital_account' : 'fund_report';
  if (fund.length >= 3) return { kind, evidence: fund.slice(0, 3), why: null };
  const company = namedIn(sheets.company_report().facts, COMPANY_FIGURES);
  if (company.length >= 2)
    return { kind: 'company_report', evidence: company.slice(0, 3), why: null };
  const worth = facts.find(({ name }) => name.concept === 'balance' && !name.bare);
  if (fund.length === 2 && worth !== undefined)
    return { kind, evidence: [...fund, worth.label.text], why: null };
  const words = title?.text ?? '';
  if (fund.length > 0 && /\b(?:fund|partners|investor|lp)\b/i.test(words))
    return { kind: 'fund_report', evidence: fund, why: null };
  if (company.length > 0 && /\bcompany\b/i.test(words))
    return { kind: 'company_report', evidence: company, why: null };
  return { kind: null, evidence: [], why: null };
}

const NO_KIND =
  'Nothing on this paper says that it is a capital account statement, a capital call, a distribution or a quarterly report, so no figure was read. Choose what it is, or enter its figures by hand.';

/** Without a title: an account with both its balances, an amount with the day it is due, or a report's figures. */
function byFigures(sheets: Sheets, report: Settled): Settled {
  const account = sheets.capital_account();
  const roll = timedStripsOf(stripsOf(account), account.period).find(
    ({ roll: { opening, closing, check } }) =>
      opening !== null && closing !== null && check !== null,
  )?.roll;
  if (roll?.opening && roll.closing)
    return {
      kind: 'capital_account',
      evidence: [roll.opening.found.quote, roll.closing.found.quote],
      why: null,
    };
  for (const kind of ['capital_call', 'distribution'] as const) {
    const sheet = sheets[kind]();
    const { amount, due_date: due } = readNotice(sheet, kind === 'distribution').figures;
    const said = sheet.lines.some(({ line }) => NOTICE_WORDS[kind].test(line.text));
    if (said && amount?.value && due?.value)
      return { kind, evidence: [amount.quote ?? '', due.quote ?? ''], why: null };
  }
  return report.kind === null ? { ...report, why: NO_KIND } : report;
}
const NOTICE_WORDS = {
  capital_call: /\bcapital call\b|\bdraw ?down\b|\bcalling capital\b/i,
  distribution: /\bdistribution\b/i,
} as const;

// Its figures.

function draftFor(kind: PaperKind, sheets: Sheets, { fund, investor }: PaperNames): Draft {
  const sheet = sheets[kind]();
  switch (kind) {
    case 'capital_account':
      return readAccount(sheet, investor.value);
    case 'capital_call':
      return readNotice(sheet, false, investor.value);
    case 'distribution':
      return readNotice(sheet, true, investor.value);
    case 'company_report':
      return readCompany(sheet);
    case 'fund_report': {
      const draft = readFund(sheet, fund.value, investor.value);
      readHoldings(sheets.company_report(), draft);
      return draft;
    }
  }
}

/** The one currency of the money that was answered, and what a person should know of it. */
function currencyOf(
  { figures }: Draft,
  facts: readonly Fact[],
): { currency: string | null; notes: string[] } {
  const answered = Object.values(figures).filter(({ amount }) => amount !== null);
  const dollars = answered.some(({ unit }) => unit !== null);
  const others = new Set(
    facts.flatMap(({ currency, found }) =>
      currency !== null &&
      currency !== 'USD' &&
      answered.some(
        ({ unit, page, quote }) => unit === null && page === found.page && quote === found.quote,
      )
        ? [currency]
        : [],
    ),
  );
  const codes = [...(dollars ? ['USD'] : []), ...others];
  // With no money answered, the one currency the paper has is still the paper's.
  if (answered.length === 0)
    codes.push(...new Set(facts.flatMap(({ currency }) => currency ?? [])));
  const [only] = codes;
  if (codes.length > 1)
    return { currency: null, notes: [`The paper\u2019s figures are in ${listed(codes)}.`] };
  if (only !== undefined && only !== 'USD')
    return {
      currency: only,
      notes: [`The paper is in ${only}: its amounts are in that currency and not converted.`],
    };
  return { currency: only ?? null, notes: [] };
}
