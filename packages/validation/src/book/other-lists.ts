import type { BookKind } from '@pb/contracts';
import { foldAccents } from '../linking.js';
import { accountsAmong } from './bank-accounts.js';
import { AT_THE_BANK } from './bank-lines.js';
import { isClientLike } from './client-names.js';
import { cellsUnder, isMoney, namedAt } from './columns.js';
import { contentsOf, isCompanyLike, isFundLike, isNumber, isOurs, mostAre } from './contents.js';
import type { Contents } from './contents.js';
import { COUNTS_ROWS } from './heading-words.js';
import { namesFigure } from './headings.js';
import { OF_DEALS_ALONE } from './in-pipeline.js';
import { bookField } from './kinds.js';
import type { BookField } from './kinds.js';
import { unmarked } from './measures.js';
import { SUBJECTS } from './other-list-words.js';
import type { CellSign, Subject } from './other-list-words.js';
import { namedKinds } from './recognize.js';
import type { ColumnUse, Recognition, SheetContext } from './recognize.js';
import { listed, say } from './say.js';
import { NAMES_INVESTMENT } from './sections.js';
import { factsAround, saysCapitalAccount, tabAndFile } from './sheet-facts.js';
import type { GridTable, TableColumn } from './table.js';
import { termOf, wordsOfList } from './terms.js';
import { isGap } from './values.js';
import { notRead } from './wide.js';

/*
 * Lists about something else (decision 0041, D51): tasks, documents, calls, covenants, the loans
 * and the customers of a company, listed companies to compare with. Each has a few headings a
 * record has too, so a list of papers became deals and one of loans what we had paid in. What
 * such a list is about shows in the headings beside those. One of them, its title or its cells
 * must settle the subject, a few more must go with it, and nothing on it may prove a record of
 * the book. It is then left out, with the word for what it is.
 */

/** The code of what is said of such a list. */
export const OTHER_LIST = 'other_list';

/** Kinds with headings of their own, which nothing else has. */
const KNOWN_FOR_CERTAIN: ReadonlySet<BookKind> = new Set<BookKind>([
  'notice',
  'base_case',
  'base_case_year',
  'commitment_plan',
  'security',
  'security_right',
]);
/**
 * What is said of a sheet nothing could be made of, and of one with no figure of an investment
 * under its dates. That it is known for what it is says more. What a table adds up by is said as
 * it is: a trial balance is no list of bank accounts.
 */
export const UNKNOWN: ReadonlySet<string> = new Set([
  'not_recognized',
  'which_kind',
  'which_way',
  'no_payday',
  'ratios_by_date',
  'no_records',
  AT_THE_BANK,
]);

/** The fields that prove a kind, under a heading of their own: what a list about something else has no place for. */
const PROVEN_BY: Partial<Record<BookKind, readonly string[]>> = {
  holding: [
    'cost',
    'paidIn',
    'value',
    'committed',
    'distributions',
    'unfunded',
    'ownership',
    'statedMultiple',
    'statedIrr',
    'dealType',
    'entryDate',
    'exitDate',
  ],
  commitment: ['committed', 'unfunded', 'commitmentDate', 'vintage', 'paidIn', 'value'],
  cash_flow: ['flowType', 'contribution', 'distribution', 'recallable', 'fee', 'expense'],
  quarter: ['vehicle', 'investmentNumber', 'periodEnd', 'atEntry'],
  mark: ['value', 'method', 'vehicle', 'investmentNumber'],
  statement: [
    'value',
    'opening',
    'contributionsInPeriod',
    'distributionsInPeriod',
    'paidIn',
    'distributions',
    'committed',
    'unfunded',
  ],
  vehicle: ['vehicleType', 'vintage', 'finalCloseDate', 'investmentPeriodEnd', 'termEnd'],
  sponsor: ['tier', 'geography'],
  fund: [
    'vintage',
    'strategy',
    'sizeTarget',
    'sizeHardCap',
    'sizeFinal',
    'managementFee',
    'carriedInterest',
    'investmentPeriodEnd',
    'termEnd',
  ],
  company: ['sector', 'geography', 'description', 'headOfficeCity', 'headOfficeCountry'],
  contact: ['sponsor'],
  client_commitment: ['committed', 'commitmentDate', 'closingNumber', 'ownership'],
  deal: ['targetCommitment', 'stage', 'dealType', 'sector', 'geography', 'receivedDate'],
  fund_holding: ['fund', 'value', 'cost', 'ownership'],
  exchange_rate: ['dollars'],
};

/** A column with its heading as it is compared, and what stands under it. */
interface Looked {
  column: TableColumn;
  use: ColumnUse | undefined;
  heading: string;
  holds: Contents;
}
/** Some words around the table, and what they are: "the title", "the name of the sheet". */
interface Line {
  text: string;
  from: string;
  plain: string;
}
interface List {
  table: GridTable;
  kind: BookKind | null;
  columns: readonly Looked[];
  lines: readonly Line[];
  context: SheetContext;
}
/** A subject that fits, with what says so. */
interface Found {
  subject: Subject;
  points: number;
  by: readonly Looked[];
  line: Line | undefined;
  /** The cells that settle it, as "column B" and one of them. */
  cell: { column: TableColumn; text: string } | null;
}

/** Words without case and accents, what stands in brackets and the marks around them. */
export const plainWords = (text: string): string =>
  unmarked(
    foldAccents(text)
      .replace(/\([^()]*\)/g, ' ')
      .replace(/[\s_]+/g, ' '),
    ' :?.*',
  );

const mostly = (count: number, { filled }: Contents): boolean => filled > 0 && count * 2 > filled;
const isOfWords = (holds: Contents): boolean =>
  holds.texts.size > 0 && !mostly(holds.numbers + holds.dates, holds);

/* ---- What the cells tell ---- */

const AVERAGE =
  /^(?:mean|median|average|avg|high|low|(?:75|25)th percentile|top quartile|mittelwert|durchschnitt|moyenne|mediane)$/;
const CROSS =
  /^(?:x|xx|o|v|\u2713|\u2714|\u2715|\u2716|\u2717|\u00d7|\u2022|\u25cf|\u25a0|\u25aa)$/;
const LOAN =
  /^(?:term loan(?: [abc])?|tl ?[abc]|tla \/ rcf|rcf|revolver|abl|unitranche|ddtl|(?:first|second|1st|2nd) lien(?: .*)?|mezzanine|mezz|capex facility)$|^(?:s|e|l|sofr|euribor|sonia) ?\+ ?\d/;
const HOLDERS =
  /^\d+ (?:of our |of our own |other )?(?:funds?|vehicles?|co-?invest\w*|managers?|sponsors?|gps?|fonds|vehikel)\b/;
const LAYER =
  /\b(?:topco|midco|bidco|holdco|finco|newco|opco|mergerco|merger sub|borrower|blocker|splitter|aggregator|intermediate|acquisitionco|acquico)\b/;
/** How many columns or cells show it. One can be anything. */
const ENOUGH = 2;
const A_WEEK = 7 * 24 * 60 * 60 * 1000;

const textsOf = (table: GridTable, column: TableColumn): string[] =>
  [...cellsUnder(table, column)].flatMap(({ text }) => (isGap(text) ? [] : [plainWords(text)]));

/** The first column under which so many cells have a form, with the first of them. */
function cellsLike(
  { table, columns }: List,
  form: RegExp,
  isEnough: (count: number, holds: Contents) => boolean = (count) => count >= ENOUGH,
): Found['cell'] {
  for (const { column, holds } of columns) {
    const like = [...cellsUnder(table, column)].filter(({ text }) => form.test(plainWords(text)));
    const [first] = like;
    if (first !== undefined && isEnough(like.length, holds))
      return { column, text: first.text.trim() };
  }
  return null;
}

/** The cells of a list that tell what it is about, or null. */
function cellsThatTell(list: List, sign: CellSign): Found['cell'] {
  const { table, columns } = list;
  const [names] = columns;
  if (names === undefined) return null;
  const firstOf = (found: readonly Looked[], needed = ENOUGH): Found['cell'] => {
    const [first] = found;
    if (first === undefined || found.length < needed) return null;
    const text = [...cellsUnder(table, first.column)].find((cell) => cell.kind !== 'empty')?.text;
    return { column: first.column, text: (text ?? '').trim() };
  };
  switch (sign) {
    case 'averages':
      return cellsLike(list, AVERAGE, (count) => count >= 1);
    case 'loans':
      return cellsLike(list, LOAN);
    case 'layers':
      return cellsLike(list, LAYER);
    case 'holders':
      return cellsLike(list, HOLDERS, mostly);
    case 'accounts': {
      const looked = columns.find(
        ({ column, holds }) => accountsAmong(column.heading.text, holds.texts) !== null,
      );
      // Beside a company or a fund an account says from where it is held or paid.
      const isBeside = columns.some(
        (one) => one !== looked && NAMES_INVESTMENT.has(one.use?.field ?? ''),
      );
      return looked === undefined || isBeside ? null : firstOf([looked], 1);
    }
    case 'currencies':
      return mostly(names.holds.currencies, names.holds) ? firstOf([names], 1) : null;
    case 'crosses':
      return firstOf(
        columns.filter(({ column }) => {
          const texts = textsOf(table, column);
          const isDated = column.heading.period !== null || column.heading.yearless !== null;
          return isDated && texts.length > 0 && texts.every((text) => CROSS.test(text));
        }),
      );
    case 'weeks': {
      const days = columns.filter(({ column: { heading } }) => heading.period !== null);
      const times = days.map(({ column: { heading } }) => Date.parse(heading.period ?? ''));
      const isWeekly = times.every((time, i) => i === 0 || time - (times[i - 1] ?? 0) === A_WEEK);
      return isWeekly ? firstOf(days) : null;
    }
    case 'marks': {
      const isMark = (cell: { text: string }): boolean => /^(?:10|\d(?:[.,]\d)?)$/.test(cell.text);
      const marked = columns.filter(({ column, holds }) => {
        const numbers = [...cellsUnder(table, column)].filter(isNumber);
        return !holds.counting && mostly(numbers.length, holds) && numbers.every(isMark);
      });
      return firstOf(marked);
    }
  }
}

/* ---- One subject at a time ---- */

/** Whether the words of a column are those of a coded field: "Type", "Status" and "Strategy" stand over other things too. */
function readsAs(field: BookField, { texts }: Contents, context: SheetContext): boolean {
  const words = wordsOfList(context, field.domain ?? '');
  const codes = [...texts].flatMap((text) => termOf(text, words)?.code ?? []);
  const isSaid = field.key !== 'stage' || codes.some((code) => OF_DEALS_ALONE.has(code));
  return isSaid && codes.length * 2 >= texts.size;
}

const BARE_DAY = /^(?:date|day|datum|jour|fecha)$/;

/** Whether a column has what only a record of the kind has, under a heading of its own. */
export function isProof(
  { column, use, holds }: Omit<Looked, 'heading'>,
  kind: BookKind,
  context: SheetContext,
): boolean {
  const field = use?.field ?? null;
  if (field === null || use?.strength !== 'strong' || PROVEN_BY[kind]?.includes(field) !== true)
    return false;
  const spec = bookField(kind, field);
  if (spec?.type === 'term') return readsAs(spec, holds, context);
  // Every list has a day, and under a date alone stands whatever the list is about.
  if (spec?.type === 'date' && BARE_DAY.test(column.heading.key)) return false;
  return spec === undefined || !isMoney(spec) || namesFigure(column.heading);
}

/**
 * Whether a column proves it against a subject. A heading the subject has itself proves nothing,
 * unless what stands under it are the words of the book.
 */
function proves(
  one: Looked,
  kind: BookKind,
  subject: Subject,
  isSign: boolean,
  context: SheetContext,
): boolean {
  const field = one.use?.field ?? null;
  if (field === null || subject.takes?.includes(field) === true) return false;
  const isOfTheBook = bookField(kind, field)?.type === 'term';
  return (isOfTheBook || !isSign) && isProof(one, kind, context);
}

/** Whether the words around a table say that it is of an account with a fund or a company. */
const isUnderName = ({ table, lines, context: { fileName } }: List): boolean =>
  lines.some(({ text }) => saysCapitalAccount(text)) ||
  factsAround(table, 'statement', fileName).names.some(
    ({ value }) => (isFundLike(value) || isCompanyLike(value)) && !isOurs(value),
  );

const wordsFor = ({ rows, tells, beside }: Subject): RegExp[] =>
  [rows, tells, ...beside].flatMap((words) => words ?? []);

/** Whether a list is about a subject, and how much of it says so. */
function weigh(subject: Subject, list: List): Found | null {
  const { table, kind, columns, lines, context } = list;
  if (kind !== null && subject.rulesOut?.includes(kind) === false) return null;
  const { rows, tells, called, unless, namesNone } = subject;
  if (unless !== undefined && columns.some(({ heading }) => unless.test(heading))) return null;
  if (namesNone === true && columns.some(({ use }) => NAMES_INVESTMENT.has(use?.field ?? '')))
    return null;
  const isOfWhom = ({ use }: Looked): boolean => use?.field === 'company' || use?.field === 'fund';
  if (subject.unlessNamed === true && columns.some(isOfWhom)) return null;

  const line = called === undefined ? undefined : lines.find(({ plain }) => called.test(plain));
  const cell = subject.cells === undefined ? null : cellsThatTell(list, subject.cells);
  const settles = columns.filter(
    ({ heading, holds }) =>
      (rows?.test(heading) === true && isOfWords(holds)) || tells?.test(heading) === true,
  );
  if (line === undefined && cell === null && settles.length === 0) return null;
  const isOfOurs = ({ holds }: Looked): boolean => mostAre(holds.texts, isClientLike);
  if (subject.canBeOurClients === true && settles.length === 0 && columns.some(isOfOurs))
    return null;
  if (subject.notUnderName === true && isUnderName(list)) return null;

  // Each sign counts once, and so does each column.
  const by = new Set<Looked>();
  const words = wordsFor(subject);
  for (const sign of words) {
    const one = columns.find((looked) => {
      const isRow = sign !== rows || isOfWords(looked.holds);
      return isRow && !by.has(looked) && sign.test(looked.heading);
    });
    if (one !== undefined) by.add(one);
  }
  const more = subject.cellsToo === undefined ? null : cellsThatTell(list, subject.cellsToo);
  const points =
    by.size + (line === undefined ? 0 : 1) + (cell === null ? 0 : 1) + (more === null ? 0 : 1);
  // A tab that says what the rows are is believed until more speaks against it. What one sign is
  // enough for is certain by it.
  const need = subject.need ?? 3;
  const isNamed = kind !== null && line === undefined && namedKinds(table, context) === kind;
  if (points < need + (isNamed && need > 1 ? 1 : 0)) return null;

  const isSign = ({ column, heading }: Looked): boolean =>
    column === cell?.column || words.some((sign) => sign.test(heading));
  const isFigure = ({ column, holds }: Looked): boolean =>
    holds.numbers > 0 && namesFigure(column.heading);
  if (subject.holdsNoAmounts === true && columns.some(isFigure)) return null;
  const isRecord = columns.some((one) =>
    kind === null
      ? !isSign(one) && isFigure(one)
      : proves(one, kind, subject, isSign(one), context),
  );
  if (isRecord) return null;
  return { subject, points, by: [...by], line, cell: cell ?? (by.size === 0 ? more : null) };
}

/* ---- The words ---- */

const HEADINGS_SAID = 3;
const LONGEST_SAID = 60;
const quoted = (text: string): string =>
  `"${text.length > LONGEST_SAID ? `${text.slice(0, LONGEST_SAID).trimEnd()}...` : text}"`;

/** By what a list is known, and what becomes of it. */
function saidOf({ subject, by, line, cell }: Found, columns: readonly Looked[]): string {
  const { is, so, ifEachRowHas: whole } = subject;
  const isWhole = (these: readonly ('dates' | 'currencies' | 'numbers')[]): boolean =>
    these.every((what) => columns.some(({ holds }) => holds[what] > 0));
  const why = whole !== undefined && isWhole(whole.these) ? whole.so : so;
  // What settles it was found first, and is said as it stands on the sheet, from left to right.
  const said = by.slice(0, HEADINGS_SAID).sort((a, b) => a.column.index - b.column.index);
  const headings = said.map(({ column }) => quoted(column.heading.text));
  const known = [
    ...(line === undefined ? [] : [`${line.from} (${quoted(line.text)})`]),
    ...(headings.length === 0
      ? []
      : [`its ${headings.length === 1 ? 'heading' : 'headings'} ${listed(headings)}`]),
    ...(cell === null ? [] : [`${quoted(cell.text)} in ${namedAt(cell.column)}`]),
  ];
  return `By ${listed(known)} this is ${is}. ${why}, so nothing on it is read. If its rows are a record all the same, say what they are.`;
}

/** What a table is called: by the lines over it, by its tab, and by the file it is all of. */
export const calledBy = (table: GridTable, { titles, fileName, only }: SheetContext): Line[] =>
  [
    ...titles.map((text) => ({ text, from: 'the title' })),
    ...tabAndFile(table, fileName).flatMap(({ text, from, where }) =>
      where === 'file' && !only ? [] : [{ text, from }],
    ),
  ].map((one) => ({ ...one, plain: plainWords(one.text) }));

/**
 * Whether what stands over a page calls its sheet a list about something else. The page then says
 * what that list is for: "Vehicle, Amount" at the head of a closing checklist is no commitment.
 */
export const isHeadOfList = (page: GridTable, context: SheetContext): boolean =>
  calledBy(page, context).some(({ plain }) =>
    SUBJECTS.some(({ called }) => called?.test(plain) === true),
  );

/**
 * What a table is when it is a list about something else, to be left out for what it is; null for
 * every other. `recognition` is what was made of it so far.
 */
export function otherList(
  table: GridTable,
  recognition: Recognition | null,
  context: SheetContext,
): Recognition | null {
  if (recognition === null || context.kind !== undefined) return null;
  if (Object.keys(context.given ?? {}).length > 0) return null;
  const { kind, use, finding } = recognition;
  if (!use && !UNKNOWN.has(finding?.code ?? '')) return null;
  if (kind !== null && KNOWN_FOR_CERTAIN.has(kind)) return null;
  const contents = contentsOf(table);
  const uses = new Map(recognition.columns.map((one) => [one.column.index, one]));
  const columns = table.columns.flatMap((column): Looked[] => {
    const holds = contents.get(column.index);
    const own = uses.get(column.index);
    if (holds === undefined || holds.filled === 0 || own?.reason === COUNTS_ROWS) return [];
    return [{ column, use: own, heading: plainWords(column.heading.text), holds }];
  });
  const lines = calledBy(table, context);
  // What two kinds could be is no kind yet.
  const list: List = { table, kind: use ? kind : null, columns, lines, context };
  let best: Found | null = null;
  for (const subject of SUBJECTS) {
    const found = weigh(subject, list);
    if (found !== null && found.points > (best?.points ?? 0)) best = found;
  }
  if (best === null) return null;
  const at = (best.by[0] ?? best.cell)?.column.cell ?? null;
  return notRead(table, null, say(OTHER_LIST, 'note', saidOf(best, columns), null, at));
}
