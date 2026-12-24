import { unitOf, wholeUnits } from './facts.js';
import type { Fact } from './facts.js';
import type { PaperKind } from './figures.js';
import { groupedBy } from './groups.js';
import { accountsInSentences } from './in-sentences.js';
import type { ReadLine } from './lines.js';
import { investorMarks, namesSomebody } from './names.js';
import type { InvestorMark, NamesInput, PaperNames } from './names.js';
import type { Paper } from './paper.js';
import type { PaperAccount, PaperReading, ReadFigure } from './reading.js';
import { isCurrent, of, statedIn } from './stated.js';
import { stripsOf } from './strips.js';
import type { Strip } from './strips.js';
import { sizeOf, withOwners } from './whose.js';
import { plainWords } from './words.js';

/*
 * A paper that gives several accounts by name, each with figures of its own: a notice with a line
 * for every partner, a statement with a column for each of our vehicles, two accounts one under
 * the other. Which of them are ours is not for the paper to say. Each can be read by itself: a
 * line or a column by the name it has, and a part under a name with that part alone, so that no
 * figure of one is taken for one of another.
 */

export interface Listed extends PaperAccount {
  /** The lines that are its own, where it has a part of the paper to itself; null for a line or a column. */
  part: Paper | null;
  /** What a sentence gives it, which gives another account another amount. */
  given?: ReadFigure;
}

/** One name however it is written: "Sample Beach Co-Invest I, L.P." and "SAMPLE BEACH CO-INVEST I LP". */
export const accountKey = (name: string): string => plainWords(name).join(' ');

const HAS_ACCOUNTS: ReadonlySet<PaperKind> = new Set<PaperKind>([
  'capital_account',
  'capital_call',
  'distribution',
]);

/** The accounts of a paper; fewer than two are none. `read` reads some of its lines as a paper of their own. */
export function accountsListed(
  input: NamesInput,
  names: PaperNames,
  read: (part: Paper) => PaperReading,
): Listed[] {
  if (!HAS_ACCOUNTS.has(input.kind)) return [];
  const inParts = partsOf(input, names, read);
  if (inParts.length > 1) return inParts;
  const listed = inTables(input);
  return listed.length > 1 ? listed : inSentences(input, names);
}

// A line or a column for each.

function inTables({ sheet, kind }: NamesInput): Listed[] {
  const isPaid = kind === 'distribution';
  const isStatement = kind === 'capital_account';
  const strips = stripsOf(isStatement ? withOwners(sheet) : sheet).filter(
    ({ owner, total }) => !total && (owner === 'ours' || owner === 'unknown'),
  );
  // What a notice asks for now is told from what was called before it; a statement is of one time.
  const now = isStatement
    ? null
    : new Set(
        statedIn(sheet, isPaid)
          .filter((one) => of('amount')(one) && isCurrent(one))
          .map(({ fact }) => fact.found.quote),
      );
  const amountIn = ({ facts }: Strip): Fact | undefined =>
    now === null
      ? (facts.find(isClosing) ?? facts.find(isStanding))
      : facts.find(({ found }) => now.has(found.quote));
  const named = strips.flatMap((strip) => {
    const { account } = strip;
    const [first] = strip.facts;
    if (account === null || first === undefined || !namesSomebody(account, sheet)) return [];
    const fact = amountIn(strip);
    // Without an amount of its own a line of names is no account: a list of who holds how much.
    return fact === undefined ? [] : [{ account, first, fact }];
  });
  const accounts = [...groupedBy(named, ({ account }) => accountKey(account)).values()].flatMap(
    ([one]): Listed[] => {
      if (one === undefined) return [];
      const { account: name, first, fact } = one;
      const { page } = first.found;
      return [{ name, page, quote: name, amount: amountOf(fact), part: null }];
    },
  );
  return accounts.length > 1 ? accounts : [];
}

/** The fund and its manager, whose names stand on the paper as well. */
const otherNames = ({ fund, manager }: PaperNames): ReadonlySet<string> =>
  new Set(
    [fund, manager].flatMap(({ value, sure }) =>
      value === null || !sure ? [] : [accountKey(value)],
    ),
  );

const amountOf = (fact: Fact): string | null =>
  (fact.name.concept === 'balance' ? wholeUnits(fact) : sizeOf(fact))?.toFixed() ?? null;
const isClosing = ({ name, kind, moment, value }: Fact): boolean =>
  name.concept === 'balance' && kind === 'plain' && moment !== 'opening' && value !== null;
/** A statement that lists what each account committed, and gives no balance of it. */
const isStanding = ({ name, kind, value }: Fact): boolean =>
  kind === 'plain' && value !== null && ['commitment', 'unfunded'].includes(name.concept);

// A sentence that says for each what it pays.

const IN_A_SENTENCE = 'It stands in a sentence that gives several accounts an amount each.';

function inSentences({ sheet, kind }: NamesInput, names: PaperNames): Listed[] {
  if (kind === 'capital_account') return [];
  const isPaid = kind === 'distribution';
  const others = otherNames(names);
  const said = accountsInSentences(
    sheet.lines,
    sheet.manner,
    (name) => others.has(accountKey(name)) || !namesSomebody(name, sheet),
  );
  // One of them has to be what the notice asks for or pays now, by the words around it.
  const now = statedIn(sheet, isPaid).filter(
    (one) => one.written && of('amount')(one) && isCurrent(one),
  );
  const isOfNow = said.some(({ amount, at }) =>
    now.some(({ fact }) => fact.at === at && fact.value === amount.value),
  );
  if (!isOfNow) return [];
  const accounts = [...groupedBy(said, ({ name }) => accountKey(name)).values()].flatMap(
    (own): Listed[] => {
      const [first] = own;
      if (first === undefined) return [];
      const { name, found } = first;
      const { value, currency, scale: printed } = first.amount;
      const scale = printed ?? 'ones';
      const amount = wholeUnits({ value, scale })?.toFixed() ?? null;
      const other = own.find((one) => one.amount.value !== value);
      const isDollar = (currency === '$' ? sheet.manner.dollar : currency) === 'USD';
      const why = `${IN_A_SENTENCE}${other === undefined ? '' : ` The paper also has "${other.found.quote}".`}`;
      const given: ReadFigure = {
        ...{ value, unit: isDollar ? unitOf(scale) : null, ...found, sure: false, why, amount },
        ownUnit: true,
      };
      return [{ name, page: found.page, quote: name, amount, part: null, given }];
    },
  );
  return accounts.length > 1 ? accounts : [];
}

// A part of the paper for each.

function partsOf(
  input: NamesInput,
  names: PaperNames,
  read: (part: Paper) => PaperReading,
): Listed[] {
  const { sheet, kind } = input;
  const others = otherNames(names);
  const marks = investorMarks(input).filter(({ name }) => !others.has(accountKey(name)));
  const runs = runsOf(marks, sheet.lines);
  if (runs.length < 2) return [];
  const main = kind === 'capital_account' ? 'ending_capital_balance' : 'amount';
  const accounts = [...groupedBy(runs, ({ mark }) => accountKey(mark.name)).values()].flatMap(
    (own): Listed[] => {
      const [first] = own;
      if (first === undefined) return [];
      const { name, found } = first.mark;
      const { part, reading } = partFor(own, {
        runs,
        paper: sheet.paper,
        lines: sheet.lines,
        read,
      });
      const amount = reading.figures[main]?.amount ?? null;
      return [{ name, page: found.page, quote: found.quote, amount, part }];
    },
  );
  // "Investor: X" over a list that names Y as well says whose paper it is, and parts nothing.
  return accounts.filter(({ amount }) => amount !== null).length > 1 ? accounts : [];
}

/** The lines from one name to the next, by their places in the paper. */
interface Run {
  mark: InvestorMark;
  from: number;
  to: number;
}

/**
 * A name that comes again before another does goes on with its own account. What stands over the
 * first name of a page belongs to it, unless it is the end of the account of the page before.
 */
function runsOf(marks: readonly InvestorMark[], lines: readonly ReadLine[]): Run[] {
  const heads = marks.filter(
    ({ name }, index) => accountKey(name) !== accountKey(marks[index - 1]?.name ?? ''),
  );
  const starts = heads.map(({ at, found: { page } }) => {
    const above = lines.filter((line) => line.line.page === page && line.at < at);
    const isOpen =
      above.some(({ figures }) => figures) || heads.some((one) => isOver(one, page, at));
    return isOpen ? at : (above[0]?.at ?? at);
  });
  return heads.map((mark, index) => ({
    mark,
    from: starts[index] ?? mark.at,
    to: (starts[index + 1] ?? Infinity) - 1,
  }));
}
const isOver = ({ at, found }: InvestorMark, page: number, below: number): boolean =>
  found.page === page && at < below;

/**
 * An account as a paper of its own: its lines, with what is said over all accounts and under them.
 * A page that says itself which fund it is of, or of which day, needs no other.
 */
function partFor(
  own: readonly Run[],
  {
    runs,
    paper,
    lines,
    read,
  }: {
    runs: readonly Run[];
    paper: Paper;
    lines: readonly ReadLine[];
    read: (part: Paper) => PaperReading;
  },
): { part: Paper; reading: PaperReading } {
  const isOwn = ({ at }: ReadLine): boolean => own.some(({ from, to }) => at >= from && at <= to);
  const [first] = runs;
  const [head] = own;
  const isApart = head !== undefined && head.mark.found.page !== first?.mark.found.page;
  if (isApart && head.from < head.mark.at) {
    const part = withLines(paper, lines.filter(isOwn));
    const reading = read(part);
    const { fund, figures } = reading;
    const days = [figures.period_end, figures.notice_date, figures.due_date];
    if (fund.value !== null || days.some((day) => (day?.value ?? null) !== null))
      return { part, reading };
  }
  const lastFigure = lines.findLastIndex(({ figures }) => figures);
  const start = first?.mark.at ?? 0;
  const isShared = ({ at, figures }: ReadLine, index: number): boolean =>
    (at < start && !figures) || index > lastFigure;
  const part = withLines(
    paper,
    lines.filter((line, index) => isOwn(line) || isShared(line, index)),
  );
  return { part, reading: read(part) };
}

/** A paper with some of its lines only. Pages keep the numbers they have in the file. */
const withLines = (paper: Paper, lines: readonly ReadLine[]): Paper => ({
  ...paper,
  lines: lines.map(({ line }) => line),
});
