import { D } from '@pb/calc';
import { readAccount } from './account.js';
import { doubted, mayBeInFull, mayBeInThousands } from './answers.js';
import { bankLines } from './bank.js';
import { sameName } from './companies.js';
import { doubt } from './draft.js';
import type { Draft } from './draft.js';
import type { Assumed, Fact } from './facts.js';
import type { PaperKind } from './figures.js';
import { accountsIn, ofKind, otherAccounts, otherKinds, titleOn } from './file.js';
import type { Account } from './file.js';
import { readHoldings } from './holdings.js';
import { partsOf, titlesOf } from './kind.js';
import type { PaperPart, Title, TitleKind } from './kind.js';
import type { Called } from './labels.js';
import { accountKey, accountsListed } from './listed.js';
import type { Listed } from './listed.js';
import { nameFigure, namesOf, severalNames } from './names.js';
import type { NamesInput, PaperNames } from './names.js';
import { mainHalf, readNotice } from './notice.js';
import type { Paper } from './paper.js';
import { asPrinted, pageOf } from './quotes.js';
import { gap } from './reading.js';
import type { PaperAccount, PaperReading, ReadFigure } from './reading.js';
import { calledIn } from './remembered.js';
import type { RememberedLabel } from './remembered.js';
import { readCompany, readFund } from './report.js';
import { grouped, listed, pagesSaid } from './say.js';
import { listsOf } from './schedules.js';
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
  /** What its manager calls lines the lists have under other names (D41). */
  remembered?: readonly RememberedLabel[];
}

/** A paper that was read, and what it gives for each account it lists by name. */
export interface OpenPaper {
  reading: PaperReading;
  /** The paper read for one of `reading.accounts` alone; null for a name that is none of them. */
  readFor: (account: string) => PaperReading | null;
}

/**
 * Reads a paper: what it is, whose, and every figure its kind is read for, each with its page and
 * its words. A file with several papers in it is read as the first, or as the first of the kind
 * asked for, and a note says what else it holds: `papersIn` gives each to be read by itself.
 */
export const readPaper = (paper: Paper, options: ReadOptions = {}): PaperReading =>
  openPaper(paper, options).reading;

export function openPaper(given: Paper, options: ReadOptions = {}): OpenPaper {
  const { remembered = [] } = options;
  const paper = remembered.length === 0 ? given : { ...given, remembered };
  // What a person says it is stands, and every figure of it is theirs to give from its page.
  if (paper.lines.length === 0)
    return {
      reading: { ...unread([NOTHING_TO_READ]), kind: options.as ?? null },
      readFor: () => null,
    };
  const parts = partsOf(paper, titlesOf(paper));
  const part = partFor(parts, options.as);
  const as = options.as ?? null;
  if (part === undefined) return withAccounts(paper, openOne(paper, null, as), []);
  const accounts = accountsOf(paper, parts, part.title, as);
  const own = accounts[0]?.paper ?? paper;
  return withAccounts(paper, openOne(own, titleOn(own, paper, part.title), as), [
    ...otherKinds(parts, part.title.kind),
    ...otherAccounts(accounts, part.title.kind),
  ]);
}

/** One paper with the accounts it lists, each to be read when it is asked for. */
function withAccounts(paper: Paper, one: OpenOne, others: readonly string[]): OpenPaper {
  const listed = one.accounts();
  const accounts = listed.map(({ name, page, quote, amount }) => ({ name, page, quote, amount }));
  const finish = (reading: PaperReading): PaperReading =>
    withPages(paper, { ...reading, accounts }, others);
  const isSaid = listed.some(({ given }) => given !== undefined);
  const own = isSaid ? withoutMoney(one.reading) : one.reading;
  return {
    reading: finish(accounts.length === 0 ? own : { ...own, investor: investorOf(own, accounts) }),
    readFor: (name) => {
      const account = listed.find((other) => accountKey(other.name) === accountKey(name));
      return account === undefined ? null : finish(one.readFor(account));
    },
  };
}

/** The papers a file holds, in its order, each with its own pages: a statement for each of our vehicles, say. */
export function papersIn(paper: Paper): Paper[] {
  const parts = partsOf(paper, titlesOf(paper));
  const firsts = parts.filter(
    ({ title }, index) => parts.findIndex((one) => one.title.kind === title.kind) === index,
  );
  if (firsts.length === 0) return [paper];
  return firsts
    .flatMap(({ title }) => accountsOf(paper, parts, title, null))
    .toSorted((a, b) => a.from - b.from)
    .map((account) => account.paper);
}

/** The papers of the kind of one title, parted where the investor, the fund or the day is another. */
function accountsOf(
  paper: Paper,
  parts: readonly PaperPart[],
  title: Title,
  as: PaperKind | null,
): Account[] {
  const own = ofKind(paper, parts, title.kind);
  return accountsIn(own, title.kind, (piece) =>
    readOne(piece, titlesOf(piece).find(({ kind }) => kind === title.kind) ?? null, as),
  );
}

/** A reading with what a person should know of the pages it came from, before what it says itself. */
function withPages(paper: Paper, reading: PaperReading, others: readonly string[]): PaperReading {
  const { kind, notes } = reading;
  if (kind === null) return { ...reading, notes: [...blankNotes(paper), ...notes] };
  return besideItsPage(paper, {
    ...reading,
    notes: [
      ...blankNotes(paper),
      ...scanNotes(paper),
      ...others,
      ...notes,
      ...rememberedNotes(paper),
    ],
  });
}

/** Whom a paper with several accounts is for: a name that only begins like them is no more than their first line. */
function investorOf({ investor }: PaperReading, accounts: readonly PaperAccount[]): ReadFigure {
  const own = accountKey(investor.value ?? '');
  const keys = accounts.map(({ name }) => accountKey(name));
  const isPart = !keys.includes(own) && keys.some((key) => key.startsWith(own));
  return isPart ? severalNames(accounts.map(({ name }) => name)) : investor;
}

/** A letter that gives several accounts an amount each: no figure of money in it is of all of them. */
function withoutMoney(
  reading: PaperReading,
  amount: ReadFigure = gap(OF_ONE_OF_THEM),
): PaperReading {
  const figures = Object.entries(reading.figures).map(([key, figure]): [string, ReadFigure] => [
    key,
    figure.amount === null ? figure : gap(OF_ONE_OF_THEM),
  ]);
  return { ...reading, figures: { ...Object.fromEntries(figures), amount }, checks: [] };
}
const OF_ONE_OF_THEM =
  'The paper gives several accounts an amount each in its sentences, and does not say whose this is.';

/** One paper under one title, with the accounts it lists. */
interface OpenOne {
  reading: PaperReading;
  accounts: () => Listed[];
  readFor: (account: Listed) => PaperReading;
}

const readOne = (paper: Paper, title: Title | null, as: PaperKind | null): PaperReading =>
  openOne(paper, title, as).reading;

function openOne(paper: Paper, title: Title | null, as: PaperKind | null): OpenOne {
  const sheets = sheetsOf(paper);
  const { kind, evidence, why } = settle(as, title, sheets);
  if (kind === null) {
    const reading = unread(why === null ? [] : [why]);
    return { reading, accounts: () => [], readFor: () => reading };
  }
  const sheet = sheets[kind]();
  const input: NamesInput = {
    ...{ sheet, strips: stripsOf(sheet), title, kind },
    bank: bankLines(sheet.lines),
  };
  const names = namesOf(input);
  const read = (whose: PaperNames): PaperReading =>
    readNamed({ kind, evidence, sheets, input }, whose);
  const readPart = (part: Paper): PaperReading =>
    readOne(part, titlesOf(part).find((one) => one.kind === title?.kind) ?? null, kind);
  return {
    reading: read(names),
    accounts: () => accountsListed(input, names, readPart),
    readFor: ({ name, page, quote, part, given }) => {
      const investor = nameFigure(name, { page, quote });
      if (given !== undefined) return withoutMoney(read({ ...names, investor }), given);
      if (part === null) return read({ ...names, investor });
      const own = openOne(
        part,
        titlesOf(part).find((one) => one.kind === title?.kind) ?? null,
        kind,
      );
      return { ...own.readFor({ name, page, quote, amount: null, part: null }), evidence };
    },
  };
}

/** What a paper says of the investor its names give. */
function readNamed(
  {
    kind,
    evidence,
    sheets,
    input: { title, bank },
  }: { kind: PaperKind; evidence: string[]; sheets: Sheets; input: NamesInput },
  names: PaperNames,
): PaperReading {
  const sheet = sheets[kind];
  const ofAll = OF_ALL.test(title?.text ?? '');
  const draft = draftFor(kind, sheets, names);
  if (TAKEN_BACK.test(title?.text ?? '')) doubt(draft, Object.keys(draft.figures), IS_TAKEN_BACK);
  if (kind === 'capital_account' && !names.investor.sure && (ofAll || title === null))
    doubt(draft, amountsIn(draft), ofAll ? OF_ALL_PARTNERS : UNTITLED);
  doubtScale(draft, kind);
  doubtFullAmounts(draft, kind, sheet().facts);
  const { currency, notes } = currencyOf(draft, [...sheet().facts, ...draft.said]);
  return {
    kind,
    evidence,
    ...names,
    currency,
    figures: draft.figures,
    checks: draft.checks,
    notes: [
      ...totalsOf(sheet().parts),
      ...notes,
      ...draft.notes,
      ...(bank.size > 0 ? [PAYMENT_DETAILS] : []),
    ],
    holdings: draft.holdings,
    totals: draft.totals,
    accounts: [],
  };
}

/** "Cancellation of Capital Call Notice No. 7". */
const TAKEN_BACK =
  /\b(?:cancel(?:s|l?ed|l?ing|lation)?|void(?:ed)?|withdraw(?:n|al)|resci(?:nded|ssion)|revoked|superseded)\b/i;
const IS_TAKEN_BACK = 'The title says that the paper is taken back.';
/** "Statement of Changes in Partners' Capital": the account of all of them together. */
const OF_ALL =
  /\b(?:partners|members|shareholders|investors)['\u2019] (?:capital|equity)\b|\bnet assets\b/i;
const OF_ALL_PARTNERS =
  'The title is the one of a whole vehicle\u2019s account, and nothing on the paper says which investor it is for.';
const UNTITLED =
  'No title says that this is the account of one investor, and the paper names none.';
const amountsIn = ({ figures }: Draft): string[] =>
  Object.entries(figures).flatMap(([key, { amount }]) => (amount === null ? [] : [key]));

export const NOTHING_TO_READ =
  'No page of this paper has text on it that can be read: it is a scan or a picture, or its letters are stored in a way that cannot be told. Ask the sender for the original file, or say what the paper is and type its figures with the page beside them.';
const PAYMENT_DETAILS =
  'The paper says where to pay. Those lines are left out here: check them with the manager by phone before any money moves.';

function unread(notes: readonly string[]): PaperReading {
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
    notes: [...notes],
    holdings: [],
    totals: [],
    accounts: [],
  };
}

/** What a page has that was not read: a picture, amounts turned another way than the rest, or signs nobody can tell. */
export function blankNotes({ blankPages, sideways = [], lost = [], lines }: Paper): string[] {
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
    ...ofPages(
      lost,
      'has letters or digits that the file does not name, and the words and figures they stand in were left out. Look at them yourself.',
      'have letters or digits that the file does not name, and the words and figures they stand in were left out. Look at them yourself.',
    ),
  ];
}
const ofPages = (pages: readonly number[], one: string, several: string): string[] => {
  const named = pagesSaid(pages);
  if (pages.length === 0) return [];
  return [pages.length === 1 ? `Page ${named} ${one}` : `Pages ${named} ${several}`];
};

const scanNotes = ({ recognized = [] }: Paper): string[] =>
  ofPages(
    recognized,
    'is a picture, and a machine recognized its words. Compare every figure with the page before you accept it.',
    'are pictures, and a machine recognized their words. Compare every figure with the page before you accept it.',
  );
/** What of a paper is read by words that are its manager's own. */
const rememberedNotes = ({ remembered = [] }: Paper): string[] =>
  remembered.map(
    ({ label, readsAs }) =>
      `"${label}" is read as "${readsAs}" here, as it was remembered for papers of this manager.`,
  );
const RECOGNIZED =
  'The page is a picture, and a machine recognized its words: a digit may be wrong. Compare it with the page.';
const LETTERS_LOST =
  'The file does not say what some of the letters or digits on this page are, so the figure may be another one\u2019s. Compare it with the page.';

/**
 * How a figure is held against its page: its words as they are printed there, and never sure on a
 * scan, whatever its label, for the digits themselves are a machine's reading. Nor is it beside
 * what cannot be read: the figure under our own name may be the one that is lost.
 */
export function besidePage({
  recognized = [],
  lost = [],
  lines,
}: Paper): (figure: ReadFigure) => ReadFigure {
  const texts = new Map<number, string>();
  const textOf = (page: number): string => {
    const text = texts.get(page) ?? pageOf(lines.filter((line) => line.page === page));
    texts.set(page, text);
    return text;
  };
  return (figure) => {
    const { page, quote } = figure;
    if (page === null || quote === null) return figure;
    const found = { ...figure, quote: asPrinted(quote, textOf(page)) };
    if (recognized.includes(page)) return doubted(found, RECOGNIZED);
    return lost.includes(page) ? doubted(found, LETTERS_LOST) : found;
  };
}

function besideItsPage(paper: Paper, reading: PaperReading): PaperReading {
  const look = besidePage(paper);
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
  const scaled = Object.entries(draft.figures).flatMap(([key, { value, amount, ownUnit }]) =>
    value === null || amount === null || ownUnit === true || D(value).eq(D(amount))
      ? []
      : [{ key, amount: D(amount) }],
  );
  const beyond = scaled.find(({ amount }) => amount.abs().gt(MOST[kind]));
  if (beyond === undefined) return;
  doubt(
    draft,
    scaled.map(({ key }) => key),
    mayBeInFull(grouped(beyond.amount.toFixed())),
  );
}

/**
 * Below this the largest amount of a paper that names no unit is more likely printed in thousands
 * than in full. "EUR" alone over the amounts says a little more, and is no unit either.
 */
const LEAST: Readonly<Partial<Record<PaperKind, Readonly<Record<Assumed, string>>>>> = {
  capital_account: { size: '1000000', currency: '100000' },
  company_report: { size: '10000000', currency: '1000000' },
  fund_report: { size: '10000000', currency: '1000000' },
};

/** "Total commitments $1,250,000" of a whole fund, on a paper that never says what unit it prints. */
function doubtFullAmounts(draft: Draft, kind: PaperKind, facts: readonly Fact[]): void {
  const plain = facts.filter(
    ({ kind: one, value, ownUnit, name }) =>
      one === 'plain' && value !== null && !ownUnit && isMoney(name.concept),
  );
  const assumed = new Set(plain.flatMap(({ assumed }) => assumed ?? []));
  const named = plain.some(({ assumed, scale }) => assumed === null && scale !== null);
  const least = LEAST[kind]?.[assumed.has('currency') ? 'currency' : 'size'];
  if (least === undefined || assumed.size === 0 || named) return;
  const money = Object.entries(draft.figures).flatMap(([key, { amount, ownUnit }]) =>
    amount === null || ownUnit === true ? [] : [{ key, amount: D(amount).abs() }],
  );
  const [largest] = money.toSorted((a, b) => b.amount.cmp(a.amount));
  if (largest === undefined || largest.amount.gte(least)) return;
  doubt(
    draft,
    money.map(({ key }) => key),
    mayBeInThousands(grouped(largest.amount.toFixed())),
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

/** The paper read against the names of each kind, each once and only when it is asked for. */
type Sheets = Readonly<Record<PaperKind, () => Sheet>>;

function sheetsOf(paper: Paper): Sheets {
  const once = (make: () => Sheet): (() => Sheet) => {
    let made: Sheet | null = null;
    return () => (made ??= make());
  };
  const { remembered } = paper;
  const called = (kind: PaperKind): Called => calledIn(remembered, kind);
  const account = once(() => accountSheet(paper, called('capital_account')));
  return {
    capital_account: account,
    // The two are one sheet unless something is remembered of either.
    fund_report:
      remembered === undefined ? account : once(() => accountSheet(paper, called('fund_report'))),
    company_report: once(() => sheetOf(paper, COMPANY_WORDS, { called: called('company_report') })),
    capital_call: once(() => noticeSheet(paper, false, called('capital_call'))),
    distribution: once(() => noticeSheet(paper, true, called('distribution'))),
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
  const held = companiesHeld(sheets);
  if (held > 1 || (held === 1 && OF_COMPANIES.test(title?.text ?? '')))
    return { kind: 'fund_report', evidence: [costAndValue(held)], why: null };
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

/** How many companies a paper gives a cost and a value for, in a list of what a fund holds. */
function companiesHeld(sheets: Sheets): number {
  const lists = listsOf(sheets.company_report(), null).filter(({ why }) => why === null);
  const names = lists.flatMap((list) => list.names.map(sameName));
  return new Set(names).size;
}
const OF_COMPANIES = /\b(?:investments|holdings|companies|track record)\b/i;
const costAndValue = (count: number): string =>
  count === 1
    ? 'what one company cost and what it is worth'
    : `what each of ${String(count)} companies cost and what it is worth`;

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

function draftFor(kind: PaperKind, sheets: Sheets, { fund, investor, company }: PaperNames): Draft {
  const sheet = sheets[kind]();
  switch (kind) {
    case 'capital_account':
      return readAccount(sheet, investor.value);
    case 'capital_call':
      return readNotice(sheet, false, investor.value);
    case 'distribution':
      return readNotice(sheet, true, investor.value);
    case 'company_report':
      return readCompany(sheet, company.value);
    case 'fund_report': {
      const draft = readFund(sheet, fund.value, investor.value);
      readHoldings(sheets.company_report(), draft, fund.value);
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
