import { dateWords } from '@pb/calc';
import { titlesOf } from './kind.js';
import type { PaperPart, Title, TitleKind } from './kind.js';
import type { Paper } from './paper.js';
import type { PaperReading, ReadFigure } from './reading.js';
import { listed } from './say.js';

/*
 * A file may hold several papers one after another: a report with our own statement behind it, a
 * statement for each of our vehicles, the notices of a year. Each is read by itself, so that no
 * line of one is taken for a line of another. Pages keep the numbers they have in the file.
 */

/** A paper with some of its pages only. */
function withPages(paper: Paper, isOwn: (page: number) => boolean): Paper {
  const { sideways, recognized, lost, remembered } = paper;
  const own = (pages: readonly number[] = []): number[] => pages.filter(isOwn);
  return {
    pages: paper.pages,
    lines: paper.lines.filter(({ page }) => isOwn(page)),
    blankPages: own(paper.blankPages),
    ...(own(sideways).length > 0 ? { sideways: own(sideways) } : {}),
    ...(own(recognized).length > 0 ? { recognized: own(recognized) } : {}),
    ...(own(lost).length > 0 ? { lost: own(lost) } : {}),
    ...(remembered === undefined ? {} : { remembered }),
  };
}

/** The pages of one kind of paper in a file, without those of the others. */
export function ofKind(paper: Paper, parts: readonly PaperPart[], kind: TitleKind): Paper {
  if (parts.length < 2) return paper;
  const own = parts.filter(({ title }) => title.kind === kind);
  return withPages(paper, (page) => own.some(({ from, to }) => page >= from && page <= to));
}

/** A title with the place its line has among those of its own pages. */
export const titleOn = (own: Paper, paper: Paper, title: Title): Title => {
  const line = paper.lines[title.at];
  return { ...title, at: line === undefined ? title.at : own.lines.indexOf(line) };
};

/** What tells one statement or notice in a file from the next, where the paper is sure of it. */
interface Who {
  investor: string | null;
  fund: string | null;
  /**
   * The company a report is on: its name stands at the head as a rule, and nothing says so. A
   * fund's report is on many companies, and is one paper with all of them.
   */
  company: string | null;
  /** The day a statement closes on. */
  closes: string | null;
  /** The day a notice was written, and the day its money is due. */
  written: string | null;
  due: string | null;
  /** The name at the head, though nothing says that it is the investor's. */
  named: string | null;
  /** What it closes on or asks for. */
  comes: string | null;
  /** It has amounts of its own, as the letter in front of a statement has not. */
  asks: boolean;
}
const NOBODY: Who = {
  investor: null,
  fund: null,
  company: null,
  closes: null,
  written: null,
  due: null,
  named: null,
  comes: null,
  asks: false,
};

const sureOf = (figure: ReadFigure | undefined): string | null =>
  figure?.sure === true ? figure.value : null;
const whoOf = ({ kind, investor, fund, company, figures }: PaperReading): Who => ({
  investor: sureOf(investor),
  fund: sureOf(fund),
  company: kind === 'company_report' ? company.value : null,
  closes: sureOf(figures.period_end),
  written: sureOf(figures.notice_date),
  due: sureOf(figures.due_date),
  named: investor.value,
  comes: sureOf(figures.ending_capital_balance ?? figures.amount),
  asks: kind !== 'fund_report' && Object.values(figures).some(({ amount }) => amount !== null),
});

/** Whether two pages say two different things. "Example Growth Partners III" goes on as "III, L.P.". */
function areTwo(one: string | null, other: string | null): boolean {
  if (one === null || other === null) return false;
  const [a, b] = [wordsOf(one), wordsOf(other)];
  return !a.startsWith(b) && !b.startsWith(a);
}
const wordsOf = (text: string): string =>
  (text.toLowerCase().match(/[\p{L}\d]+/gu) ?? []).map((word) => `${word} `).join('');

/** What parts two papers by itself. */
const APART = ['investor', 'fund', 'company', 'closes', 'written', 'due'] as const;

/** A name nothing explains is another account's only where the money is another as well. */
const isAnother = (one: Who, other: Who): boolean =>
  one.asks &&
  other.asks &&
  (APART.some((key) => areTwo(one[key], other[key])) ||
    (areTwo(one.named, other.named) && areTwo(one.comes, other.comes)));

/** What two pages of one paper say of it together. */
const together = (one: Who, other: Who): Who => ({
  investor: one.investor ?? other.investor,
  fund: one.fund ?? other.fund,
  company: one.company ?? other.company,
  closes: one.closes ?? other.closes,
  written: one.written ?? other.written,
  due: one.due ?? other.due,
  named: one.named ?? other.named,
  comes: one.comes ?? other.comes,
  asks: one.asks || other.asks,
});

/** One statement or notice of a file: the page it begins on and what tells it from the others. */
export interface Account {
  paper: Paper;
  from: number;
  who: Who;
}

/**
 * The statements or notices of one kind, one after another. A page with a title of its own begins
 * another paper only when it names another investor, fund, company or day than the page before: a
 * long statement repeats its title on every page. A fund's report is one paper however often it is
 * titled; the reports of several companies behind one another are one each.
 */
export function accountsIn(
  own: Paper,
  kind: TitleKind,
  read: (paper: Paper) => PaperReading,
): Account[] {
  const titled = titlesOf(own).filter((title) => title.kind === kind);
  const heads = [...new Set(titled.map(({ page }) => page))];
  const single = [{ paper: own, from: heads[0] ?? 1, who: NOBODY }];
  if (heads.length < 2) return single;
  const accounts: Omit<Account, 'paper'>[] = [];
  for (const [index, from] of heads.entries()) {
    const next = heads[index + 1] ?? Infinity;
    const who = whoOf(read(withPages(own, (page) => page < next && (index === 0 || page >= from))));
    const open = accounts[accounts.length - 1];
    if (open === undefined || isAnother(open.who, who)) accounts.push({ from, who });
    else open.who = together(open.who, who);
  }
  if (accounts.length < 2) return single;
  return accounts.map((account, index) => {
    const next = accounts[index + 1]?.from ?? Infinity;
    const isOwn = (page: number): boolean => page < next && (index === 0 || page >= account.from);
    return { ...account, paper: withPages(own, isOwn) };
  });
}

const KIND_WORDS: Readonly<Record<TitleKind, { one: string; several: string }>> = {
  capital_account: { one: 'a capital account statement', several: 'capital account statements' },
  capital_call: { one: 'a capital call notice', several: 'capital call notices' },
  distribution: { one: 'a distribution notice', several: 'distribution notices' },
  report: { one: 'a report', several: 'reports' },
};

/** What a file holds besides the kind of paper that is read. */
export const otherKinds = (parts: readonly PaperPart[], kind: TitleKind): string[] =>
  parts
    .filter(({ title }) => title.kind !== kind)
    .map(
      ({ title, from }) =>
        `The file also holds ${KIND_WORDS[title.kind].one}, from page ${String(from)}, that is not read here.`,
    );

/** What may tell one paper of a file from another, each in words. */
const TOLD: readonly ((who: Who) => string | null)[] = [
  ({ named }) => (named === null ? null : `for ${named}`),
  ({ company }) => (company === null ? null : `on ${company}`),
  ({ fund }) => (fund === null ? null : `in ${fund}`),
  ({ closes, written, due }) => {
    const day = closes ?? written;
    if (day !== null) return `of ${dateWords(day)}`;
    return due === null ? null : `due ${dateWords(due)}`;
  },
];
/** So many papers are named with what tells them apart; the others are counted. */
const NAMED = 3;

/** What a file holds besides the statement or notice that is read, when it has several of the kind. */
export function otherAccounts(accounts: readonly Account[], kind: TitleKind): string[] {
  if (accounts.length < 2) return [];
  const apart = TOLD.filter((tell) => new Set(accounts.map(({ who }) => tell(who))).size > 1);
  const named = accounts
    .slice(0, NAMED)
    .map(({ who, from }) =>
      [...apart.flatMap((tell) => tell(who) ?? []), `on page ${String(from)}`].join(' '),
    );
  const more = accounts.length - named.length;
  const all = more > 0 ? [...named, `${String(more)} other${more === 1 ? '' : 's'}`] : named;
  return [
    `The file holds ${String(accounts.length)} ${KIND_WORDS[kind].several}: ${listed(all)}. Only the first is read here.`,
  ];
}
