import type { BookKind, BookSheet, BookTotalGiven } from '@pb/contracts';
import { normalizeName } from '../linking.js';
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
import type { Heading } from './headings.js';
import { bookField, BOOK_KIND_SPECS } from './kinds.js';
import { listed } from './say.js';
import { codesOf } from './terms.js';
import {
  blocksOf,
  BOLD,
  figuresOf,
  formsOf,
  isAll,
  isCount,
  isGeneral,
  isLong,
  isOfAll,
  isOfFigures,
  isOverRemarks,
  isRemark,
  isWhole,
  partsOf,
  sidesOf,
} from './totals-text.js';
import type { Block, Line, Part, Side, Table } from './totals-text.js';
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
}

/** Which sheet a figure is of: one of the file, one it does not have, all of them, or nobody says. */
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
  /** Another figure stands behind it, and nothing says of what. */
  isUnclear?: true;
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
const ofPart = (part: string): string => `It is of "${part}" and not of the whole sheet.`;

/** Between an amount and the name of its sheet: "Commitment in Holdings". */
const OF_SHEET = new Set(['for', 'from', 'in', 'of', 'on', 'under']);
/** An amount without a name: the one of a sheet that has only one. */
const AMOUNT = 'Amount';
const ANY_AMOUNT = /^(?:the )?(?:total )?(?:amount|sum)s?$/i;
/** What stands before the name of an amount for its sum. */
const SUM_OF = /^(?:sum|total)s? (?:of )?(?:the )?/i;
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
const ENTRY_NAMES = new Set(
  [
    ...Object.values(BOOK_KIND_SPECS).map(({ plural }) => plural),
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
/** Every way to call an amount by some words: "a total commitment of" is a commitment. */
function sumsIn(words: string): string[] {
  const forms = formsOf(words);
  return [...new Set([...forms, ...forms.map((form) => form.replace(SUM_OF, ''))])];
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
const roleNamed = (heading: string): Role | null =>
  ROLES.find(([pattern]) => pattern.test(heading.trim()))?.[1] ?? null;
/** Whether words can only stand over a column of a list of totals. */
const isHeading = (text: string): boolean => {
  const { sides, rest } = sidesOf(text);
  return roleNamed(text) !== null || (sides.length > 0 && rest === '') || isCount(rest);
};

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
  /** What was said with the name of the sheet, and by a title under it. */
  private ofSheet: Said = {};
  private under: Said = {};
  private underLevel = 0;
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
    /** What the list calls the only sheet of the file. */
    private readonly alias = '',
  ) {
    this.totals = new Map(of.of().map((one) => [one.sheet, one]));
    const [one, another] = of.file.sheets.filter(({ name }) => this.totals.has(name));
    this.only = another === undefined ? (one ?? null) : null;
    this.at = this.start();
    this.vehicles = of
      .of('vehicle')
      .flatMap(({ vehicle, groups }) => [
        ...(vehicle === null ? [] : [vehicle]),
        ...groups.map(({ value }) => value),
      ]);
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
      const parts = partsOf(block.text);
      if (parts.some(({ figure }) => figure !== null)) this.words(block, parts);
      else this.title(block, parts, blocks[i + 1]);
    });
    return {
      given: [...this.given.values()].map(({ total }) => total),
      unplaced: this.unplaced,
      elsewhere: [...this.elsewhere],
    };
  }

  private miss(line: string, why: string): void {
    this.unplaced.push({ line, why });
  }

  /* ---- What words mean ---- */

  /** Some words without the currency, the scale and the day they name: "Paid in, USD m", "Values at 30 Sep 2026". */
  private peeled(text: string): { words: string } & Pick<Said, 'currency' | 'unit' | 'day'> {
    const alone = dayOf(text);
    if (alone !== null) return { words: '', day: alone };
    const beside: Pick<Said, 'currency' | 'unit'> = {};
    const others: string[] = [];
    let isDated = false;
    for (const { word } of piecesOf(text)) {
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
    if (exact !== undefined) return { at: { is: 'sheet', sheet: exact }, isExact: true };
    const name = nameOf(words);
    const kind = kindOfWholeName(name);
    const isOnly = keys.includes(this.alias) || (kind !== null && kind === this.only?.kind);
    if (this.only !== null && isOnly) return { at: { is: 'sheet', sheet: this.only } };
    const called = headingKey(name);
    const [same, another] = sheets.filter((sheet) => headingKey(sheet.name) === called);
    if (same !== undefined && another === undefined) return { at: { is: 'sheet', sheet: same } };
    const isEntry = keys.some((key) => ENTRY_NAMES.has(key));
    if (kind === null && !isEntry) return null;
    return { at: { is: 'absent', name }, ...(isEntry ? { isExact: true as const } : {}) };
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
      const measure = this.amountIn(named.at, rest);
      if (measure !== null) return { ...named, measure };
      return isGeneral(rest) || isAll(rest) ? named : null;
    };
    for (let at = all.length - 1; at > 0; at -= 1) {
      const said = both(all.slice(0, at).join(' '), all.slice(at).join(' '));
      if (said !== null) return said;
    }
    for (let at = 1; at < all.length - 1; at += 1) {
      if (!OF_SHEET.has(all[at]?.toLowerCase() ?? '')) continue;
      const said = both(all.slice(at + 1).join(' '), all.slice(0, at).join(' '));
      if (said !== null) return said;
    }
    return null;
  }

  /**
   * What a few words mean to a sheet, or null when nothing here knows them. Beside a figure they
   * are an amount of the sheet before they are the name of another; in a title and in a list of
   * the rows of each sheet it is the other way about.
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
    const named = this.sheetBy(words);
    const isColumn =
      at.is === 'sheet' &&
      at.sheet.columns.some(({ heading }) => normalizeName(heading) === normalizeName(words));
    const isName = named !== null && (by === 'rows' || (named.isExact === true && !isColumn));
    const isTitled = named?.isExact === true && by === 'title';
    const measure =
      isName || isTitled || (isRemark(words) && !isColumn) ? null : this.amountIn(at, words);
    if (measure !== null) return { ...own, measure };
    if (named !== null) return { ...own, ...named };
    if (isAll(words)) return { ...own, isAll: true };
    const both = this.apart(words);
    if (both !== null) return { ...own, ...both };
    const vehicle = this.vehicleBy(words);
    if (vehicle !== null) return { ...own, vehicle };
    return isRemark(text) ? { isRemark: true } : null;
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
    const { at: named, isExact, measure } = said.meaning;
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
    const together = this.phrase(names.join(' '), at, by);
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
      const isSecond = said?.measure !== undefined && meaning.measure !== undefined;
      if (said?.isRemark === true) meaning = { ...meaning, isRemark: true };
      else if (said === null ? !isGeneral(name) && at.is !== 'absent' : isOther || isSecond)
        unknown.push(name);
      else if (said !== null) {
        const { at: _sheet, isExact: _exact, isAll: _all, ...rest } = said;
        meaning = { ...meaning, ...rest };
      }
    });
    return { meaning, unknown };
  }

  /* ---- Titles ---- */

  /** The lines that follow are of a sheet, or of what stands in the place of one. */
  private goTo(at: At, level: number, { measure, ...said }: Said = {}): void {
    this.at = at;
    this.level = level;
    this.ofSheet = said;
    this.under = measure === undefined ? {} : { measure };
    this.underLevel = level;
    this.isBegun = false;
    this.isTotalOfAll = null;
  }

  /** Words without a figure: what the next lines are of, or nothing to do with a total. */
  private title({ text, level }: Line, parts: readonly Part[], next: Block | undefined): void {
    if (this.remarks !== null && level > this.remarks) return;
    const isOnFigures = isGeneral(text) || OF_FIGURES.test(text);
    if (SENTENCE.test(text) && !isOnFigures) return;
    const names = parts.flatMap(({ words }) => (words === '' ? [] : [words]));
    const sides = sidesIn(parts);
    const [side = null] = sides;
    const { meaning, unknown } =
      names.length === 0 ? { meaning: {}, unknown: [] } : this.label(names, this.at, 'title');
    if (meaning.at === undefined && isOnFigures) {
      const { currency, unit } = readHeading(text);
      if (currency !== null) this.scale = { ...this.scale, currency };
      if (unit !== null) this.scale = { ...this.scale, unit };
    }
    if (SENTENCE.test(text)) return;
    this.remarks = null;
    if (isOverRemarks(text) && meaning.at === undefined) {
      this.remarks = level;
      return;
    }
    const isMarked = level <= BOLD;
    if (unknown.length === 0) {
      const { at, isExact: _exact, isAll: isOfAllThere, isRemark: isAbout, ...said } = meaning;
      if (isAbout === true && at === undefined) return;
      if (at !== undefined) this.goTo(at, level, said);
      else if (isOfAllThere === true && level <= this.level && this.only === null)
        this.goTo(ALL, level);
      else {
        // A heading beside the one of a sheet begins another part of the list.
        if (isMarked && level <= this.level) this.goTo(this.start(), level);
        const isPair = sides.length > 1 ? { isPair: true as const } : {};
        this.under = { ...said, ...(side === null ? {} : { side, ...isPair }) };
        this.underLevel = level;
        this.isTotalOfAll = null;
      }
      return;
    }
    if (isGeneral(text)) {
      if (level <= this.level) this.goTo(this.start(), level);
      // "Source   Workbook" over two columns of a list in words says which comes first.
      this.under = side === null || sides.length < 2 ? {} : { side, isPair: true };
      this.underLevel = level;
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
  private words({ text, level, isApart }: Line, parts: readonly Part[]): void {
    if (this.remarks !== null && level > this.remarks) return;
    this.remarks = null;
    if (level < this.underLevel) this.under = {};
    const found: Found[] = [];
    // What is added up of each sheet a line names: "Row counts: Holdings 3, Values 2".
    let lead = this.under.measure;
    let at = this.at;
    let over: Said = { ...this.ofSheet, ...this.under };
    let now = over;
    let isLost = false;
    let label: Part[] = [];
    for (const [i, part] of parts.entries()) {
      // What stands in brackets behind a figure is said of that one.
      if (part.isAside && label.length === 0 && i > 0) continue;
      label.push(part);
      if (part.figure === null) continue;
      const own = label;
      let isNew = false;
      label = [];
      const names = own.flatMap(({ words }) => (words === '' ? [] : [words]));
      const before = sidesIn(own.slice(0, -1));
      const [first] = before;
      if (first !== undefined && (found.length === 0 || over.side !== undefined))
        over = { ...over, side: first, ...(before.length > 1 ? { isPair: true } : {}) };
      const behind = this.behind(parts, i);
      const side = part.side ?? (before.length === 1 ? first : undefined) ?? behind.side ?? null;
      if (names.length > 0) {
        const { meaning, unknown, isMadeOf } = this.labelOf(names, part, at, lead);
        const counts = (found.length === 0 ? meaning.measure : lead) ?? lead;
        const isNewSheet =
          counts === ROW_COUNT && meaning.at === undefined && this.isSheetName(unknown, level);
        const {
          at: called,
          isExact: _exact,
          isAll: isOfAllThere,
          isRemark: isAbout,
          ...said
        } = meaning;
        isLost = isAbout === true || (unknown.length > 0 && !isNewSheet);
        if (isLost && found.length > 0) continue;
        if (isLost) {
          if (isAbout !== true) this.unknown(text, unknown, meaning, now, part.words);
          return;
        }
        const named: At | undefined = isNewSheet
          ? { is: 'absent', name: unknown[0] ?? '' }
          : called;
        const isTotal = named === undefined && isOfAll(names[0] ?? '');
        if (isTotal && this.isOfAllSheets(at, level, isApart, isOfAllThere === true)) {
          this.miss(text, OF_ALL_SHEETS);
          return;
        }
        if (named !== undefined) {
          at = named;
          if (found.length === 0 && isCount(names[0] ?? '')) lead = ROW_COUNT;
          over = {
            ...(found.length === 0 ? over : {}),
            ...(lead === undefined ? {} : { measure: lead }),
          };
          this.goToLine(at, level, said);
        }
        if (named !== undefined || said.measure === undefined) over = { ...over, ...said };
        now = { ...over, ...said };
        if (isMadeOf) continue;
      } else if (isLost) continue;
      else {
        if (over.side !== undefined) now = { ...now, side: over.side };
        const last = found.at(-1);
        const next = last === undefined ? now : this.without(last, now, part, side);
        if (next === null) continue;
        isNew = last !== undefined && next !== now;
        now = next;
      }
      const all = { ...now, ...behind.said };
      const total = this.add(found, at, all, side, part.figure, isNew);
      total.isInCell ??= part.joint === 'comma' && part.words === '';
    }
    this.placeAll(text, found, RANK.words);
    this.isBegun ||= found.length > 0;
  }

  /** What stands in brackets behind a figure: whose it is, and its currency. */
  private behind(parts: readonly Part[], at: number): { side: Side | undefined; said: Said } {
    const asides: Part[] = [];
    for (let i = at + 1; parts[i]?.isAside === true; i += 1) asides.push(...parts.slice(i, i + 1));
    const currency = asides.find(({ words }) => currencyNamed(words) !== null)?.words;
    return {
      side: asides.find(({ side, words }) => side !== null && words === '')?.side ?? undefined,
      said: currency === undefined ? {} : { currency },
    };
  }

  /** The label of a figure. "Contributions: 1 row" is of how many rows an amount is made, and no total. */
  private labelOf(
    names: readonly string[],
    { words }: Part,
    at: At,
    lead: string | undefined,
  ): Label & { isMadeOf: boolean } {
    if (names.length > 1 && isCount(words)) {
      const of = this.label(names.slice(0, -1), at, 'amounts');
      const { measure = ROW_COUNT } = of.meaning;
      if (of.unknown.length === 0 && measure !== ROW_COUNT) return { ...of, isMadeOf: true };
    }
    return { ...this.label(names, at, lead === ROW_COUNT ? 'rows' : 'amounts'), isMadeOf: false };
  }

  /**
   * What a figure without words of its own is: the other side of the total before it, the same in
   * another currency, or the amount behind a count. Null when nothing says it, and the total
   * before it is then unclear too.
   */
  private without(last: Found, now: Said, part: Part, side: Side | null): Said | null {
    const isOfRows = last.said.measure === ROW_COUNT;
    const isPair =
      part.joint === 'pair' ||
      (part.joint === 'dash' && !isOfRows) ||
      (part.joint === 'comma' && last.isInCell === true);
    if (side !== null || isPair || now.isPair === true) return now;
    if (isOfRows) return { ...now, measure: AMOUNT };
    const currency = numberParts(part.figure ?? '')?.currency ?? null;
    if (currency !== null && currency !== last.said.currency) return { ...now, currency };
    last.isUnclear = true;
    return null;
  }

  /** A line names a sheet of its own: the lines after it that name none are of that one too. */
  private goToLine(at: At, level: number, { measure: _measure, ...said }: Said): void {
    const { under, underLevel } = this;
    this.goTo(at, level, said);
    this.under = under;
    this.underLevel = underLevel;
  }

  /** Whether a line of a total is of all sheets, and not of the one it stands under. */
  private isOfAllSheets(at: At, level: number, isApart: boolean, isAlone: boolean): boolean {
    if (this.only !== null) return false;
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
  private unknown(
    text: string,
    unknown: readonly string[],
    meaning: Meaning,
    under: Said,
    beside: string,
  ): void {
    const [name = '', another] = unknown;
    const at = meaning.at ?? this.at;
    // Words beside the figure itself, or a whole sentence before it, explain something.
    if (another !== undefined || name === beside || isSentence(name) || isRemark(name)) return;
    if (at.is === 'absent') return;
    const measure = meaning.measure ?? under.measure;
    if (at.is !== 'sheet') this.miss(text, NO_SHEET);
    else if (measure !== undefined) this.miss(text, ofPart(name));
    else this.miss(text, `The sheet "${at.sheet.name}" has no amounts called "${name}".`);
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
    const isOfRows = said.measure === ROW_COUNT;
    const { scale } = this;
    const currency =
      numberParts(figure)?.currency ?? said.currency ?? (isOfRows ? undefined : scale.currency);
    const isSame = ({ at: sheet, said: own }: Found): boolean =>
      sheet === at &&
      headingKey(own.measure ?? '') === headingKey(said.measure ?? '') &&
      own.day?.text === said.day?.text &&
      own.vehicle === said.vehicle &&
      own.type === said.type &&
      (own.currency === currency || own.currency === undefined || currency === undefined);
    let total = isNew ? undefined : found.findLast(isSame);
    if (total === undefined) {
      total = { at, said, given: { source: '', workbook: '' }, assumed: null };
      found.push(total);
    }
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
      both[whose] = isOfRows ? figure : scaled(figure, said.unit ?? scale.unit);
      total.assumed = side === null ? whose : null;
    }
    return total;
  }

  /* ---- Tables ---- */

  private table({ lines }: Table): void {
    const isRuled = lines.some(({ isHead }) => isHead);
    const hasFigure = (cells: readonly string[]): boolean =>
      cells.some((cell) => figuresOf(cell).length > 0);
    const first = lines.findIndex(({ cells }) => hasFigure(cells));
    const isHead = ({ cells, isHead: ruled }: Table['lines'][number], i: number): boolean => {
      if (isRuled) return ruled;
      if (hasFigure(cells)) return false;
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
    const end = (): void => {
      if (heads !== null) this.columns(heads, under);
      else if (this.remarks === null) for (const cells of under) this.bareLine(cells);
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
    const cellsOf = (i: number): string[] => lines.flatMap((cells) => cells[i] ?? []);
    const holds = heads.map((_head, i) => cellsOf(i).some((cell) => figuresOf(cell).length > 0));
    const named = heads.map(roleNamed);
    const isFigures = heads.map(
      (head, i) =>
        (holds[i] === true || sidesOf(head).sides.length > 0) &&
        (named[i] === null || named[i] === 'measure'),
    );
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
    const roles = heads.map((head, i): Role => {
      if (isFigures[i] === true)
        return isRemark(sidesOf(head).rest) && !isCount(head) ? 'nothing' : 'figures';
      if (named[i] !== null && named[i] !== undefined) return named[i];
      if (i < begin && isCrossed) return 'measure';
      if (i < begin) return this.roleOf(cellsOf(i), head, at);
      // Between the rows of a sheet and its sums stands what is added up, or how two figures compare.
      return i < end && this.roleOf(cellsOf(i), head, at) === 'measure' ? 'measure' : 'nothing';
    });
    if (this.remarks !== null && !this.hasBothSides(heads, lines, roles)) return;
    this.unknownColumns.clear();
    for (const cells of lines) at = this.line(cells, heads, roles, at, over);
    for (const head of this.unknownColumns) this.miss(head, NO_MEANING);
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

  /** What the words of a column are, by all of its cells: a heading such as "Item" does not say it. */
  private roleOf(cells: readonly string[], heading: string, at: At): Role {
    const own = [...new Set(cells)].filter((cell) => !isGap(cell) && !isAll(cell));
    if (own.length === 0) return 'nothing';
    const said = own.map((cell) => {
      const { sides, rest } = sidesOf(cell);
      const names = partsOf(cell).flatMap(({ words }) => (words === '' ? [] : [words]));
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
    const measures = count(({ meaning }) => meaning.measure !== undefined);
    if (count(({ sheet }) => sheet?.isExact === true) > measures) return 'sheet';
    if (measures > 0) return 'measure';
    if (isEach('currency')) return 'currency';
    if (isEach('day')) return 'date';
    if (isEach('vehicle')) return 'vehicle';
    if (count(({ sheet }) => sheet !== null) > 0) return 'sheet';
    // Names of nothing known, with no sheet over them, are the names of sheets.
    return at.is === 'unsaid' && isOfFigures(heading) ? 'sheet' : 'part';
  }

  /** One line under headings. Gives back the sheet it is of, for a line after it that names none. */
  private line(
    cells: readonly string[],
    heads: readonly string[],
    roles: readonly Role[],
    from: At,
    sheetsOver: readonly (At | null)[] = [],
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
    const measured = roles.indexOf('measure');
    const isOfSheet = (i: number): boolean => i < measured && isCount(sidesOf(heads[i] ?? '').rest);
    const areRowsOfSheet = roles.some((role, i) => role === 'figures' && isOfSheet(i));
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
      const above = sheetsOver[i] ?? null;
      if (above?.is === 'all') return;
      const words = above === null ? whole : this.wordsOf(cells, roles, above);
      const heading = heads[i] ?? '';
      const { sides, rest } = sidesOf(heading);
      const over =
        above === null
          ? this.overFigures(rest, words, sides.length > 0, areRowsOfSheet)
          : { at: words.at, said: words.said };
      if (over === NO_MEANING) this.unknownColumns.add(heading);
      else if (words.unknown !== null) whys.add(words.unknown);
      else if (typeof over === 'string') whys.add(over);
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
    this.placeAll(text, found, RANK.table);
    const isOfNothing = found.length === 0 && isInWords && whole.said.measure !== undefined;
    if (isOfNothing && whole.at.is === 'sheet') whys.add(NO_FIGURE);
    for (const why of whys) this.miss(text, why);
    return whole.at;
  }

  /** A name alone in a line of a table stands over the lines under it. */
  private nameAlone(cell: string, isFirst: boolean, at: At): At {
    const names = partsOf(cell).flatMap(({ words }) => (words === '' ? [] : [words]));
    const { meaning, unknown } = this.label(names, at, 'title');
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
        const {
          at: sheet,
          isExact: _exact,
          isAll: _all,
          isRemark: _remark,
          ...own
        } = this.sheetOf(cell);
        at = sheet ?? at;
        said = { ...this.under, ...own };
      } else if (role === 'measure' || role === 'side') {
        const { sides, rest } = sidesOf(cell);
        const [side] = sides;
        if (side !== undefined) said = { ...said, side };
        if (rest === '') return;
        const names = partsOf(cell).flatMap(({ words }) => (words === '' ? [] : [words]));
        const { meaning, unknown: rests } = this.label(names, at, 'amounts');
        const { at: sheet, isExact: _exact, isAll: _all, isRemark: isAbout, ...own } = meaning;
        isSkipped ||= isAbout === true;
        at = sheet ?? at;
        said = { ...said, ...own };
        const [name] = rests;
        if (name !== undefined)
          unknown =
            own.measure === undefined && at.is === 'sheet'
              ? `The sheet "${at.sheet.name}" has no amounts called "${cell}".`
              : ofPart(name);
      } else if (isWhole(cell)) return;
      else if (role === 'currency') said = { ...said, currency: cell };
      else if (role === 'date')
        said = { ...said, day: dayOf(cell) ?? { text: cell, day: null, isYear: false } };
      else if (role === 'vehicle') said = { ...said, vehicle: this.vehicleBy(cell) ?? cell };
      else if (role === 'type') said = { ...said, type: cell };
      else unknown = ofPart(cell);
    });
    // Whatever is said of a sheet that is not here: its figures are of that one.
    if (at.is === 'absent') unknown = null;
    else if (unknown !== null && at.is !== 'sheet') unknown = NO_SHEET;
    return { at, said, unknown, isSkipped };
  }

  /** The sheet a cell names, whether or not the file has it. */
  private sheetOf(cell: string): Meaning {
    const names = partsOf(cell).flatMap(({ words }) => (words === '' ? [] : [words]));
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
    areRowsOfSheet: boolean,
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
    const names = partsOf(heading).flatMap((part) => (part.words === '' ? [] : [part.words]));
    const { meaning, unknown } = this.label(names, at, 'amounts');
    const { at: sheet, isExact: _exact, isAll: _all, isRemark: _remark, ...own } = meaning;
    if (unknown.length > 0) {
      if (isOfFigures(words)) return plain;
      if (isOwn) return NO_MEANING;
      return at.is === 'sheet'
        ? `The sheet "${at.sheet.name}" has no amounts called "${heading}".`
        : NO_SHEET;
    }
    if (own.measure === ROW_COUNT && isOwn) {
      // The rows with an amount are not the rows of the sheet, unless they stand before what is added up.
      const { day, vehicle, side } = said;
      return areRowsOfSheet
        ? {
            at,
            said: {
              measure: ROW_COUNT,
              ...(day === undefined ? {} : { day }),
              ...(vehicle === undefined ? {} : { vehicle }),
              ...(side === undefined ? {} : { side }),
            },
          }
        : null;
    }
    if (own.measure !== undefined && isOwn) return NO_MEANING;
    return { at: sheet ?? at, said: { ...said, ...own } };
  }

  /**
   * A line that stands under no headings: what each cell looks like. Of two names before the
   * figures the first is the sheet, whether or not the file has it. A name too many may be a
   * vehicle or a day: a total of a part, and not of the sheet.
   */
  private bareLine(cells: readonly string[]): void {
    const isYear = (i: number): boolean =>
      /^(?:19|20)\d\d$/.test(cells[i] ?? '') && figuresOf(cells[i + 2] ?? '').length > 0;
    const begin = cells.findIndex((cell, i) => figuresOf(cell).length > 0 && !isYear(i));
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

  /** Puts the totals of a line in their places, or says why they have none. */
  private placeAll(line: string, found: readonly Found[], rank: Record<Side, number>): void {
    const whys = new Set(
      found.flatMap((total) => (total.isUnclear ? TWO_FIGURES : (this.place(total, rank) ?? []))),
    );
    for (const why of whys) this.miss(line, why);
  }

  /** Puts a total in its place. Gives back why it has none. */
  private place({ at, said, given }: Found, rank: Record<Side, number>): string | null {
    if (at.is === 'unsaid') return NO_SHEET;
    if (at.is === 'all') return OF_ALL_SHEETS;
    if (at.is === 'absent') {
      this.elsewhere.add(at.name);
      return null;
    }
    const side = given.source === '' ? 'workbook' : 'source';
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
    if (own === undefined) return `Nothing is read from the sheet "${sheet.name}".`;
    const { whole: lines } = own;
    const { type = '', currency = '' } = said;
    // "Contributions" in a table by type and year: what is added up of a payment is its amount.
    const measure = said.measure ?? (type === '' ? '' : AMOUNT);
    if (measure === '') return NO_MEASURE;
    const part = this.partOf(sheet, said);
    if (typeof part === 'string') return part;
    if (measure === ROW_COUNT) {
      const currencies = new Set(lines.flatMap(({ place }) => place.currency ?? []));
      // How many rows are in one currency, or of one type, is no line here.
      if (type !== '') return ofPart(type);
      if (currency !== '' && said.unit === undefined && currencies.size > 1)
        return ofPart(currency);
      return { sheet: sheet.name, measure, ...part };
    }
    const [amount, another] = new Set(
      lines.flatMap(({ place }) => (place.measure === ROW_COUNT ? [] : [place.measure])),
    );
    const isAny = ANY_AMOUNT.test(measure);
    const isOnly = isAny && amount !== undefined && another === undefined;
    const found =
      this.measureOf(sheet, measure, type) ??
      (isOnly ? { measure: amount, called: measure } : null);
    if (found === null && isAny) return NO_MEASURE;
    const isNothing = Object.values(given).every((one) => (readTotal(one)?.value ?? '0') === '0');
    if (found === null || (type !== '' && found.type === undefined)) {
      if (isNothing && this.amountIn({ is: 'absent', name: kindName(sheet) }, measure) !== null)
        return null;
      const what = found === null ? `called "${measure}"` : `of the type "${type}"`;
      return `The sheet "${sheet.name}" has no amounts ${what}.`;
    }
    // Payments that are all of one type are the whole sheet, and none of another type say nothing.
    const { called: _called, ...what } = found;
    if (what.type === own.type) delete what.type;
    if (isNothing && !lines.some(({ place }) => place.type === what.type)) return null;
    // What a table gave comes again only in words that explain it.
    const isExplained = [...this.given.values()].some(
      ({ total, rank }) =>
        rank >= RANK.table.workbook &&
        total.sheet === sheet.name &&
        total.measure === what.measure &&
        total.date === part.date &&
        total.vehicle === part.vehicle,
    );
    if (isExplained && !isOfTable) return null;
    const known = [
      ...new Set(
        lines.flatMap(({ place }) =>
          place.measure === what.measure ? (place.currency ?? []) : [],
        ),
      ),
    ];
    const paid = this.currencyOf([currency, given.source, given.workbook], known);
    if (paid === null) {
      const which = listed(known.map((code) => (code === '' ? 'no currency' : code)));
      return `"${measure}" is in ${which} here, and the line does not say which.`;
    }
    return { sheet: sheet.name, ...what, currency: paid, ...part };
  }

  /** The day and the vehicle a total is of, where that is not all of the sheet, or why it has no place. */
  private partOf(
    sheet: BookSheet,
    { day, vehicle }: Said,
  ): Pick<TotalPlace, 'date' | 'vehicle'> | string {
    const by = sheet.kind === null ? {} : countedBy(sheet.kind);
    let date: string | null = null;
    if (day !== undefined && (by.day ?? by.date) !== undefined) {
      if (day.day === null) return `"${day.text}" is not read as a day.`;
      const isByYear = by.day === undefined;
      if (day.isYear !== isByYear)
        return `The sheet "${sheet.name}" is added up by ${isByYear ? 'year' : 'day'} here, and not for "${day.text}".`;
      date = isByYear ? day.day.slice(0, 4) : day.day;
    }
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

  /**
   * The amount of a sheet that some words name, with the type of the payments where they name that,
   * and the words that are its name.
   */
  private measureOf(
    sheet: BookSheet,
    text: string,
    ofType = '',
  ): (Pick<BookTotalGiven, 'measure' | 'type'> & { called: string }) | null {
    const { name, kind, columns } = sheet;
    if (kind === null) return null;
    const lines = this.totals.get(name)?.whole ?? [];
    const types = this.typesOf(sheet);
    const keyOfAll = ({ core, flags }: Heading): string => [core, ...flags].join('|');
    const own = columns.flatMap(({ field, heading }) =>
      isAmountOf(kind, field) ? [{ field, key: keyOfAll(readHeading(heading)) }] : [],
    );
    for (const called of sumsIn(text)) {
      const heading = readHeading(called);
      const [column] = own.filter(({ key }) => heading.core !== '' && key === keyOfAll(heading));
      // One of several columns that are added up here is a part of the amount.
      if (column !== undefined && own.filter(({ field }) => field === column.field).length > 1)
        return null;
      const named = amountsCalled(kind, called);
      if (column === undefined && named === null) continue;
      const measures = [...(column === undefined ? [] : [column.field]), ...(named ?? [])];
      const measure = measures.find((key) => lines.some(({ place }) => place.measure === key));
      const type = typeCalled(types, [ofType, ...measures]);
      if (measure === undefined && type === null) break;
      return { measure: measure ?? 'amount', ...(type === null ? {} : { type }), called };
    }
    const called = formsOf(text).find((form) => typeCalled(types, [form]) !== null);
    const type = called === undefined ? null : typeCalled(types, [called]);
    return called === undefined || type === null ? null : { measure: 'amount', type, called };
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
}

/** The type among some that a word or a field stands for: "contributions" is one. */
function typeCalled(types: readonly string[], words: readonly string[]): string | null {
  const keys = words.map(headingKey).filter((key) => key !== '');
  return types.find((type) => keys.includes(headingKey(type.split('.').at(-1) ?? ''))) ?? null;
}

/** What a sheet of its kind is called in the entry workbook. */
const kindName = ({ kind }: BookSheet): string =>
  kind === null ? '' : BOOK_KIND_SPECS[kind].plural;

/** Reads a pasted list of totals against the totals of a file, line by line. */
export function readTotalsList(text: string, totals: ControlTotals): TotalsList {
  const list = new ListReader(totals).read(text);
  const [name, another] = list.elsewhere;
  // A list of one sheet, for a file with one sheet, is of that one, whatever it calls it.
  const isOfIt =
    list.given.length === 0 &&
    name !== undefined &&
    another === undefined &&
    totals.of().length === 1 &&
    kindOfWholeName(name) === null &&
    !ENTRY_NAMES.has(normalizeName(name));
  return isOfIt ? new ListReader(totals, normalizeName(name)).read(text) : list;
}
