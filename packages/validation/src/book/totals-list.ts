import type { BookKind, BookSheet, BookTotalGiven } from '@pb/contracts';
import { normalizeName } from '../linking.js';
import { isSecondOf } from './both-kinds.js';
import { isMoney } from './columns.js';
import { readTotal, ROW_COUNT, totalKey } from './control-totals.js';
import type { ControlTotals, SheetTotals, TotalPlace } from './control-totals.js';
import { countedBy } from './counted-by.js';
import { currencyNamed, isDollar } from './currencies.js';
import { LATER_SHEETS } from './guide.js';
import {
  dayIn,
  fieldsOfHeading,
  headingKey,
  kindOfWholeName,
  onlyDay,
  piecesOf,
  readHeading,
} from './headings.js';
import { BOOK_KIND_SPECS, READ_KINDS, bookField } from './kinds.js';
import { listed } from './say.js';
import { codesOf } from './terms.js';
import {
  figuresOf,
  isLong,
  isNumber,
  isOnRows,
  partsOf,
  stretchAmong,
  withDays,
} from './totals-parts.js';
import type { Part } from './totals-parts.js';
import {
  blocksOf,
  BOLD,
  formsOf,
  isAll,
  isAround,
  isCount,
  isFigure,
  isGeneral,
  isOfAll,
  isOfBoth,
  isOfFigures,
  isOverRemarks,
  isRemark,
  isVerdictOver,
  isWhole,
  sidesOf,
} from './totals-text.js';
import type { Block, Line, Side, Table } from './totals-text.js';
import { isGap, numberParts } from './values.js';

/*
 * A list of totals as a person pastes it: what the assistant that filled the workbook says each
 * sheet adds up to, beside the same from the source (decision 0041, D23). The instructions ask for
 * one table, and an assistant answers as it likes, so other shapes are read too: a table for each
 * sheet, one with a column for each amount or a line for each side, a line of words for each total
 * or for each sheet. The source is what a sheet should add up to; the assistant's own sum stands in
 * where a line has none.
 *
 * One rule holds for all of them. A figure is placed only when everything its line says of it is
 * understood: a total beside the wrong line would show a difference that is none. What has a
 * figure and no place is given back with the reason.
 */

export interface TotalsList {
  given: BookTotalGiven[];
  /** Lines with a figure and no place, as they stand. */
  unplaced: { line: string; why: string }[];
  /** The sheets the list speaks of and the file does not have: a list is of a whole workbook. */
  elsewhere: string[];
  /** Those the file has, and nothing is read from. */
  unread: string[];
}

/** Which sheet a figure is of: one with rows, one there is nothing of here, all of them, or nobody says. */
type At =
  | { is: 'sheet'; sheet: BookSheet }
  | { is: 'absent'; name: string }
  | { is: 'all' }
  | { is: 'unsaid' };
const UNSAID: At = { is: 'unsaid' };
const ALL: At = { is: 'all' };
const OTHER: Readonly<Record<Side, Side>> = { source: 'workbook', workbook: 'source' };

interface Day {
  text: string;
  /** The day, or the last of its period; null when no year goes with it. */
  day: string | null;
  isYear: boolean;
  /** The first day of a stretch of time: "from 2021 to 2024". */
  from?: string;
}

/** What some words say of the figures beside them or under them. */
interface Said {
  /** What is added up, in the words of the list; `ROW_COUNT` for the rows. */
  measure?: string;
  currency?: string;
  /** How large one of the figures is: "1000" in thousands. */
  unit?: string;
  day?: Day;
  vehicle?: string;
  /** What a payment is: the type by its code, or by the words of the list where nothing here has it. */
  type?: string;
  side?: Side;
  /** Two figures stand beside each other, the one of that side first. */
  isPair?: true;
}
interface Meaning extends Said {
  at?: At;
  /** The words are the very name of a sheet, and no other way to call it. */
  isExact?: true;
  /** "Total" alone: of all there is. */
  isAll?: true;
  /** They explain something, or say how two figures compare. */
  isRemark?: true;
}
type SheetNamed = Pick<Meaning, 'at' | 'isExact'> | null;
/** What a meaning says of the figures, without whose they are. */
const saidBy = ({
  at: _at,
  isExact: _exact,
  isAll: _all,
  isRemark: _remark,
  ...said
}: Meaning): Said => said;
/** What several words say together, with the ones among them that nothing is known of. */
interface Label {
  meaning: Meaning;
  unknown: string[];
}

/** What the words of a line in a table say of its figures. */
interface LineSaid {
  at: At;
  said: Said;
  /** Why its figures are no totals of the sheet, or null. */
  unknown: string | null;
  /** It says how two other lines compare. */
  isSkipped: boolean;
}

/** One total of a line, with what each side says it is. */
interface Found {
  at: At;
  said: Said;
  given: Record<Side, string>;
  /** Whose the first figure was taken to be, where nothing beside it says so. */
  assumed: Side | null;
  /** The first figure stands between commas, as in a cell: the next one is beside it. */
  isInCell?: boolean;
  /** One of its figures is a small whole number that no word calls an amount. */
  isBare: boolean;
  /** Why it has no place, or null for one of no use here. */
  why?: string | null;
}
const isOfRows = ({ measure }: Said): boolean => measure === ROW_COUNT;
/** Whether a total of a line is the one some words are of, whichever side they give. */
const isOne = ({ at: sheet, said: own }: Found, at: At, said: Said, currency?: string): boolean =>
  sheet === at &&
  headingKey(own.measure ?? '') === headingKey(said.measure ?? '') &&
  own.day?.text === said.day?.text &&
  own.vehicle === said.vehicle &&
  own.type === said.type &&
  (own.currency === currency || own.currency === undefined || currency === undefined);
/** Whether a figure can be how many rows are of a currency: "2 USD", and not "$2". */
const isOfCurrency = (figure: string): boolean =>
  /\p{L}/u.test(figure) && isNumber(figure.replace(/[^\d.,]/g, ''));
const isZero = (figure: string): boolean => (readTotal(figure)?.value ?? '0') === '0';
/** Whether both sides say that there is none of something. */
const isNothing = (given: Record<Side, string>): boolean => Object.values(given).every(isZero);

/** A figure of a line of words, with the words that are its own. */
interface Figure {
  figure: string;
  /** The names before it and beside it, in their order, and the words beside it. */
  names: string[];
  beside: string;
  side: Side | null;
  /** Whose figures the words before it say follow, the first one first. */
  sides: Side[];
  /** What joins it, with its words, to the figure before. */
  joint: Part['joint'];
  isInCell: boolean;
  /** Its words stand behind it, as what it counts does. */
  isBefore: boolean;
  isInside: boolean;
  isOfTwo: boolean;
  /** What stands in brackets behind it. */
  asides: string[];
}

/** What a line of words names of its sheet, a type of payment, a year or an amount, and its figures. */
interface Named {
  said: Said;
  /** What joins it to what stands before it. */
  joint: Part['joint'];
  /** The line is of it: "Contributions: 12m, 1 row", and not "Cash flows: contributions 12m, 3 rows". */
  isHead: boolean;
  hasAmount: boolean;
  hasCount: boolean;
  /** Figures behind its amount that do not say whose they are: a count, or another total. */
  behind: { total: Found; joint: Part['joint']; currency: string | null }[];
}
/** What parts the figures of a sheet, for a line that names one after another. */
const PARTS = ['type', 'day', 'vehicle', 'currency'] as const;

/** What is said besides that rows are counted: a count says that of itself alone. */
function withoutCount({ measure, ...said }: Said): Said {
  return measure === undefined || measure === ROW_COUNT ? said : { ...said, measure };
}

const withoutSide = ({ side: _side, isPair: _pair, ...said }: Said): Said => said;

/** Whether a figure stands behind those of what its line named last, and does not say whose it is. */
function isBehind(last: Named, said: Said, { side, joint }: Figure): boolean {
  const isRows = isOfRows(said);
  const hasOne = isRows ? last.hasCount : last.hasAmount;
  if ((!hasOne && !last.hasAmount) || (isRows && joint === 'pair')) return false;
  // "Source amount 13m" behind "amount 12m" is the other side of that.
  return side === null || !hasOne;
}

const isOfOneAmount = ([first, ...others]: readonly Named[]): boolean =>
  others.every(({ said }) => said.measure === first?.said.measure);

/** What a count or a total is of that stands behind several things and is of them all. */
function ofAll(named: readonly Named[], isRows: boolean, currency = ''): Said {
  const [first, ...others] = named.map(({ said }) => said);
  const common: Said = { ...first };
  const textOf = (value?: string | Day): string | undefined =>
    typeof value === 'object' ? value.text : value;
  for (const key of ['measure', ...PARTS] as const)
    if (others.some((said) => textOf(said[key]) !== textOf(common[key]))) delete common[key];
  const { measure = AMOUNT, currency: paid = '', ...parts } = common;
  const own = currency === '' && !isRows ? paid : currency;
  return {
    ...parts,
    measure: isRows ? ROW_COUNT : measure,
    ...(own === '' ? {} : { currency: own }),
  };
}

/** A line of words while its figures are read. */
interface Words extends Line {
  at: At;
  /** What is said of all its figures, and of the one before. */
  over: Said;
  now: Said;
  /** What is added up of each sheet it names: "Row counts: Holdings 3, Values 2". */
  lead: string | undefined;
  found: Found[];
  named: Named[];
  /** Nothing here knows the words before the last figure. */
  isLost: boolean;
  /** The last figure was the number of rows that the next one is made of: "Paid in: 1 row, 12m". */
  isOwed: boolean;
  /** How many sheets it names. */
  sheets: number;
  /** Each of its figures counts something: "3 holdings, 2 cash flows". */
  isOfNouns: boolean;
  /** Why some of its figures have no place. */
  whys: Set<string>;
}

/** What a title says of the lines under it. */
interface Over {
  said: Said;
  level: number;
  /** Lines as deep as itself are under it: a plain title over plain lines. */
  isOverEqual: boolean;
}

/** What stands when two lines give one total: a table before words, the source before the workbook. */
const RANK = {
  table: { source: 3, workbook: 2 },
  words: { source: 1, workbook: 0 },
} as const;

const NO_SHEET = 'It does not say which sheet it is of.';
const OF_ALL_SHEETS = 'It is of all sheets together.';
const NO_MEASURE = 'It does not say what is added up.';
const NO_FIGURE = 'It gives no figure.';
const NO_MEANING = 'Nothing says what the figures under it are.';
const TWO_FIGURES = 'It gives two figures and does not say what each is.';
const WHICH_ROWS = 'It does not say which rows it counts.';
const COUNT_OR_SUM = 'It does not say whether it counts rows or adds up amounts.';
const OF_CURRENCY = 'The rows of one currency are not counted by themselves here.';
const ofPart = (part: string): string => `It is of "${part}" and not of the whole sheet.`;

/** Between an amount and the name of its sheet: "Commitment in Holdings". */
const OF_SHEET = new Set(['for', 'from', 'in', 'of', 'on', 'under']);
/** An amount without a name: the one of a sheet that has only one. */
const AMOUNT = 'Amount';
const ANY_AMOUNT = /^(?:the )?(?:total )?(?:amount|sum)s?$/i;
/** Whether words name one amount of a sheet, "Paid in": not its rows, "Amount" or "Total". */
const isAmountNamed = (measure = ''): boolean =>
  measure !== '' && measure !== ROW_COUNT && !ANY_AMOUNT.test(measure) && !isAll(measure);
/** What stands before the name of an amount for its sum, or behind it. */
const SUM_OF = /^(?:sum|total)s? (?:of |for )?(?:the )?/i;
const ITS_SUM = / (?:sum|total)s?$/i;
/** A figure for how many there are of something: "Number of positions". */
const NUMBER_OF = /^(?:total )?(?:count|no\.?|number|#) of (?:all |the )?(.+)$/i;
const PLURAL = /\p{L}{2}s\b/u;
/** How many rows have something: "2 with a value". */
const HOLDS = /^with\b/i;
/** What came in less what went out, which is the sum of no column. */
const NET = /\bnet\b/i;
/** What a sheet is made of besides its rows, and nobody adds up. */
const OF_FORM = /^(?:columns|fields|head(?:er|ing)s|sheets|tabs)$/i;
/** What is said behind a figure of what is not in it, or that it is of some only. */
const LEAVES_OUT = /^(?:except|excl(?:\.|uding)?|net of|other than|without)\b/i;
/** The rows that are none of the data. */
const NO_DATA = /\b(?:blanks?|empty|head(?:er|ing)s?|notes?|titles?|(?:sub)?totals?)\b/i;
const OF_SOME = /^(?:at|by|for|from|in|of|on|under)\b ?/i;
/** Words for some of the rows of a sheet. */
const SOME_OF =
  /^(?:added|changed|extra|header|invalid|new|other|remaining|removed|unchanged|updated|valid)\b/i;
/** A line on all the figures: "Values are in USD", "Everything in thousands". */
const OF_FIGURES = /\b(?:all|everything|numbers|values?)\b/i;

const SENTENCE = /[.!?]$/;
/** Whether words before a figure are part of a sentence, and no name of anything. */
const isSentence = (words: string): boolean =>
  words.split(' ').length > 8 || /^\p{Ll}+ \S+ /u.test(words);

/** A name without what a sentence or a title has around it. */
const nameOf = (text: string): string => formsOf(text).at(-1) ?? '';
/** What was worked out for a key before, or now for the first time. */
function remembered<T>(known: Map<string, T>, key: string, find: () => T): T {
  const before = known.get(key);
  if (before !== undefined) return before;
  const found = find();
  known.set(key, found);
  return found;
}
/** Whose figures some parts of a line speak of, each once and in their order. */
const sidesIn = (parts: readonly Part[]): Side[] => [
  ...new Set(parts.flatMap(({ side }) => side ?? [])),
];
/** The words of some parts, and of a title or a cell. */
const namesOf = (parts: readonly Part[]): string[] =>
  parts.flatMap(({ words }) => (words === '' ? [] : [words]));
const namesIn = (text: string): string[] => namesOf(partsOf(text));
const isWithFigure = ({ figure }: Part): boolean => figure !== null;

/** The figures of a line of words, each with its own words, and the names behind the last of them. */
function figuresIn(parts: readonly Part[]): { figures: Figure[]; rest: string[] } {
  const figures: Figure[] = [];
  let label: Part[] = [];
  parts.forEach((part, i) => {
    // What stands in brackets behind a figure is said of that one.
    if (part.isAside && label.length === 0 && i > 0) return;
    label.push(part);
    const { figure, words, joint, isBefore, isInside, isOfTwo } = part;
    if (figure === null) return;
    const end = parts.findIndex(({ isAside }, at) => at > i && !isAside);
    const asides = parts.slice(i + 1, end < 0 ? undefined : end);
    const sides = sidesIn(label.slice(0, -1));
    const [first, second] = sides;
    const names = namesOf(label);
    // "Everything ties: Holdings 54 rows"
    while (figures.length === 0 && names.length > 1 && isVerdictOver(names[0] ?? '')) names.shift();
    figures.push({
      figure,
      names,
      beside: words,
      side:
        part.side ??
        (second === undefined ? first : undefined) ??
        asides.find((aside) => aside.side !== null && aside.words === '')?.side ??
        null,
      sides,
      joint: label[0]?.joint ?? null,
      isInCell: joint === 'comma' && words === '',
      isBefore,
      isInside,
      isOfTwo,
      asides: namesOf(asides),
    });
    label = [];
  });
  return { figures, rest: figures.length === 0 ? [] : namesOf(label) };
}
const ENTRY_NAMES = new Set(
  [
    ...READ_KINDS.map((kind) => BOOK_KIND_SPECS[kind].plural),
    ...LATER_SHEETS.map(({ name }) => name),
  ].map(normalizeName),
);

/** The day that some words name and nothing else, or null. */
function dayOf(text: string): Day | null {
  const only = onlyDay(text);
  return only === null ? null : { text: text.trim(), day: only.day, isYear: only.isYear };
}

/** What one word says of the figures beside it, and whether it can be a part of a day. */
interface WordSaid extends Pick<Said, 'currency' | 'unit'> {
  isName: boolean;
  isOfDay: boolean;
}
function wordSaid(word: string): WordSaid {
  const { core, currency, unit } = readHeading(word);
  return {
    ...(currency === null ? {} : { currency }),
    ...(unit === null ? {} : { unit }),
    isName: core !== '' || (currency === null && unit === null),
    isOfDay: /\d|quarter|qtr|half/i.test(word) || dayIn([word]) !== null,
  };
}

const UNIT_NAMES: Readonly<Record<string, string>> = {
  '1000': 'thousand',
  '1000000': 'million',
  '1000000000': 'billion',
  '100000': 'lakh',
  '10000000': 'crore',
};
/** A figure with the scale that its heading gives, unless it has one of its own. */
function scaled(figure: string, unit = ''): string {
  const name = UNIT_NAMES[unit];
  return name === undefined || (numberParts(figure)?.unit ?? null) !== null
    ? figure
    : `${figure} ${name}`;
}

/**
 * The amounts of a kind that some words name, or null when the lists do not know the words. The
 * amount before, a change of it, what is expected of it and "net" of it are known, and are none.
 */
function amountsCalled(kind: BookKind, words: string): string[] | null {
  const heading = readHeading(words);
  if (heading.flags.size > 0) return [];
  const matches = fieldsOfHeading(kind, heading);
  if (matches.length === 0) return null;
  return matches.flatMap(({ field, strength, pieced, part }) =>
    isAmountOf(kind, field) && part !== true && (pieced !== true || strength === 'strong')
      ? [field]
      : [],
  );
}
function isAmountOf(kind: BookKind, key: string | null): key is string {
  const field = key === null ? undefined : bookField(kind, key);
  return field !== undefined && isMoney(field);
}
/** Whether some words are an amount that is no column of its kind: "total value", "gain". */
function isOtherAmount(kind: BookKind, words: string): boolean {
  const heading = readHeading(words);
  const matches = fieldsOfHeading(kind, heading);
  return (
    heading.flags.size === 0 &&
    matches.length > 0 &&
    matches.every(
      ({ field, strength }) => strength === 'strong' && (field === null || isAmountOf(kind, field)),
    )
  );
}
/** The column with exactly some heading that is added up, and whether it is one of several of its field. */
function columnCalled(
  { kind, columns }: BookSheet,
  words: string,
): { field: string; isPart: boolean } | null {
  const keyOf = (heading: string): string => {
    const { core, flags } = readHeading(heading);
    return core === '' ? '' : [core, ...flags].join('|');
  };
  const key = keyOf(words);
  if (kind === null || key === '') return null;
  const own = columns.flatMap(({ field, heading }) =>
    isAmountOf(kind, field) ? [{ field, heading }] : [],
  );
  const field = own.find(({ heading }) => keyOf(heading) === key)?.field;
  if (field === undefined) return null;
  return { field, isPart: own.filter((one) => one.field === field).length > 1 };
}
/** Every way to call an amount by some words: "a total commitment of" is a commitment. */
function sumsIn(words: string): string[] {
  const forms = formsOf(words);
  const alone = [SUM_OF, ITS_SUM].flatMap((sum) => forms.map((form) => form.replace(sum, '')));
  return [...new Set([...forms, ...alone])];
}

/** What a column of a table holds: words on what a line is of, figures, or nothing for a total. */
type Role =
  | 'sheet'
  | 'measure'
  | 'side'
  | 'currency'
  | 'date'
  | 'vehicle'
  | 'type'
  | 'part'
  | 'figures'
  | 'nothing';
const ROLES: readonly (readonly [RegExp, Role])[] = [
  [/^(?:entry )?(?:sheet|tab|worksheet)(?: name)?$/i, 'sheet'],
  [/^(?:amount )?(?:column|field|measure|metric|heading)(?: name)?$/i, 'measure'],
  [/^(?:currency|ccy)$/i, 'currency'],
  [/^(?:date|as[ -]of(?: date)?|quarter(?: end)?|period(?: end)?|year)$/i, 'date'],
  [/^vehicle$/i, 'vehicle'],
  [/^(?:type|flow type|type of (?:flow|payment))$/i, 'type'],
];
/** The columns that part the payments or the values of a sheet. */
const NARROWS: ReadonlySet<Role> = new Set<Role>(['date', 'type', 'vehicle']);
/** One text for one sheet, or for what stands in the place of one. */
const nameOfAt = (at: At): string =>
  at.is === 'sheet' ? at.sheet.name : at.is === 'absent' ? at.name : at.is;
/** What is known of the columns of a table besides what they hold. */
interface ColumnsSaid {
  /** The sheet that stands over each, where sheets do. */
  over: readonly (At | null)[];
  /** Whether it counts rows, before what the other figures of a line are of. */
  isEarly: readonly boolean[];
}
const hasFigure = (cell: string): boolean => figuresOf(cell).length > 0;
/** Whether a cell says in words what something adds up to: "Commitment $21m; paid in $20m". */
function isOfSums(cell: string): boolean {
  if (isGap(cell) || isFigure(cell)) return false;
  const figures = partsOf(cell).filter(isWithFigure);
  const [one, another] = figures;
  if (another === undefined)
    return one !== undefined && !hasFigure(cell) && !isNumber(one.figure ?? '');
  // "54 rows (source: 55)" is one count, "2 rows (contributions 12m)" is more.
  return !hasFigure(cell) || figures.some(({ words }) => words !== '' && !isCount(words));
}
/** Whether a line of cells is one of words, with a stroke between them: "Holdings: 3 rows | Paid in: 20m". */
function isOfWords(cells: readonly string[]): boolean {
  const held = cells.filter((cell) => cell !== '');
  const isIn = held.map((cell) => partsOf(cell).some(isWithFigure));
  return (
    held.length > 1 &&
    !held.some(isFigure) &&
    isIn.slice(1).every(Boolean) &&
    held.some((cell, i) => isIn[i] === true && !hasFigure(cell))
  );
}
const roleNamed = (heading: string): Role | null =>
  ROLES.find(([pattern]) => pattern.test(heading.trim()))?.[1] ?? null;
/** Whether words can only stand over a column of a list of totals. */
const isHeading = (text: string): boolean => {
  const { sides, rest } = sidesOf(text);
  return roleNamed(text) !== null || (sides.length > 0 && rest === '') || isCount(rest);
};

/** The only sheet of a file. What it holds besides is an entry of its own, and a list goes by the sheet. */
function onlyOne([one, ...others]: readonly string[]): string | null {
  return one !== undefined && others.every((name) => isSecondOf(name, one)) ? one : null;
}

class ListReader {
  private readonly given = new Map<string, { total: BookTotalGiven; rank: number }>();
  private readonly unplaced: TotalsList['unplaced'] = [];
  private readonly elsewhere = new Set<string>();
  private readonly totals: ReadonlyMap<string, SheetTotals>;
  private readonly vehicles: readonly string[];
  /** The only sheet of the file that is read: a list that names none is of that one. */
  private readonly only: BookSheet | null;

  /** What the lines are of that name no sheet, and how deep its name stands. */
  private at: At;
  private level = 0;
  /** The currency and the scale of every figure that has none of its own. */
  private scale: Said = {};
  /** What was said with the name of the sheet, and by the titles under it, the highest first. */
  private ofSheet: Said = {};
  private overs: Over[] = [];
  /** What a line says of those that stand deeper: "Commitment: 21m" over "Source: 22m". */
  private above: Pick<Over, 'said' | 'level'> | null = null;
  /** Whether a figure stood under the last title. */
  private hasFigures = false;
  /** How deep a title over remarks stands, while the lines under it go by. */
  private remarks: number | null = null;
  /** Whether a figure stood under the name of the sheet, and whether "Total rows" is of all of them. */
  private isBegun = false;
  private isTotalOfAll: boolean | null = null;
  /** The columns of a table that nothing says the meaning of. */
  private readonly unknownColumns = new Set<string>();
  /** What words were found to mean: a list says the same ones on many of its lines. */
  private readonly wordsSaid = new Map<string, WordSaid>();
  private readonly sheetsNamed = new Map<string, SheetNamed>();
  private readonly phrases = new Map<string, Meaning | null>();

  constructor(
    private readonly of: ControlTotals,
    /** What a type of payment is called on record. */
    private readonly typeName: (type: string) => string,
    /** What the list calls the only sheet of the file. */
    private readonly alias = '',
  ) {
    this.totals = new Map(of.of().map((one) => [one.sheet, one]));
    const only = onlyOne([...this.totals.keys()]);
    this.only = of.file.sheets.find(({ name }) => name === only) ?? null;
    this.at = this.start();
    this.vehicles = of
      .of('vehicle')
      .flatMap(({ vehicle, groups }) => [
        ...(vehicle === null ? [] : [vehicle]),
        ...groups.map(({ value }) => value),
      ]);
  }

  /** What the titles say of a line under them. */
  private get under(): Said {
    return this.overs.reduce<Said>((all, { said }) => ({ ...all, ...said }), {});
  }

  /** The sheet of lines that no title is over. */
  private start(): At {
    return this.only === null ? UNSAID : { is: 'sheet', sheet: this.only };
  }

  read(text: string): TotalsList {
    const blocks = blocksOf(text);
    blocks.forEach((block, i) => {
      if ('lines' in block) {
        this.table(block);
        return;
      }
      if (isOnRows(block.text)) return;
      const parts = partsOf(block.text);
      if (parts.some(isWithFigure)) this.words(block, parts);
      else this.title(block, parts, blocks[i + 1]);
    });
    const isHere = (name: string): boolean => this.of.file.sheets.some((one) => one.name === name);
    const names = [...this.elsewhere];
    return {
      given: [...this.given.values()].map(({ total }) => total),
      unplaced: this.unplaced,
      elsewhere: names.filter((name) => !isHere(name)),
      unread: names.filter(isHere),
    };
  }

  private miss(line: string, ...whys: string[]): void {
    if (whys.length > 0) this.unplaced.push({ line, why: whys.join(' ') });
  }

  /* ---- What words mean ---- */

  /** Some words without the currency, the scale and the day they name: "Paid in, USD m", "Values at 30 Sep 2026". */
  private peeled(text: string): { words: string } & Pick<Said, 'currency' | 'unit' | 'day'> {
    const alone = dayOf(text);
    if (alone !== null) return { words: '', day: alone };
    const beside: Pick<Said, 'currency' | 'unit'> = {};
    const others: string[] = [];
    let isDated = false;
    for (const { word } of piecesOf(withDays(text))) {
      if (!/[\p{L}\p{Sc}\d]/u.test(word)) continue;
      const said = remembered(this.wordsSaid, word, () => wordSaid(word));
      if (said.isName) {
        others.push(word);
        isDated ||= said.isOfDay;
        continue;
      }
      if (said.currency !== undefined) beside.currency ??= said.currency;
      if (said.unit !== undefined) beside.unit ??= said.unit;
    }
    const stretch = isDated ? stretchAmong(others) : null;
    if (stretch !== null) {
      const { from, to, first, last, isOfYears } = stretch;
      const day = { day: last, isYear: isOfYears, from: first };
      return {
        words: others.filter((_word, at) => at < from || at >= to).join(' '),
        ...beside,
        day: { text: others.slice(from, to).join(' '), ...day },
      };
    }
    const named = isDated ? dayIn(others) : null;
    if (named === null) return { words: others.join(' '), ...beside };
    const { rest, period, isYear } = named;
    const day = others.filter((word) => !rest.includes(word)).join(' ');
    return { words: rest.join(' '), ...beside, day: { text: day, day: period, isYear } };
  }

  /** The sheet some words are the name of: one of the file, or one a workbook has and this file does not. */
  private sheetBy(words: string): SheetNamed {
    return remembered(this.sheetsNamed, words, () => this.sheetNamed(words));
  }

  private sheetNamed(words: string): SheetNamed {
    const names = formsOf(words);
    const keys = names.map(normalizeName).filter((key) => key !== '');
    const { sheets } = this.of.file;
    const exact = sheets.find(({ name }) => keys.includes(normalizeName(name)));
    if (exact !== undefined) return { at: this.here(exact), isExact: true };
    const name = nameOf(words);
    const kind = kindOfWholeName(name);
    const isOnly = keys.includes(this.alias) || (kind !== null && kind === this.only?.kind);
    if (this.only !== null && isOnly) return { at: { is: 'sheet', sheet: this.only } };
    const called = headingKey(name);
    const [same, another] = sheets.filter((sheet) => headingKey(sheet.name) === called);
    if (same !== undefined && another === undefined) return { at: this.here(same) };
    const isEntry = keys.some((key) => ENTRY_NAMES.has(key));
    if (kind === null && !isEntry) return null;
    return { at: { is: 'absent', name }, ...(isEntry ? { isExact: true as const } : {}) };
  }

  /** A sheet of the file; one that nothing is read from is as good as not there. */
  private here(sheet: BookSheet): At {
    return this.totals.has(sheet.name)
      ? { is: 'sheet', sheet }
      : { is: 'absent', name: sheet.name };
  }

  /** Whether some words are the name of a sheet of the file, letter by letter. */
  private isSheet(words: string): boolean {
    const key = normalizeName(words);
    return this.of.file.sheets.some(({ name }) => normalizeName(name) === key);
  }

  private vehicleBy(words: string): string | null {
    const keys = formsOf(words).map(normalizeName);
    return this.vehicles.find((name) => name !== '' && keys.includes(normalizeName(name))) ?? null;
  }

  /** What a sheet calls an amount that some words name, or null when it has none of that name. */
  private amountIn(at: At, words: string): string | null {
    if (at.is === 'sheet') return this.measureOf(at.sheet, words)?.called ?? null;
    const kind = at.is === 'absent' ? kindOfWholeName(nameOf(at.name)) : null;
    if (kind === null) return null;
    const called = sumsIn(words).find((form) => amountsCalled(kind, form) !== null);
    return called !== undefined && (amountsCalled(kind, called) ?? []).length > 0 ? called : null;
  }

  /** What a sheet and an amount of it say together: "Holdings commitment", "Rows in Values". */
  private apart(words: string): Meaning | null {
    const all = words.split(' ');
    const both = (name: string, rest: string): Meaning | null => {
      const named = this.sheetBy(name);
      if (named?.at === undefined) return null;
      if (formsOf(rest).some(isCount)) return { ...named, measure: ROW_COUNT };
      const type = this.typeBy(named.at, rest);
      if (type !== null) return { ...named, type };
      const measure = this.amountIn(named.at, rest);
      if (measure !== null) return { ...named, measure };
      return isGeneral(rest) || isAll(rest) ? named : null;
    };
    const cut = (from: number, to?: number): string => all.slice(from, to).join(' ');
    const places = all.map((_word, at) => at);
    const cuts = [
      ...places.slice(1).map((at) => both(cut(0, all.length - at), cut(all.length - at))),
      ...places
        .slice(1, -1)
        .filter((at) => OF_SHEET.has(all[at]?.toLowerCase() ?? ''))
        .map((at) => both(cut(at + 1), cut(0, at))),
    ].flatMap((said) => said ?? []);
    // "Commitment total for Holdings" is of the sheet that is here, and of none called "Commitment".
    const isWhole = ({ at, measure, type }: Meaning): boolean =>
      at?.is === 'sheet' && (measure ?? type) !== undefined;
    return cuts.find(isWhole) ?? cuts[0] ?? null;
  }

  /**
   * What a few words mean to a sheet, or null when nothing here knows them. Beside a figure they
   * are a type of its payments or an amount before they are the name of another sheet; in a title
   * and in a list of the rows of each sheet it is the other way about.
   */
  private phrase(text: string, at: At, by: 'title' | 'rows' | 'amounts'): Meaning | null {
    if (isLong(text)) return isRemark(text) ? { isRemark: true } : null;
    const of = at.is === 'sheet' ? at.sheet.name : at.is === 'absent' ? at.name : '';
    return remembered(this.phrases, [by, at.is, of, text].join('\n'), () =>
      this.phraseIn(text, at, by),
    );
  }

  private phraseIn(text: string, at: At, by: 'title' | 'rows' | 'amounts'): Meaning | null {
    // The name of a sheet or of a vehicle can have a year in it, or a currency.
    const isNamed = this.isSheet(text) || this.vehicleBy(text) !== null;
    const { words, ...own } = isNamed ? { words: text } : this.peeled(text);
    if (words === '') return own;
    if (formsOf(words).some(isCount)) return { ...own, measure: ROW_COUNT };
    if (OF_FORM.test(words)) return { isRemark: true };
    if (isAround(words)) return own;
    const counted = NUMBER_OF.exec(words)?.[1];
    if (counted !== undefined)
      return { ...own, ...(this.countOf(counted, at, by) ?? { isRemark: true }) };
    const named = this.sheetBy(words);
    const isColumn =
      at.is === 'sheet' &&
      at.sheet.columns.some(({ heading }) => normalizeName(heading) === normalizeName(words));
    const isName = named?.isExact === true && (by === 'title' || !isColumn);
    if (!isName && (isColumn || !isRemark(words))) {
      const type = this.typeBy(at, words);
      if (type !== null) return { ...own, type };
      // "Contributions and distributions" are two of the types, and not all there are.
      const [half, ...halves] = isColumn ? [] : words.split(/ (?:and|plus|&) /i);
      const isType = (one = ''): boolean => this.typeBy(at, one) !== null;
      if (halves.length > 0 && isType(half) && halves.every(isType)) return null;
      const measure = named !== null && by === 'rows' ? null : this.amountIn(at, words);
      if (measure !== null) return { ...own, measure };
    }
    if (named !== null) return { ...own, ...named };
    if (isAll(words)) return { ...own, isAll: true };
    const both = this.apart(words);
    if (both !== null) return { ...own, ...both };
    const vehicle = this.vehicleBy(words);
    if (vehicle !== null) return { ...own, vehicle };
    if (isRemark(text)) return { isRemark: true };
    // An amount that the lists know and the sheet has none of is given back by its name.
    const kind = at.is === 'sheet' ? at.sheet.kind : null;
    if (kind === null) return null;
    const isNet = countedBy(kind).type !== undefined && NET.test(words);
    const isOther = isNet || sumsIn(words).some((form) => isOtherAmount(kind, form));
    return isOther ? { ...own, measure: nameOf(words) } : null;
  }

  /** The rows that a noun stands for, or null for things that a sheet has no rows of its own for. */
  private countOf(noun: string, at: At, by: 'title' | 'rows' | 'amounts'): Meaning | null {
    if (at.is === 'sheet' && this.isRowOf(at.sheet, noun)) return { measure: ROW_COUNT };
    const type = this.typeBy(at, noun);
    if (type !== null) return { type, measure: ROW_COUNT };
    const named = at.is === 'sheet' && by === 'amounts' ? null : this.sheetBy(noun);
    return named === null ? null : { ...named, measure: ROW_COUNT };
  }

  /** Whether a noun is what a row of a sheet is: "holdings", or "payments" where they have types. */
  private isRowOf({ name, kind }: BookSheet, noun: string): boolean {
    if (kind === null) return false;
    const forms = formsOf(noun);
    return (
      forms.some((form) => normalizeName(form) === normalizeName(name)) ||
      forms.some((form) => kindOfWholeName(form) === kind) ||
      (countedBy(kind).type !== undefined && forms.some((form) => /^payments?$/i.test(form)))
    );
  }

  /**
   * What several words say together, each understood in the sheet that one of them names. A name
   * that is a sheet's only by what it holds, "NAV", is one beside a figure only with what is added
   * up of it.
   */
  private label(all: readonly string[], at: At, by: 'title' | 'rows' | 'amounts'): Label {
    if (all.some((name) => isLong(name) && !isRemark(name)))
      return { meaning: {}, unknown: [...all] };
    const names = all.flatMap((name) => this.rowsApart(name, at, by));
    const said = this.together(names, at, by);
    const { at: named, isExact, measure = said.meaning.type } = said.meaning;
    const isNoSheet =
      named !== undefined && named.is !== 'all' && isExact !== true && measure === undefined;
    return isNoSheet && by === 'amounts' ? { meaning: {}, unknown: [names.join(', ')] } : said;
  }

  /** "Fund terms rows" in two: a name that nothing here knows, and that its rows are counted. */
  private rowsApart(name: string, at: At, by: 'title' | 'rows' | 'amounts'): string[] {
    const words = name.split(' ');
    const [before, last = ''] = [words.slice(0, -1).join(' '), words.at(-1)];
    if (before === '' || !isCount(last) || this.phrase(name, at, by) !== null) return [name];
    // "Holdings new" is no sheet: it is a part of one.
    const isPart = words.some(
      (_word, i) => this.sheetBy(words.slice(0, i).join(' '))?.at?.is === 'sheet',
    );
    return isPart ? [name] : [before, last];
  }

  private together(names: readonly string[], at: At, by: 'title' | 'rows' | 'amounts'): Label {
    const own = names.map((name) => this.phrase(name, at, by));
    // A sheet called "Q3 2026" is no day of another one.
    const titled = names.length < 2 ? -1 : names.findIndex((name) => this.isSheet(name));
    const ofSheet = titled < 0 ? null : this.reading(names, titled, own[titled] ?? {}, at, by);
    if (ofSheet?.unknown.length === 0) return ofSheet;
    // "Contributions, distributions" are two things, and no name of one.
    const things = new Set(own.flatMap((said) => this.thingOf(said, at) ?? []));
    const together = things.size > 1 ? null : this.phrase(names.join(' '), at, by);
    if (together !== null && (names.length === 1 || together.isRemark !== true))
      return { meaning: together, unknown: [] };
    if (names.length === 1) return { meaning: {}, unknown: [...names] };
    const sheets = names.map((name) => this.sheetBy(this.peeled(name).words));
    const exact = own.findIndex((said) => said?.at !== undefined && said.isExact === true);
    const called = own.findIndex((said) => said?.at !== undefined);
    const other = sheets.findIndex((named) => named !== null);
    const readings = (exact >= 0 ? [exact] : [-1, called, other]).map((i) =>
      this.reading(names, i, i < 0 ? {} : (own[i] ?? sheets[i] ?? {}), at, by),
    );
    const [first] = readings;
    return (
      readings.find(({ unknown }) => unknown.length === 0) ?? first ?? { meaning: {}, unknown: [] }
    );
  }

  /** The type of payment or the amount that some words were found to mean, however they call it. */
  private thingOf(said: Meaning | null, at: At): string | null {
    if (said?.type !== undefined) return said.type;
    const { measure } = said ?? {};
    if (!isAmountNamed(measure) || measure === undefined || at.is !== 'sheet') return null;
    return this.measureOf(at.sheet, measure)?.measure ?? null;
  }

  /** The words of a label when the one at a place names the sheet, or none of them does. */
  private reading(
    names: readonly string[],
    place: number,
    sheet: Meaning,
    from: At,
    by: 'title' | 'rows' | 'amounts',
  ): Label {
    let meaning: Meaning = place < 0 ? {} : sheet;
    const at = meaning.at ?? from;
    const unknown: string[] = [];
    names.forEach((name, i) => {
      if (i === place) return;
      const said = this.phrase(name, at, by === 'rows' ? 'amounts' : by);
      const isOther = said?.at !== undefined && at.is !== 'absent';
      const isSecond = (['measure', 'type', 'vehicle', 'day'] as const).some(
        (key) => said?.[key] !== undefined && meaning[key] !== undefined,
      );
      if (said?.isRemark === true) meaning = { ...meaning, isRemark: true };
      else if (said === null ? !isGeneral(name) && at.is !== 'absent' : isOther || isSecond)
        unknown.push(name);
      else if (said !== null) meaning = { ...meaning, ...saidBy(said) };
    });
    return { meaning, unknown };
  }

  /* ---- Titles ---- */

  /** The lines that follow are of a sheet, or of what stands in the place of one. */
  private goTo(at: At, level: number, { measure, ...said }: Said = {}): void {
    this.at = at;
    this.level = level;
    this.ofSheet = said;
    this.overs = measure === undefined ? [] : [{ said: { measure }, level, isOverEqual: true }];
    this.hasFigures = false;
    this.isBegun = false;
    this.isTotalOfAll = null;
  }

  /**
   * What a title says holds for the lines under it. So does what one as deep as itself said before
   * it, "Contributions" over "Rows", until another says the same sort of thing.
   */
  private putOver(said: Said, level: number): void {
    const keys = Object.keys(said);
    const beside = this.overs.filter((one) => one.level === level);
    const same = beside.findIndex((one) => keys.some((key) => key in one.said));
    const isNested = same < 0 && keys.length > 0 && !this.hasFigures;
    this.overs = [
      ...this.overs.filter((one) => one.level < level),
      ...(isNested ? beside : beside.slice(0, Math.max(same, 0))),
      { said, level, isOverEqual: true },
    ];
    this.hasFigures = false;
    this.isTotalOfAll = null;
  }

  /** A line with a figure ends what is said of deeper lines only. */
  private endTitles(level: number): void {
    this.overs = this.overs
      .filter((one) => one.level < level || (one.level === level && one.isOverEqual))
      .map((one) => ({ ...one, isOverEqual: one.level === level }));
    if (this.above !== null && this.above.level >= level) this.above = null;
    this.hasFigures = true;
  }

  /** Words without a figure: what the next lines are of, or nothing to do with a total. */
  private title({ text, level }: Line, parts: readonly Part[], next: Block | undefined): void {
    if (this.remarks !== null && level > this.remarks) return;
    const isOnFigures = isGeneral(text) || OF_FIGURES.test(text);
    if (SENTENCE.test(text) && !isOnFigures) return;
    const names = namesOf(parts);
    const sides = sidesIn(parts);
    const [side = null] = sides;
    const { meaning, unknown } =
      names.length === 0 || isOfBoth(names.join(', '))
        ? { meaning: {}, unknown: [] }
        : this.label(names, this.at, 'title');
    if (meaning.at === undefined && isOnFigures) {
      const { currency, unit } = readHeading(text);
      if (currency !== null) this.scale = { ...this.scale, currency };
      if (unit !== null) this.scale = { ...this.scale, unit };
    }
    if (SENTENCE.test(text)) return;
    this.remarks = null;
    this.above = null;
    if (isOverRemarks(text) && meaning.at === undefined) {
      this.remarks = level;
      return;
    }
    const isMarked = level <= BOLD;
    if (unknown.length === 0) {
      const { at } = meaning;
      const said = saidBy(meaning);
      if (meaning.isRemark === true && at === undefined) return;
      if (at !== undefined) this.goTo(at, level, said);
      else if (meaning.isAll === true && level <= this.level && this.only === null)
        this.goTo(ALL, level);
      else {
        // A heading beside the one of a sheet begins another part of the list.
        if (isMarked && level <= this.level) this.goTo(this.start(), level);
        const isPair = sides.length > 1 ? { isPair: true as const } : {};
        this.putOver({ ...said, ...(side === null ? {} : { side, ...isPair }) }, level);
      }
      return;
    }
    if (isGeneral(text)) {
      if (level <= this.level) this.goTo(this.start(), level);
      // "Source   Workbook" over two columns of a list in words says which comes first.
      this.putOver(side === null || sides.length < 2 ? {} : { side, isPair: true }, level);
      return;
    }
    const isOver = next !== undefined && ('lines' in next || next.level > level);
    const isName =
      side === null && text.split(' ').length <= 4 && /^[\p{Lu}\d]/u.test(text) && level > BOLD;
    if (isMarked || (isName && (isOver || level === BOLD + 1)))
      this.goTo({ is: 'absent', name: names.join(', ') }, level);
  }

  /* ---- A line of words ---- */

  /**
   * What something adds up to, with or without its sheet: "Holdings: 54 rows, paid in 412m
   * (source: 410m)". Words that nothing here knows leave the figures after them without a place;
   * behind a figure that has one they are a remark on it.
   */
  private words(line: Line, parts: readonly Part[]): void {
    const { text, level } = line;
    if (this.remarks !== null && level > this.remarks) return;
    this.remarks = null;
    this.endTitles(level);
    const { figures, rest } = figuresIn(parts);
    // A line that names a side says it of its own figures, whatever the title says.
    const isBySide = figures.some(({ side, sides }) => side !== null || sides.length > 0);
    const over: Said = {
      ...this.ofSheet,
      ...(isBySide ? withoutSide(this.under) : this.under),
      ...this.above?.said,
      ...this.besides(rest, this.at),
    };
    const words: Words = {
      ...line,
      at: this.at,
      over,
      now: over,
      lead: over.measure,
      found: [],
      named: [],
      isLost: false,
      isOwed: false,
      sheets: 0,
      isOfNouns: figures.every(
        (one) => one.isBefore && one.names.length === 1 && isNumber(one.figure),
      ),
      whys: new Set(),
    };
    const { found } = words;
    for (const figure of figures) {
      const [first, second] = figure.sides;
      if (first !== undefined && (found.length === 0 || words.over.side !== undefined))
        words.over = {
          ...words.over,
          side: first,
          ...(second === undefined ? {} : { isPair: true }),
        };
      if (figure.names.length === 0) this.nameless(words, figure);
      else if (!this.called(words, figure, figures)) break;
    }
    this.settle(words);
    this.miss(text, ...new Set([...words.whys, ...this.placeAll(found, RANK.words)]));
    this.isBegun ||= found.length > 0;
    // A line of one thing stands over deeper ones that say more of it.
    const [one, another] = words.named.length > 0 || words.sheets > 0 ? words.named : found;
    if (this.above !== null || one === undefined || another !== undefined) return;
    this.above = { said: withoutSide(one.said), level };
  }

  /**
   * A figure with words of its own. Gives back false when nothing here knows those of the first
   * one: the line is then about something else.
   */
  private called(line: Words, figure: Figure, figures: readonly Figure[]): boolean {
    const { found, level } = line;
    const { beside, joint } = figure;
    const names = this.countedNames(line, figure);
    if (names === null) {
      line.isLost = true;
      return true;
    }
    const isCounted = formsOf(this.peeled(names.at(-1) ?? '').words).some(isCount);
    const { meaning, unknown, isMadeOf } = this.labelOf(names, isCounted, line, figure.figure);
    const counts = (found.length === 0 ? meaning.measure : line.lead) ?? line.lead;
    const isNewSheet =
      counts === ROW_COUNT && meaning.at === undefined && this.isSheetName(unknown, level);
    line.isLost = meaning.isRemark === true || (unknown.length > 0 && !isNewSheet);
    if (line.isLost) {
      if (found.length > 0) return true;
      const isNone = figures.every((one) => isZero(one.figure));
      if (meaning.isRemark !== true && !isNone) this.unknown(line, unknown, meaning, beside);
      return false;
    }
    const sheet: At | undefined = isNewSheet
      ? { is: 'absent', name: unknown[0] ?? '' }
      : meaning.at;
    const isTotal = sheet === undefined && isOfAll(names[0] ?? '');
    if (isTotal && this.isOfAllSheets(line, meaning.isAll === true)) {
      line.whys.add(OF_ALL_SHEETS);
      return false;
    }
    const said = saidBy(meaning);
    if (sheet !== undefined) this.goToSheet(line, sheet, said, names);
    // What stands before its last name is said of the figures after it too: "2021: contributions
    // 12m, distributions 3m".
    if (names.length > 1)
      line.over = {
        ...line.over,
        ...saidBy(this.label(names.slice(0, -1), line.at, 'amounts').meaning),
      };
    if (isAmountNamed(said.measure) || PARTS.some((key) => said[key] !== undefined)) {
      line.now = { ...line.over, ...this.goesOn(line, said), ...said };
      const isFirst =
        found.length === 0 ? names.length === 1 : found.some((one) => isOfRows(one.said));
      line.named.push({
        said: withoutCount(line.now),
        joint,
        isHead: line.named.length === 0 && (isFirst || beside === '' || isCounted),
        hasAmount: false,
        hasCount: isMadeOf,
        behind: [],
      });
      line.isOwed = isMadeOf;
      if (!isMadeOf) this.figure(line, figure);
      return true;
    }
    const last = line.named.at(-1);
    const of = { ...line.over, ...last?.said };
    // "Rows: contributions 1, distributions 2, total 3": a total is of what is added up there.
    const isTotalOf = of.measure !== undefined && isAll(said.measure ?? '');
    line.now = { ...of, ...said, ...(isTotalOf ? { measure: of.measure } : {}) };
    const isBeyond = last !== undefined && isBehind(last, line.now, figure);
    // "3 rows, paid in 12m (source: 4 rows, paid in 13m)" counts the same rows for the other side.
    const rows = { ...of, measure: ROW_COUNT };
    if (isOfRows(said) && figure.side !== null && found.some((one) => isOne(one, line.at, rows))) {
      line.now = rows;
      this.figure(line, figure);
      return true;
    }
    // How many rows an amount is made of is no count of the sheet: "Value: 24m (2 rows)".
    if (isMadeOf || (isOfRows(said) && !isBeyond && isAmountNamed(of.measure))) {
      line.now = isMadeOf ? line.now : of;
      line.isOwed = last === undefined ? found.every((one) => isOfRows(one.said)) : !last.hasAmount;
      if (last !== undefined) last.hasCount = true;
    } else this.figure(line, figure, { isNew: isBeyond, isBehind: isBeyond });
    return true;
  }

  /**
   * The names of a figure, where it counts something so that they say what: "3 holdings" are rows of
   * a sheet of them, "1 contribution" is one of that type. Null when it counts what the sheet has no
   * rows of its own for, "2 vehicles": the line goes on without it.
   */
  private countedNames(line: Words, figure: Figure): string[] | null {
    const { names, beside, isBefore, isInside } = figure;
    if (!isNumber(figure.figure)) return names;
    const isOne = readTotal(figure.figure)?.value === '1';
    const isNoun = isBefore && (isOne || PLURAL.test(beside) || HOLDS.test(beside));
    const noun = NUMBER_OF.exec(names.at(-1) ?? '')?.[1] ?? (isNoun ? beside : null);
    if (noun !== null) return this.nounNames(line, names.slice(0, -1), noun);
    if (!isInside) return names;
    // "2 rows (contributions 1, distributions 1)", "Contributions (1): 12m"
    const before = line.found.at(-1);
    const isOfCount = before !== undefined && isOfRows(before.said);
    const meaning: Meaning =
      beside === '' || isOfCount
        ? this.label(names, line.at, 'amounts').meaning
        : { measure: beside };
    const isOfRowsOnly =
      meaning.measure === undefined &&
      (meaning.type !== undefined || (beside === '' && meaning.at !== undefined));
    return isOfRowsOnly ? [...names, ROW_COUNT] : names;
  }

  /** The names of a figure before a noun, with what stood before it in the line. */
  private nounNames(line: Words, before: string[], noun: string): string[] | null {
    const { words, day } = this.peeled(noun);
    const all = [...before, noun];
    if (words === '' || formsOf(words).some(isCount)) return all;
    const said: Label =
      before.length === 0 ? { meaning: {}, unknown: [] } : this.label(before, line.at, 'amounts');
    const { at = line.at, measure } = said.meaning;
    const rows = measure === ROW_COUNT ? [] : [ROW_COUNT];
    const isUnder =
      said.meaning.at !== undefined ||
      (line.sheets > 0 && !line.isOfNouns) ||
      this.only !== null ||
      (this.level > 0 && line.level > this.level);
    const named = this.sheetBy(words);
    // "3 holdings, 2 cash flows": a line that is of no sheet yet names them so.
    if (named !== null && (!isUnder || at.is === 'unsaid')) return [...all, ...rows];
    if (at.is === 'absent') return [...before, ...rows];
    if (at.is === 'sheet') {
      if (this.isRowOf(at.sheet, words))
        return [...before, ...(day === undefined ? [] : [day.text]), ...rows];
      if (this.typeBy(at, words) !== null) return [...all, ...rows];
      // "3 commitments": how many rows have that amount.
      const amount = this.amountIn(at, words);
      if (amount !== null) return [...before, amount, ...rows];
    }
    // A noun is a word or two. More than that says something of what follows.
    if (named === null && words.split(' ').length > 2) return all;
    if (said.unknown.length > 0) return all;
    if (said.meaning.at !== undefined) this.goToSheet(line, at, saidBy(said.meaning), before);
    line.over = { ...line.over, ...withoutCount(saidBy(said.meaning)) };
    return null;
  }

  /** What some words beside a figure say it is of: a day, a type, a vehicle or a currency. */
  private besides(names: readonly string[], at: At): Said {
    const all: Said = {};
    for (const name of names) {
      const said = isLong(name) ? null : this.phrase(name, at, 'amounts');
      if (said === null || said.at !== undefined || said.isRemark === true) continue;
      for (const key of PARTS)
        if (said[key] !== undefined) Object.assign(all, { [key]: said[key] });
    }
    return all;
  }

  /**
   * A figure without words of its own: the other side of the total before it, the amount behind a
   * count, or the same in another currency. When nothing says it, the total before it is unclear
   * too.
   */
  private nameless(line: Words, figure: Figure): void {
    if (line.isLost) return;
    const { side } = line.over;
    if (side !== undefined) line.now = { ...line.now, side };
    const before = line.found.at(-1);
    const { joint } = figure;
    const isAfterRows = before !== undefined && isOfRows(before.said);
    // Money is no other count: "1 row (12m)".
    const { currency: paid = null, unit = null } = numberParts(figure.figure) ?? {};
    const isMoney = isAfterRows && (paid !== null || unit !== null);
    const isPair =
      !isMoney &&
      (figure.side !== null ||
        joint === 'pair' ||
        (joint === 'dash' && !isAfterRows) ||
        (joint === 'comma' && before?.isInCell === true) ||
        line.now.isPair === true);
    if (before === undefined || line.isOwed || isPair) {
      line.isOwed = false;
      this.figure(line, figure);
      return;
    }
    if (isAfterRows && figure.isInside && isOfCurrency(figure.figure)) {
      line.whys.add(OF_CURRENCY);
      return;
    }
    if (isAfterRows) {
      line.now = { ...line.now, measure: AMOUNT };
      this.figure(line, figure, {
        isNew: true,
        isBehind: line.named.at(-1)?.hasAmount === true,
      });
      return;
    }
    const currency = numberParts(figure.figure)?.currency ?? null;
    if (currency === null || currency === before.said.currency) before.why = TWO_FIGURES;
    else {
      line.now = { ...line.now, currency };
      this.figure(line, figure, { isNew: true });
    }
  }

  /** Keeps a figure with what is said of it, and with what the line named last. */
  private figure(
    line: Words,
    { figure, side, joint, isInCell, isBefore, isOfTwo, asides }: Figure,
    { isNew = false, isBehind = false } = {},
  ): void {
    const { at, now, found, named } = line;
    const beside = this.besides(asides, at);
    const total = this.add(found, at, { ...now, ...beside }, side, figure, isNew);
    total.isInCell ??= isInCell;
    if (isOfTwo) total.why = TWO_FIGURES;
    // "21 committed" can be that many rows.
    else if (isBefore && total.isBare && isAmountNamed(now.measure)) total.why = COUNT_OR_SUM;
    const less = asides.find((aside) => LEAVES_OUT.test(aside) && !NO_DATA.test(aside));
    if (less !== undefined) total.why = ofPart(less);
    const last = named.at(-1);
    if (last === undefined) return;
    if (isBehind) last.behind.push({ total, joint, currency: beside.currency ?? null });
    else if (last.behind.every((one) => one.total !== total)) {
      if (isOfRows(now)) last.hasCount = true;
      else last.hasAmount = true;
    }
  }

  /** What a year or a currency alone takes over from the one before: "Contributions 2021: 12m, 2024: 5m". */
  private goesOn({ named, found }: Words, said: Said): Said {
    const before = named.at(-1)?.said;
    if (before === undefined || said.measure !== undefined || said.type !== undefined) return {};
    const paid = { ...found.at(-1)?.said, ...before };
    const isAnother = (['currency', 'day', 'vehicle'] as const).some(
      (key) => said[key] !== undefined && paid[key] !== undefined,
    );
    return isAnother ? before : {};
  }

  /**
   * Whose a count or a total is that stands behind an amount and does not say it. "Contributions:
   * 12m, 1 row" counts the payments of that type, "contributions 12m, distributions 3m, 3 rows" all
   * of them, and of "Cash flows: contributions 12m, 3 rows" nobody knows.
   */
  private settle({ named, over }: Words): void {
    const others = named.slice(0, -1);
    const isCounted = (one: Named): boolean =>
      one.hasCount || one.behind.some(({ total }) => isOfRows(total.said));
    named.forEach((one, i) => {
      const isLast = i === others.length;
      const isAlone = others.length === 0;
      const isAmount = isAmountNamed(one.said.measure);
      for (const { total, joint, currency } of one.behind) {
        const isRows = isOfRows(total.said);
        const isFirst = isRows && !one.hasCount;
        // Between two names, or closer to its own than that is to the one before: "a 12m; b 3m, 2 rows".
        const isBeside = !isLast || (!isAlone && joint !== null && one.joint === null);
        if (isFirst && (isBeside || (isAlone ? one.isHead : others.every(isCounted)))) {
          if (isAmount) total.why = null;
        } else if (
          isLast &&
          (isAlone ? isFirst && isAmount : !isFirst || !others.some(isCounted))
        ) {
          total.said = ofAll(named, isRows, (isRows ? over.currency : currency) ?? '');
          // The rows of one amount in two currencies.
          if (isRows && !isAlone && isAmount && isOfOneAmount(named)) total.why = null;
        } else total.why ??= isRows ? WHICH_ROWS : TWO_FIGURES;
      }
    });
  }

  /** A line names a sheet, or another one. */
  private goToSheet(line: Words, sheet: At, said: Said, names: readonly string[]): void {
    this.settle(line);
    line.named = [];
    line.at = sheet;
    const isFirst = line.found.length === 0;
    if (isFirst && names.length > 1)
      line.lead = this.phrase(names[0] ?? '', sheet, 'amounts')?.measure ?? line.lead;
    line.over = {
      ...(isFirst ? line.over : {}),
      ...(line.lead === undefined ? {} : { measure: line.lead }),
    };
    line.sheets += 1;
    this.goToLine(sheet, line.level, said);
  }

  /**
   * What the words before a figure say. "Paid in: 1 row" says of how many rows an amount is made,
   * and is no total.
   */
  private labelOf(
    names: readonly string[],
    isCounted: boolean,
    { at, lead }: Words,
    figure: string,
  ): Label & { isMadeOf: boolean } {
    if (names.length > 1 && isCounted) {
      const of = this.label(names.slice(0, -1), at, 'amounts');
      const { measure = ROW_COUNT } = of.meaning;
      if (of.unknown.length === 0 && measure !== ROW_COUNT) return { ...of, isMadeOf: true };
    }
    // Money is no count, whatever the title counts: "Holdings: 3 rows, commitment 21m".
    const isOfCounts = lead === ROW_COUNT && isNumber(figure);
    return { ...this.label(names, at, isOfCounts ? 'rows' : 'amounts'), isMadeOf: false };
  }

  /**
   * A line names a sheet of its own: the lines after it that name none are of that one too, and in
   * its currency. A year or a type is said of that line alone.
   */
  private goToLine(at: At, level: number, said: Said): void {
    const { overs } = this;
    const { measure: _measure, type: _type, day: _day, vehicle: _vehicle, ...ofSheet } = said;
    this.goTo(at, level, ofSheet);
    this.overs = overs;
    this.hasFigures = true;
  }

  /** Whether a line of a total is of all sheets, and not of the one it stands under. */
  private isOfAllSheets({ at, level, isApart, sheets }: Words, isAlone: boolean): boolean {
    // "Values: 2 rows, 29m in total" is of the one it names.
    if (this.only !== null || sheets === 1) return false;
    if (at.is === 'unsaid') return true;
    // "Total" in a list of sheets, beside their names.
    if (isAlone && level <= this.level) return true;
    // "Total rows" in a paragraph of its own, behind the last sheet.
    this.isTotalOfAll ??= level === BOLD + 1 && isApart && this.isBegun;
    return this.isTotalOfAll;
  }

  /** Whether a name nothing here knows, with a count of rows, is a sheet the file does not have. */
  private isSheetName(unknown: readonly string[], level: number): boolean {
    const [name = '', another] = unknown;
    // Under the name of a sheet it is a part of that one: "New: 3 rows".
    const isUnder = this.level > 0 && level > this.level && this.at.is === 'sheet';
    const isName = /^[\p{Lu}\d]/u.test(name) && !isSentence(name) && !SOME_OF.test(name);
    return another === undefined && isName && !isUnder;
  }

  /** A line whose first figure is of something nothing here knows. */
  private unknown(line: Words, unknown: readonly string[], meaning: Meaning, beside: string): void {
    const [name = '', another] = unknown;
    const at = meaning.at ?? line.at;
    const isAmount = (meaning.measure ?? meaning.type) !== undefined;
    // "Commitment: 21m for the European ones"
    if (another === undefined && name === beside && isAmount && !SENTENCE.test(line.text)) {
      const part = name.replace(OF_SOME, '');
      if (part !== name && !isRemark(name)) this.miss(line.text, ofPart(part));
      return;
    }
    // "We have 412m invested": some sheet of the file has that.
    const isOfSome =
      another === undefined &&
      name === beside &&
      at.is === 'unsaid' &&
      !SENTENCE.test(line.text) &&
      this.of.file.sheets.some((sheet) => {
        const own: At = { is: 'sheet', sheet };
        return this.typeBy(own, name) !== null || this.amountIn(own, name) !== null;
      });
    if (isOfSome) this.miss(line.text, NO_SHEET);
    // Words beside the figure itself, or a whole sentence before it, explain something.
    if (another !== undefined || name === beside || isSentence(name) || isRemark(name)) return;
    if (at.is === 'absent') return;
    const { measure, type } = { ...line.over, ...meaning };
    if (at.is !== 'sheet') this.miss(line.text, NO_SHEET);
    else if (measure !== undefined || type !== undefined) this.miss(line.text, ofPart(name));
    else this.miss(line.text, `The sheet "${at.sheet.name}" has no amounts called "${name}".`);
  }

  /** One more figure of a line: the other side of a total it has already, or one of its own. */
  private add(
    found: Found[],
    at: At,
    said: Said,
    side: Side | null,
    figure: string,
    isNew = false,
  ): Found {
    const { scale } = this;
    const currency =
      numberParts(figure)?.currency ??
      said.currency ??
      (isOfRows(said) ? undefined : scale.currency);
    let total = isNew ? undefined : found.findLast((one) => isOne(one, at, said, currency));
    if (total === undefined) {
      total = { at, said, given: { source: '', workbook: '' }, assumed: null, isBare: false };
      found.push(total);
    }
    const unit = said.unit ?? scale.unit;
    total.isBare ||=
      isNumber(figure) && !isZero(figure) && said.currency === undefined && unit === undefined;
    if (currency !== undefined) total.said = { ...total.said, currency };
    const both = total.given;
    const first = said.side ?? 'workbook';
    const whose = side ?? (both[first] === '' ? first : OTHER[first]);
    // "3 (source: 4)" in a list of the source: the first is not the source's after all.
    if (total.assumed === whose && both[OTHER[whose]] === '') {
      both[OTHER[whose]] = both[whose];
      both[whose] = '';
    }
    if (both[whose] === '') {
      both[whose] = isOfRows(said) ? figure : scaled(figure, unit);
      total.assumed = side === null ? whose : null;
    }
    return total;
  }

  /* ---- Tables ---- */

  private table({ lines }: Table): void {
    this.above = null;
    this.hasFigures = true;
    const isRuled = lines.some(({ isHead }) => isHead);
    const first = lines.findIndex(({ cells }) => cells.some(hasFigure));
    const isHead = ({ cells, isHead: ruled }: Table['lines'][number], i: number): boolean => {
      if (isRuled) return ruled;
      if (cells.some(hasFigure) || isOfWords(cells)) return false;
      const isOver = cells.filter(isHeading).length;
      // Without a rule the line over the first figures is one, unless it is a line of the list.
      if (i === first - 1)
        return (
          isOver > 0 ||
          cells.every((cell) => cell === '' || (!isGap(cell) && this.peeled(cell).words !== ''))
        );
      return isOver > 1;
    };
    let heads: readonly string[] | null = null;
    let under: string[][] = [];
    const bareLine = (cells: readonly string[]): void => {
      const text = cells.filter((cell) => cell !== '').join('; ');
      if (isOfWords(cells)) this.words({ text, level: BOLD + 1, isApart: false }, partsOf(text));
      else if (this.remarks === null) this.bareLine(cells);
    };
    const end = (): void => {
      if (heads !== null) this.columns(heads, under);
      else under.forEach(bareLine);
      under = [];
    };
    lines.forEach((line, i) => {
      if (isHead(line, i)) {
        end();
        heads = line.cells;
      } else under.push(line.cells);
    });
    end();
  }

  /** Lines of cells under their headings. */
  private columns(heads: readonly string[], lines: readonly string[][]): void {
    const cellsOf = (i: number): string[] => lines.map((cells) => cells[i] ?? '');
    const holds = heads.map((_head, i) => cellsOf(i).some(hasFigure));
    const named = heads.map(roleNamed);
    const isFigures = heads.map(
      (head, i) =>
        (holds[i] === true || sidesOf(head).sides.length > 0) &&
        (named[i] === null || named[i] === 'measure'),
    );
    const isSums = heads.map((head, i) => {
      const held = cellsOf(i).filter((cell) => !isGap(cell));
      const isNone = named[i] !== null || isRemark(head);
      return !isNone && held.length > 0 && held.filter(isOfSums).length * 2 > held.length;
    });
    if (isSums.includes(true)) {
      this.inWords(heads, lines, isSums);
      return;
    }
    const [begin, end] = [isFigures.indexOf(true), isFigures.lastIndexOf(true)];
    if (begin < 0) return;
    let at = this.at;
    for (const head of heads.slice(0, begin)) {
      const sheet = this.sheetBy(this.peeled(head).words);
      if (sheet?.at !== undefined && sheet.isExact === true) ({ at } = sheet);
    }
    const over = this.sheetsOver(
      heads.map((head, i) => (isFigures[i] === true ? head : null)),
      at,
      named.includes('sheet'),
    );
    const isCrossed = over.some((sheet) => sheet !== null);
    const isWords = heads.map((_head, i) => isFigures[i] !== true && named[i] === null);
    const from = at;
    const sheetAt = heads.findIndex(
      (head, i) =>
        named[i] === 'sheet' ||
        (isWords[i] === true &&
          i < begin &&
          !isCrossed &&
          !named.includes('sheet') &&
          this.roleOf(cellsOf(i), head, from) === 'sheet'),
    );
    const sheets = this.sheetsOf(lines, sheetAt, from);
    const read = heads.map((head, i): Role => {
      if (isFigures[i] === true) {
        const { rest } = sidesOf(head);
        // "Result" over the only figures there are says how they compare in no line.
        const isOnly = begin === end && isVerdictOver(rest);
        return isRemark(rest) && !isCount(head) && !isOnly ? 'nothing' : 'figures';
      }
      if (named[i] !== null && named[i] !== undefined) return named[i];
      if (i === sheetAt) return 'sheet';
      if (i < begin && isCrossed) return 'measure';
      if (i > begin && isRemark(head)) return 'nothing';
      const role = this.roleOf(cellsOf(i), head, from, sheets, i > end);
      return i > begin && role === 'sheet' ? 'nothing' : role;
    });
    // Behind the first figures words that nothing here adds up by, and days, are remarks on a line,
    // unless they tell apart two that are the same without them.
    const isLoose = read.map(
      (role, i) => i > begin && isWords[i] === true && (role === 'part' || role === 'date'),
    );
    const without = lines.map((cells, j) =>
      [
        nameOfAt(sheets[j] ?? from),
        ...cells.filter((_cell, i) => i !== sheetAt && read[i] !== 'figures' && !isLoose[i]),
      ].join('\n'),
    );
    const isTelling = new Set(without).size < without.length;
    const roles = read.map((role, i): Role =>
      isLoose[i] === true && !isTelling ? 'nothing' : role,
    );
    if (this.remarks !== null && !this.hasBothSides(heads, lines, roles)) return;
    // A count before what is added up is of the sheet. One before the types or the years is, too,
    // where not each of them has one.
    const isEarly = roles.map((role, i) => {
      if (role !== 'figures' || !isCount(sidesOf(heads[i] ?? '').rest)) return false;
      const after = roles.slice(i + 1);
      const isOnce = lines.some(
        (cells) => isGap(cells[i] ?? '') && cells.slice(i + 1).some(hasFigure),
      );
      return after.includes('measure') || (isOnce && after.some((one) => NARROWS.has(one)));
    });
    this.unknownColumns.clear();
    const { overs } = this;
    this.overs = this.oversOf(heads.filter((_head, i) => roles[i] === 'figures'));
    for (const cells of lines) at = this.line(cells, heads, roles, at, { over, isEarly });
    this.overs = overs;
    for (const head of this.unknownColumns) this.miss(head, NO_MEANING);
  }

  /**
   * What the titles say of a table whose headings say some of it themselves: under "Workbook against
   * source" the column "Source" is of the source, and beside "Rows" no other column counts them.
   */
  private oversOf(heads: readonly string[]): Over[] {
    const own = heads.map(sidesOf);
    const isBySide = own.some(({ sides }) => sides.length > 0);
    const isCounted = own.some(({ rest }) => isCount(rest));
    return this.overs.map((one) => {
      const said = isCounted ? withoutCount(one.said) : one.said;
      return { ...one, said: isBySide ? withoutSide(said) : said };
    });
  }

  /** Lines in which one cell holds the sums of a sheet in words: each is read as a line of words. */
  private inWords(
    heads: readonly string[],
    lines: readonly string[][],
    isSums: readonly boolean[],
  ): void {
    for (const cells of lines) {
      const text = cells
        .flatMap((cell, i) => {
          const head = heads[i] ?? '';
          if (isGap(cell) || (isRemark(head) && !isCount(head))) return [];
          return isSums[i] !== true && hasFigure(cell) && head !== ''
            ? [`${head}: ${cell}`]
            : [cell];
        })
        .join('; ');
      const parts = partsOf(text);
      if (parts.some(isWithFigure)) this.words({ text, level: BOLD + 1, isApart: false }, parts);
    }
  }

  /**
   * The sheets that stand over the columns of figures, where they do: each figure is then of the one
   * over it. "Values" alone is a word for figures; beside the names of others it is a sheet.
   */
  private sheetsOver(heads: readonly (string | null)[], at: At, isInLines: boolean): (At | null)[] {
    const none = heads.map(() => null);
    if (isInLines || at.is !== 'unsaid') return none;
    const exact = heads.map((head) => {
      const sheet = head === null ? null : this.sheetBy(this.peeled(head).words);
      return sheet?.isExact === true ? (sheet.at ?? null) : null;
    });
    const names = heads.filter((_head, i) => exact[i] !== null);
    if (names.length === 0 || (names.length === 1 && isOfFigures(names[0] ?? ''))) return none;
    return heads.map((head, i) => {
      if (head === null || exact[i] !== null) return exact[i] ?? null;
      return isAll(head) ? ALL : { is: 'absent', name: head };
    });
  }

  /** Whether a table holds each total beside the same from the source, whatever its title says. */
  private hasBothSides(
    heads: readonly string[],
    lines: readonly string[][],
    roles: readonly Role[],
  ): boolean {
    const sides = roles.flatMap((role, i) => {
      if (role === 'figures') return sidesOf(heads[i] ?? '').sides;
      return role === 'side' ? lines.flatMap((cells) => sidesOf(cells[i] ?? '').sides) : [];
    });
    return sides.includes('source') && sides.includes('workbook');
  }

  /** The sheet that each line of a table is of: its own, or the one before it. */
  private sheetsOf(lines: readonly string[][], sheetAt: number, from: At): At[] {
    let at = from;
    return lines.map((cells) => {
      const [only = '', another] = cells.filter((cell) => cell !== '');
      const cell = cells[sheetAt] ?? '';
      if (another === undefined && !hasFigure(only))
        at = this.nameAlone(only, cells[0] === only && sheetAt < 0, at);
      else if (!isGap(cell)) at = this.sheetOf(cell).at ?? at;
      return at;
    });
  }

  /**
   * What the words of a column are, by all of its cells, each understood in the sheet of its line: a
   * heading such as "Item" does not say it. A column behind the figures says what they are only
   * when all of its cells do.
   */
  private roleOf(
    cells: readonly string[],
    heading: string,
    from: At,
    sheets: readonly At[] = [],
    isBehind = false,
  ): Role {
    const each = new Map<string, { cell: string; at: At }>();
    cells.forEach((cell, i) => {
      const at = sheets[i] ?? from;
      if (!isGap(cell) && !isAll(cell)) each.set([nameOfAt(at), cell].join('\n'), { cell, at });
    });
    const here = [...each.values()].filter(({ at }) => at.is !== 'absent');
    const own = here.length > 0 ? here : [...each.values()];
    if (own.length === 0) return 'nothing';
    const said = own.map(({ cell, at }) => {
      const { sides, rest } = sidesOf(cell);
      const names = namesIn(cell);
      return {
        isSide: sides.length > 0 && rest === '',
        sheet: this.sheetBy(this.peeled(cell).words),
        ...this.label(names.length === 0 ? [cell] : names, at, 'amounts'),
      };
    });
    const count = (is: (one: (typeof said)[number]) => boolean): number => said.filter(is).length;
    const isEach = (key: keyof Said): boolean =>
      said.every(({ meaning, unknown }) => unknown.length === 0 && meaning[key] !== undefined);
    const sides = count(({ isSide }) => isSide);
    if (sides + count(({ meaning }) => meaning.isRemark === true) === own.length)
      return sides > 0 ? 'side' : 'nothing';
    const types = count(({ meaning }) => meaning.type !== undefined);
    const measures = count(({ meaning }) => (meaning.measure ?? meaning.type) !== undefined);
    if (count(({ sheet }) => sheet?.isExact === true) > measures) return 'sheet';
    if (types === own.length && !isEach('measure')) return 'type';
    if (measures > 0) return isBehind && measures < own.length ? 'nothing' : 'measure';
    if (isEach('currency')) return 'currency';
    if (isEach('day')) return 'date';
    if (isEach('vehicle')) return 'vehicle';
    if (count(({ sheet }) => sheet !== null) > 0) return 'sheet';
    // Names of nothing known, with no sheet over them, are the names of sheets.
    return from.is === 'unsaid' && sheets.length === 0 && isOfFigures(heading) ? 'sheet' : 'part';
  }

  /** One line under headings. Gives back the sheet it is of, for a line after it that names none. */
  private line(
    cells: readonly string[],
    heads: readonly string[],
    roles: readonly Role[],
    from: At,
    { over: sheetsOver, isEarly }: Partial<ColumnsSaid> = {},
  ): At {
    const held = cells.flatMap((cell, i) => (cell === '' ? [] : [i]));
    const [only = 0, another] = held;
    if (another === undefined && roles[only] !== 'figures')
      return this.nameAlone(cells[only] ?? '', only === 0 && !roles.includes('sheet'), from);
    const text = cells.filter((cell) => cell !== '').join(', ');
    const whole = this.wordsOf(cells, roles, from);
    if (whole.isSkipped) return whole.at;
    if (whole.at.is === 'all') {
      this.miss(text, OF_ALL_SHEETS);
      return whole.at;
    }
    const found: Found[] = [];
    const whys = new Set<string>();
    let isInWords = false;
    roles.forEach((role, i) => {
      const cell = cells[i] ?? '';
      if (role !== 'figures' || isGap(cell)) return;
      const figures = figuresOf(cell);
      if (figures.length === 0) {
        isInWords = true;
        return;
      }
      if (figures.some(({ isOfTwo }) => isOfTwo)) {
        whys.add(TWO_FIGURES);
        return;
      }
      const above = sheetsOver?.[i] ?? null;
      if (above?.is === 'all') return;
      const isBefore = isEarly?.[i] === true;
      const words =
        above === null && !isBefore
          ? whole
          : this.wordsOf(isBefore ? cells.slice(0, i) : cells, roles, above ?? from);
      const heading = heads[i] ?? '';
      const { sides, rest } = sidesOf(heading);
      const over =
        above === null
          ? this.overFigures(rest, words, sides.length > 0)
          : { at: words.at, said: words.said };
      if (over === NO_MEANING) this.unknownColumns.add(heading);
      else if (words.unknown !== null) {
        // None there and nothing here agree, and need no word.
        if (!figures.every(({ given }) => isZero(given))) whys.add(words.unknown);
      } else if (typeof over === 'string') whys.add(over);
      else if (over !== null)
        figures.forEach(({ side, given, isCount: isOfRows, currency }, j) => {
          const isRows = isOfRows && over.said.measure === undefined;
          this.add(
            found,
            over.at,
            {
              ...over.said,
              ...(isRows ? { measure: ROW_COUNT } : {}),
              ...(currency === '' ? {} : { currency }),
            },
            side ?? words.said.side ?? sides[sides.length > 1 ? j : 0] ?? null,
            given,
          );
        });
    });
    for (const why of this.placeAll(found, RANK.table)) whys.add(why);
    const isOfNothing = found.length === 0 && isInWords && whole.said.measure !== undefined;
    if (isOfNothing && whole.at.is === 'sheet') whys.add(NO_FIGURE);
    this.miss(text, ...whys);
    return whole.at;
  }

  /** A name alone in a line of a table stands over the lines under it. */
  private nameAlone(cell: string, isFirst: boolean, at: At): At {
    const { meaning, unknown } = this.label(namesIn(cell), at, 'title');
    if (unknown.length === 0) return meaning.at ?? at;
    return isFirst ? { is: 'absent', name: cell } : at;
  }

  /** What the words of a line say of its figures: which sheet, what of it, and why that is no total. */
  private wordsOf(cells: readonly string[], roles: readonly Role[], from: At): LineSaid {
    let at = from;
    let said: Said = { ...this.ofSheet, ...this.under };
    let unknown: string | null = null;
    let isSkipped = false;
    roles.forEach((role, i) => {
      const cell = cells[i] ?? '';
      if (role === 'figures' || role === 'nothing' || isGap(cell)) return;
      if (role === 'sheet') {
        const sheet = this.sheetOf(cell);
        at = sheet.at ?? at;
        said = { ...this.under, ...saidBy(sheet) };
      } else if (role === 'measure' || role === 'side') {
        const { sides, rest } = sidesOf(cell);
        const [side] = sides;
        if (side !== undefined) said = { ...said, side };
        if (rest === '') return;
        const { meaning, unknown: rests } = this.label(namesIn(cell), at, 'amounts');
        isSkipped ||= meaning.isRemark === true;
        at = meaning.at ?? at;
        said = { ...said, ...saidBy(meaning) };
        const [name] = rests;
        if (name !== undefined)
          unknown =
            (meaning.measure ?? meaning.type) === undefined && at.is === 'sheet'
              ? `The sheet "${at.sheet.name}" has no amounts called "${cell}".`
              : ofPart(name);
      } else if (isWhole(cell)) return;
      else if (role === 'currency') said = { ...said, currency: cell };
      else if (role === 'date')
        said = { ...said, day: dayOf(cell) ?? { text: cell, day: null, isYear: false } };
      else if (role === 'vehicle') said = { ...said, vehicle: this.vehicleBy(cell) ?? cell };
      else if (role === 'type') {
        const { meaning, unknown: rests } = this.label(namesIn(cell), at, 'amounts');
        const isKnown = rests.length === 0 && meaning.type !== undefined;
        said = { ...said, ...(isKnown ? saidBy(meaning) : { type: cell }) };
      } else unknown = ofPart(cell);
    });
    // Whatever is said of a sheet that is not here: its figures are of that one.
    if (at.is === 'absent') unknown = null;
    else if (unknown !== null && at.is !== 'sheet') unknown = NO_SHEET;
    return { at, said, unknown, isSkipped };
  }

  /** The sheet a cell names, whether or not the file has it. */
  private sheetOf(cell: string): Meaning {
    const names = namesIn(cell);
    const { meaning, unknown } = this.label(names.length === 0 ? [cell] : names, UNSAID, 'title');
    if (unknown.length === 0 && meaning.at !== undefined) return meaning;
    return { at: isAll(cell) ? ALL : { is: 'absent', name: cell } };
  }

  /**
   * What a heading over figures says of those of one line: all of it, null when they are of
   * something else than a total, or why they have no place.
   */
  private overFigures(
    heading: string,
    { at, said }: LineSaid,
    isBySide: boolean,
  ): { at: At; said: Said } | string | null {
    const { words, currency, ...beside } = this.peeled(heading);
    const isOwn = said.measure !== undefined;
    // "Source (USD)" says what the amounts under it are in, and no part of the rows.
    const isOfAmounts = said.measure !== ROW_COUNT || !isBySide;
    const plain = {
      at,
      said: { ...said, ...beside, ...(currency !== undefined && isOfAmounts ? { currency } : {}) },
    };
    if (words === '' || at.is === 'absent' || (isOwn && isOfFigures(words) && !isCount(words)))
      return plain;
    if (!isOwn && ANY_AMOUNT.test(words)) return { at, said: { ...plain.said, measure: AMOUNT } };
    const { meaning, unknown } = this.label(namesIn(heading), at, 'amounts');
    const own = saidBy(meaning);
    if (unknown.length > 0) {
      if (isOfFigures(words)) return plain;
      if (isOwn) return NO_MEANING;
      return at.is === 'sheet'
        ? `The sheet "${at.sheet.name}" has no amounts called "${heading}".`
        : NO_SHEET;
    }
    // The rows with an amount are not the rows of the sheet.
    if (own.measure !== undefined && isOwn) return isOfRows(own) ? null : NO_MEANING;
    return { at: meaning.at ?? at, said: { ...said, ...own } };
  }

  /**
   * A line that stands under no headings: what each cell looks like. Of two names before the
   * figures the first is the sheet, whether or not the file has it. A name too many may be a
   * vehicle or a day: a total of a part, and not of the sheet.
   */
  private bareLine(cells: readonly string[]): void {
    const isYear = (i: number): boolean =>
      /^(?:19|20)\d\d$/.test(cells[i] ?? '') && hasFigure(cells[i + 2] ?? '');
    const begin = cells.findIndex((cell, i) => hasFigure(cell) && !isYear(i));
    if (begin < 0) {
      const [name = '', another] = cells.filter((cell) => cell !== '');
      if (another === undefined) this.at = this.nameAlone(name, cells[0] === name, this.at);
      return;
    }
    const isBeside = (i: number): boolean => {
      const { words, ...own } = this.peeled(cells[i] ?? '');
      return words === '' && Object.keys(own).length > 0;
    };
    const names = cells.flatMap((cell, i) =>
      i < begin && !isGap(cell) && !isBeside(i) ? [i] : [],
    );
    const [name = -1, , third] = names;
    const roles = cells.map((_cell, i): Role => {
      if (i >= begin) return i < begin + 2 ? 'figures' : 'nothing';
      if (isBeside(i)) return this.peeled(cells[i] ?? '').day === undefined ? 'currency' : 'date';
      if (!names.includes(i)) return 'nothing';
      return names.length > 1 && i === name ? 'sheet' : 'measure';
    });
    const text = cells.filter((cell) => cell !== '').join(', ');
    const from = names.length > 1 ? this.sheetOf(cells[name] ?? '').at : this.at;
    if (third !== undefined && from?.is === 'sheet') {
      this.miss(
        text,
        `Nothing says what "${cells[third] ?? ''}" is. Paste the line with the headings too.`,
      );
      this.at = from;
      return;
    }
    this.at = this.line(cells, [], roles, this.at);
  }

  /* ---- Its place ---- */

  /** Puts the totals of a line in their places. Gives back why some have none, each reason once. */
  private placeAll(found: readonly Found[], rank: Record<Side, number>): Set<string> {
    return new Set(
      found.flatMap(
        (total) => (total.why === undefined ? this.place(total, rank) : total.why) ?? [],
      ),
    );
  }

  /** Puts a total in its place. Gives back why it has none. */
  private place(total: Found, rank: Record<Side, number>): string | null {
    const { at, said, given, isBare } = total;
    if (at.is === 'unsaid') return NO_SHEET;
    if (at.is === 'all') return OF_ALL_SHEETS;
    if (at.is === 'absent') {
      // None there and nothing here agree, and need no word.
      if (!isNothing(given)) this.elsewhere.add(at.name);
      return null;
    }
    // "Contributions: 3" can be how many there are, and what they add up to.
    if (isBare && said.measure === undefined && said.type !== undefined) return COUNT_OR_SUM;
    const side = given.source === '' ? 'workbook' : 'source';
    // No sheet has 24,250,000 rows: that is an amount, whatever it stands under.
    if (isOfRows(said) && !isNumber(readTotal(given[side])?.value ?? '0')) return COUNT_OR_SUM;
    const place = this.placeOf(at.sheet, said, given, rank[side] >= RANK.table.workbook);
    if (typeof place === 'string' || place === null) return place;
    this.put({ ...place, given: given[side] }, rank[side]);
    return null;
  }

  private put(total: BookTotalGiven, rank: number): void {
    const key = totalKey(total);
    const before = this.given.get(key)?.rank ?? -1;
    // Of two tables the last stands. Words that come again explain a difference.
    if (rank > before || (rank === before && rank >= RANK.table.workbook))
      this.given.set(key, { total, rank });
  }

  /** The line of the control totals that a total is of, null for one of no use, or why it has none. */
  private placeOf(
    sheet: BookSheet,
    said: Said,
    given: Record<Side, string>,
    isOfTable: boolean,
  ): TotalPlace | string | null {
    const own = this.totals.get(sheet.name);
    const lines = own?.whole ?? [];
    const { currency = '' } = said;
    // "Contributions" is the amount of those payments, and a figure in a currency is one too.
    const isPaid = Object.values(given).some(
      (one) => (numberParts(one)?.currency ?? null) !== null,
    );
    const measure = said.measure ?? (said.type === undefined && !isPaid ? '' : AMOUNT);
    if (measure === '') return NO_MEASURE;
    const part = this.partOf(sheet, said);
    if (typeof part === 'string') return part;
    const type = said.type === undefined ? null : this.typeBy({ is: 'sheet', sheet }, said.type);
    // Payments that are all of one type are the whole sheet.
    const isOfType = said.type !== undefined && (type === null || type !== own?.type);
    if (isOfType) {
      const isHere = type !== null && lines.some(({ place }) => place.type === type);
      if (!isHere && isNothing(given)) return null;
      if (type === null) return `The sheet "${sheet.name}" has nothing of the type "${said.type}".`;
    }
    const ofType = isOfType && type !== null ? { type } : {};
    if (measure === ROW_COUNT) {
      const currencies = new Set(lines.flatMap(({ place }) => place.currency ?? []));
      // "USD" beside a count may say what the amounts are in, so it is not known to be of some rows.
      return currency !== '' && said.unit === undefined && currencies.size > 1
        ? `The rows in ${currency} are not counted by themselves here.`
        : { sheet: sheet.name, measure, ...ofType, ...part };
    }
    const [amount, another] = new Set(
      lines.flatMap(({ place }) => (place.measure === ROW_COUNT ? [] : [place.measure])),
    );
    const isAny = ANY_AMOUNT.test(measure);
    const named =
      this.measureOf(sheet, measure)?.measure ??
      (isAny && another === undefined ? (amount ?? null) : null);
    // "Total value": the sum of the values, or the value and what was paid out.
    const found = named ?? this.measureOf(sheet, measure.replace(SUM_OF, ''))?.measure ?? null;
    if (found === null) {
      if (isAny) return NO_MEASURE;
      return isNothing(given) && this.isOfKind(sheet, measure)
        ? null
        : `The sheet "${sheet.name}" has no amounts called "${measure}".`;
    }
    // What a table gave comes again only in words that explain it.
    const isExplained = [...this.given.values()].some(
      ({ total, rank }) =>
        rank >= RANK.table.workbook &&
        total.sheet === sheet.name &&
        total.measure === found &&
        total.date === part.date &&
        total.vehicle === part.vehicle,
    );
    if (isExplained && !isOfTable) return null;
    const known = [
      ...new Set(
        lines.flatMap(({ place }) => (place.measure === found ? (place.currency ?? []) : [])),
      ),
    ];
    const paid = this.currencyOf([currency, given.source, given.workbook], known);
    if (paid === null) {
      const which = listed(known.map((code) => (code === '' ? 'no currency' : code)));
      return `"${measure}" is in ${which} here, and the line does not say which.`;
    }
    const place = { sheet: sheet.name, measure: found, ...ofType, currency: paid, ...part };
    const figure = given.source === '' ? given.workbook : given.source;
    const isThat =
      named !== null ||
      another === undefined ||
      this.of.compare({ ...place, given: figure }).agrees;
    return isThat
      ? place
      : `"${measure}" can mean more than the sum of its column, and here it is not that sum.`;
  }

  /** Whether a sheet of its kind can have an amount, also one that this file has none of. */
  private isOfKind(sheet: BookSheet, measure: string): boolean {
    return this.amountIn({ is: 'absent', name: kindName(sheet) }, measure) !== null;
  }

  /** The day and the vehicle a total is of, where that is not all of the sheet, or why it has no place. */
  private partOf(
    sheet: BookSheet,
    { day, vehicle }: Said,
  ): Pick<TotalPlace, 'date' | 'vehicle'> | string {
    const by = sheet.kind === null ? {} : countedBy(sheet.kind);
    let date: string | null = null;
    if (day?.from !== undefined) {
      // From the first day of its rows to the last one is all of the sheet.
      const own = this.of.days(sheet.name);
      const isAll = own !== null && day.from <= own.first && own.last <= (day.day ?? '');
      if (!isAll) return ofPart(day.text);
    } else if (day !== undefined && (by.day ?? by.date) !== undefined) {
      if (day.day === null) return `"${day.text}" is not read as a day.`;
      const isByYear = by.day === undefined;
      if (day.isYear !== isByYear)
        return `The sheet "${sheet.name}" is added up by ${isByYear ? 'year' : 'day'} here, and not for "${day.text}".`;
      date = isByYear ? day.day.slice(0, 4) : day.day;
    } else if (day?.isYear === true)
      return `The rows of "${sheet.name}" are of no year here, and this is of "${day.text}".`;
    // A sheet of one day has no line for that day: it is the whole of it.
    const rows = (of: Pick<TotalPlace, 'date' | 'vehicle'>): string =>
      this.of.at({ sheet: sheet.name, measure: ROW_COUNT, ...of }).all;
    const isPart = (of: Pick<TotalPlace, 'date' | 'vehicle'>): boolean => rows(of) !== rows({});
    return {
      ...(date === null || !isPart({ date }) ? {} : { date }),
      ...(vehicle === undefined || !isPart({ vehicle }) ? {} : { vehicle }),
    };
  }

  /** The currency that a line names, or the only one the sheet has the amount in. */
  private currencyOf(texts: readonly string[], known: readonly string[]): string | null {
    const [only, another] = known;
    // A file that names no currency has its amounts in the one the list says.
    if (only === '' && another === undefined) return '';
    for (const text of texts) {
      const said = currencyNamed(text) ?? numberParts(text)?.currency ?? null;
      if (said === null) continue;
      const code = currencyNamed(said) ?? said;
      return code === '$' ? (known.find(isDollar) ?? 'USD') : code;
    }
    return another === undefined ? (only ?? null) : null;
  }

  /** The amount of a sheet that some words name, and the words among them that are its name. */
  private measureOf(sheet: BookSheet, text: string): { measure: string; called: string } | null {
    const { name, kind } = sheet;
    if (kind === null) return null;
    const lines = this.totals.get(name)?.whole ?? [];
    const isTyped = countedBy(kind).type !== undefined;
    for (const called of sumsIn(text)) {
      const column = columnCalled(sheet, called);
      if (column?.isPart === true) return null;
      // What came in less what went out is no sum of the column.
      if (column === null && isTyped && NET.test(called)) return null;
      const named = amountsCalled(kind, called);
      if (column === null && named === null) continue;
      const measure = [...(column === null ? [] : [column.field]), ...(named ?? [])].find((key) =>
        lines.some(({ place }) => place.measure === key),
      );
      return measure === undefined ? null : { measure, called };
    }
    return null;
  }

  /** The type of payment that some words name in a sheet that is added up by type, or null. */
  private typeBy(at: At, text: string): string | null {
    if (at.is !== 'sheet' || at.sheet.kind === null) return null;
    const { kind } = at.sheet;
    const types = this.typesOf(at.sheet);
    const forms = types.length === 0 ? [] : sumsIn(text);
    if (forms.some((form) => columnCalled(at.sheet, form)?.isPart === true)) return null;
    return (
      this.typeCalled(types, forms) ??
      this.typeCalled(
        types,
        forms.flatMap((form) => amountsCalled(kind, form) ?? []),
      )
    );
  }

  /** What the payments of a sheet can be: the types it has, and the others there are. */
  private typesOf({ name, kind }: BookSheet): string[] {
    const own = this.totals.get(name);
    const by = kind === null ? undefined : bookField(kind, countedBy(kind).type ?? '');
    return [
      ...[own?.type, ...(own?.whole ?? []).map(({ place }) => place.type)].flatMap(
        (type) => type ?? [],
      ),
      ...(by?.domain === undefined ? [] : codesOf(by.domain)),
    ];
  }

  /** The type among some that a word or a field stands for, by its code or its name on record. */
  private typeCalled(types: readonly string[], words: readonly string[]): string | null {
    const keys = words.map(headingKey).filter((key) => key !== '');
    const names = (type: string): string[] => [type.split('.').at(-1) ?? '', this.typeName(type)];
    return (
      types.find(
        (type) =>
          words.includes(type) || names(type).some((name) => keys.includes(headingKey(name))),
      ) ?? null
    );
  }
}

/** What a sheet of its kind is called in the entry workbook. */
const kindName = ({ kind }: BookSheet): string =>
  kind === null ? '' : BOOK_KIND_SPECS[kind].plural;

/**
 * Reads a pasted list of totals against the totals of a file, line by line. A type of payment is
 * known by its code ("contribution") and by its name on record, where that is given.
 */
export function readTotalsList(
  text: string,
  totals: ControlTotals,
  typeName: (type: string) => string = (type) => type,
): TotalsList {
  const list = new ListReader(totals, typeName).read(text);
  const [name, another] = list.elsewhere;
  // A list of one sheet, for a file with one sheet, is of that one, whatever it calls it.
  const isOfIt =
    list.given.length === 0 &&
    name !== undefined &&
    another === undefined &&
    onlyOne(totals.of().map(({ sheet }) => sheet)) !== null &&
    kindOfWholeName(name) === null &&
    !ENTRY_NAMES.has(normalizeName(name));
  return isOfIt ? new ListReader(totals, typeName, normalizeName(name)).read(text) : list;
}
