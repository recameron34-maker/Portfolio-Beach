import type { BookKind } from '@pb/contracts';
import { datesIn, spanOf, upToDay } from './beside-name.js';
import { isOurs, isVehicleLike } from './contents.js';
import { measureOfLine } from './currency-in-title.js';
import { MADE_LABEL, UNIT_LABEL } from './heading-words.js';
import { headingKey, kindOfSheetName, oneDay, readHeading, timeAmong } from './headings.js';
import { pairInside } from './labels.js';
import {
  measureIn,
  NO_MEASURE,
  NO_ONE_CURRENCY,
  OF_A_RATE,
  SENTENCE_END,
  UNIT_WORDS,
  unmarked,
  upToValue,
} from './measures.js';
import type { Measure } from './measures.js';
import { wordsOfName } from './names.js';
import type { BookCell, BookGrid } from './reading.js';
import { isOfFigures } from './sheet-facts.js';
import type { Fact } from './sheet-facts.js';
import { isOfSheet } from './sheet-words.js';
import { filledIn } from './table.js';
import type { PlacedCell } from './table.js';
import { numberParts } from './values.js';
import type { Unit } from './values.js';

/*
 * What a workbook says once for all its sheets (decision 0041, D51): "All figures in USD thousands
 * unless stated otherwise" on the cover, "Quarter ended | 2026-09-30" over the contents, "1. All
 * figures are in EUR m." among the notes. It holds for the sheets that do not say it themselves,
 * and each fact keeps the page and the cell it stands in, so a person can look. A page says much
 * that is of something else, the day a committee meets or the currency of one fund, so a line
 * counts only where every word of it is accounted for.
 */

/* ---- Pages ---- */

/** Pages that speak of the workbook they are in. */
const PAGES: ReadonlySet<string> = new Set(
  (
    'cover coversheet front title summary overview contents content index toc readme read about ' +
    'introduction intro notes note info information basis legend key guide instructions instruction ' +
    'start home main general parameters settings setup assumptions inputs definitions definition ' +
    'disclaimer remarks comments conventions deckblatt inhalt ubersicht hinweise erlauterungen ' +
    'sommaire couverture lisez portada indice'
  ).split(' '),
);
/** Words that stand beside those: "Read me first", "Notes to the report". */
const BESIDE_PAGES: ReadonlySet<string> = new Set(
  (
    'me first page sheet tab here the a an and or to of this book workbook file pack report deal ' +
    'fund quarterly important please how use it preparation presentation reporting moi'
  ).split(' '),
);
function isPageOfAll(name: string): boolean {
  const words = wordsOfName(name).filter((word) => !/^\d+$/.test(word));
  return (
    words.some((word) => PAGES.has(word)) &&
    words.every((word) => PAGES.has(word) || BESIDE_PAGES.has(word))
  );
}

/** How far down a page is read, and a sheet judged. */
const [LINES, JUDGED] = [60, 200];
/** A sheet of so few lines with one cell each is a page, whatever it is called. */
const FEW_LINES = 8;
/** Lines so near the top are titles; "EUR" alone further down is the heading of something. */
const TITLES = 5;

/** Whether a cell is a figure, and no date, year, number of a page or number of a point. */
function isFigure({ kind, text, percent }: BookCell): boolean {
  if (kind !== 'number' && kind !== 'text') return false;
  if (percent) return true;
  if (/^\s*(?:\d{1,2}|(?:19|20)\d{2})\.?\s*$/.test(text)) return false;
  return kind === 'number' || (/\d/.test(text) && numberParts(text) !== null);
}
/** Whether a sheet has figures of its own, so that a unit over them can be the unit of those alone. */
function holdsFigures(grid: BookGrid): boolean {
  let found = 0;
  for (const row of grid.rows.slice(0, JUDGED))
    for (const cell of row) if (isFigure(cell) && ++found > 1) return true;
  return false;
}
/** Whether a sheet is a few lines of words, one under the other. */
function isFewLines(grid: BookGrid): boolean {
  const filled = grid.rows.map((_, row) => filledIn(grid, row).length).filter((held) => held > 0);
  return filled.length <= FEW_LINES && filled.every((held) => held === 1);
}

/* ---- What a line is about ---- */

/** Words that say no more than that figures are meant, and all of them. */
const OF_ALL: ReadonlySet<string> = new Set(
  (
    'all amount figure value number data everything money monetary currency reporting base functional ' +
    'presentation workbook book file pack report sheet tab page table total unit scale denomination ' +
    'summary overview cover backup ' +
    'quarterly monthly annual alle angabe angaben betrag betrage zahl zahlen wert werte stand montant ' +
    'montants chiffre chiffres'
  ).split(' '),
);
/** Words that only hold a line together. */
const BETWEEN: ReadonlySet<string> = new Set(
  (
    'the to in into of and or are is be were was as at on per for by from with a an this these our each ' +
    'both throughout here below above otherwise also shown stated expressed presented reported given ' +
    'quoted written displayed denominated converted translated nearest rounded full whole actual us ' +
    'unaudited audited ' +
    'estimated preliminary final quarter month months year half period ended ending end date day ' +
    'which that ' +
    'sind ist zum per en les tous toutes'
  ).split(' '),
);
/** Whether a word only holds a line together: "of", and "quarter-end" by both of its parts. */
const isBetween = (word: string): boolean =>
  word
    .toLowerCase()
    .split('-')
    .every((part) => BETWEEN.has(part));
const isMeasureWord = (word: string): boolean => {
  if (/^[\d.,'\u2019]+$/.test(word)) return true;
  const { unit, currency } = readHeading(word);
  return unit !== null || currency !== null;
};
/** The words of a line that say what it is about, without its measure and the words between. */
const subjectIn = (text: string): string[] =>
  text
    .replace(NO_ONE_CURRENCY, ' ')
    .split(/[^\p{L}\p{N}$\u20ac\u00a3\u00a5&.,'\u2019-]+/u)
    .map((word) => unmarked(word, ".,'\u2019-"))
    .filter((word) => word !== '' && !isMeasureWord(word) && !isBetween(word));

/** The records that a word for one sort of list is said of. */
const SAID_OF: Partial<Record<BookKind, readonly BookKind[]>> = {
  holding: ['holding', 'security', 'mark', 'statement', 'fund_holding'],
  commitment: ['commitment', 'client_commitment', 'commitment_plan'],
  client_commitment: ['client_commitment'],
  cash_flow: ['cash_flow', 'notice'],
  notice: ['notice', 'cash_flow'],
  mark: ['mark', 'statement', 'holding', 'fund_holding', 'commitment'],
  statement: ['statement', 'mark'],
  quarter: ['quarter'],
  deal: ['deal', 'base_case', 'base_case_year'],
  base_case: ['base_case', 'base_case_year'],
};
/** Words for lists that no sheet is called by alone. */
const LISTS: ReadonlyMap<string, BookKind> = new Map(
  (
    [
      ['cash_flow', 'payment|call|distribution|call and distribution|cash|movement|wire|cash item'],
      ['holding', 'co-investment|direct|cost|portfolio'],
      ['quarter', 'company|operating figure|kpi|company account|company data|operating data'],
      ['quarter', 'management account|financial|revenue|company financial|operating metric'],
      ['mark', 'nav|fair value|market value|mark to market|valuation'],
      ['commitment', 'fund commitment|unfunded'],
    ] as const
  ).flatMap(([kind, words]) => words.split('|').map((word) => [headingKey(word), kind] as const)),
);

/** What a line holds for: all sheets, some sorts of records, the sheets it names. */
interface Of {
  kinds: ReadonlySet<BookKind>;
  sheets: ReadonlySet<string>;
}
const OF_ALL_SHEETS: Of = { kinds: new Set(), sheets: new Set() };
const isOfAll = ({ kinds, sheets }: Of): boolean => kinds.size === 0 && sheets.size === 0;

/** What some words name: all, or lists that are known; null where a word of them is of something else. */
function namedBy(words: readonly string[], sheets: ReadonlySet<string>): Of | null {
  const rest = words.filter(
    (word) => !OF_ALL.has(headingKey(word)) && !OF_ALL.has(word.toLowerCase()),
  );
  if (rest.length === 0) return OF_ALL_SHEETS;
  const key = headingKey(rest.join(' '));
  // "Demo Summit commitments" are those of one fund, and "fund commitments" all of them.
  const kind =
    LISTS.get(key) ??
    (rest.every((word) => isOfSheet(word)) ? kindOfSheetName(rest.join(' ')) : null);
  const kinds = kind === null ? [] : (SAID_OF[kind] ?? []);
  const named = [key, headingKey(words.join(' '))].filter((one) => sheets.has(one));
  return kinds.length === 0 && named.length === 0
    ? null
    : { kinds: new Set(kinds), sheets: new Set(named) };
}
/** The same of several phrases together: "Commitments and NAV". */
function namedByAll(
  phrases: readonly (readonly string[])[],
  sheets: ReadonlySet<string>,
): Of | null {
  const [kinds, own] = [new Set<BookKind>(), new Set<string>()];
  let [every, known] = [phrases.length === 0, true];
  for (const phrase of phrases) {
    const of = namedBy(phrase, sheets);
    if (of === null) known = false;
    else if (isOfAll(of)) every = true;
    for (const kind of of?.kinds ?? []) kinds.add(kind);
    for (const sheet of of?.sheets ?? []) own.add(sheet);
  }
  if (!known) return null;
  // "Quarterly report, commitments" is of those, and "all amounts" beside them of everything.
  return every && kinds.size === 0 && own.size === 0 ? OF_ALL_SHEETS : { kinds, sheets: own };
}

/* ---- What a line says ---- */

/** "Unless stated otherwise," at the beginning, with its comma or without. */
const UNLESS_FIRST =
  /^(?:unless|except(?: where| as)?)\b(?:(?:\s+(?:otherwise|stated|noted|indicated|specified|marked|shown|it|is|are|they))+\s*[,:]?|[^,;]*[,;])\s*/i;
/** Where a sentence leaves something out. */
const EXCEPT = /\b(?:unless|except(?:ing| for)?|excluding|other than|apart from|save for)\b/i;
/** What an exception says that leaves out no list: "unless stated", "except per share data", "except where marked". */
const LEAVES_NOTHING_OUT =
  /^(?:for )?(?:(?:it is |they are |is |are )?(?:otherwise|stated|noted|indicated|specified|shown|marked|labell?ed|mentioned)\b|(?:where|when|as|if)\b|(?:an?(?:other)?|the|its) (?:sheet|tab|heading|column|title|note|page|table|currency|unit)s?\b|per[- ](?:share|unit)|shares?\b|ratios?\b|multiples?\b|percent|%|moic|irr|tvpi|dpi|headcount|employees|staff|number of )/i;
/** "All amounts", "everything": of the workbook, wherever it stands on the page. */
const SPEAKS_OF_ALL =
  /\b(?:all|everything|throughout|alle|tous|toutes)\b|\bunless\b|\b(?:workbook|this (?:file|book|pack|report))\b/i;
/** What makes a line a sentence: "All fees are in EUR" is no title of a table of them. */
const IS_SENTENCE = /\b(?:is|are|was|were|be|all|sind|ist)\b/i;
/** Amounts written out: "USD in full". "Paid in full" is of a payment, and has no currency beside it. */
const IN_FULL = /\sin full\b/i;
/** "Rounded to the nearest thousand" says how exact the amounts are, and not what they are written in. */
const ROUNDED = /\b(?:round\w*|nearest)\b/i;
/** An amount in a line is of what the line is about: "a sleeve in EUR, 25m minimum". */
const AN_AMOUNT =
  /(?:^|[^\d.,'\u2019])(?!0{2,3}\b)\d[\d.,]*\s?(?:k|m|mm|mn|bn|million|billion|thousand)?\b/i;

/** Days that are of something else than the figures, by the words of the line. */
const OF_ANOTHER_DAY =
  /\b(?:committees?|meetings?|board|ic|agenda|minutes|vote|session|call|visit|signed|agreed|sitzung|gremium)\b/i;
/** And however the day is put beside them: "FX rates as of 30 September 2026", "Draft as of 12 November". */
const OF_ANOTHER_THING =
  /\b(?:rates?|fx|index|indices|benchmarks?|prior|previous|before|earlier|last|next|upcoming|expected|planned|plan|target|budget|forecast|comparatives?|comparison|status|draft|deadline)\b/i;
/** What says that the figures are of a day, whatever else the line is about. */
const PLAINLY =
  /\b(?:as (?:of|at)|end(?:ed|ing)|(?:valuation|reporting|nav|cut-?off) date|stand)\b/i;
/** What makes a day the end or the start of something: "Paid in full by 30 September 2026". */
const IS_LIMIT = /\b(?:by|until|till|before|after|since|bis)\s+(?:the\s+)?$/i;
/** Labels of the day of the figures. */
const OF_DAY =
  /^(?:(?:reporting|report|valuation|nav|balance sheet|as[- ]of|as[- ]at|statement|cut-?off|effective) (?:date|day)|date|as (?:of|at)|(?:quarter|period|month|year|half[- ]year)(?:[- ]end(?:ed|ing)?)?(?: date)?|reporting (?:period|quarter)|stand|stichtag)$/i;
/** Labels of a currency that is not the one the amounts of the workbook are in. */
const OF_ANOTHER_CURRENCY =
  /\b(?:local|foreign|invest\w*|deal|transaction|hedg\w*|commitment|target|other|second|from|to|convert\w*)\b/i;

/** One statement of a page. */
interface Said {
  from: string;
  /** Its own words, for a question. */
  words: string;
  of: Of;
  /** What it leaves out. */
  except: Of;
  /** It leaves out something no list is called by, so that nobody can say what it holds for. */
  isOpen: boolean;
  /** It is what a list is left out of, and nothing says what holds for that instead. */
  isLeftOut: boolean;
  /** It says itself that a sheet can say something else. */
  isUnless: boolean;
  /** It speaks of all the amounts of the workbook, and not of those beside it alone. */
  isOfEvery: boolean;
  /** It says of what it is: "EUR" alone in a row does not. */
  isBare: boolean;
  measure: Measure;
  day: string | null;
  /** A day that could be the one of the figures, of which the line does not say so. */
  otherDay: string | null;
}

/** The measure of a part of a line; a rate, an amount and how something is rounded are none. */
function measureOfPart(text: string): Measure {
  if (ROUNDED.test(text) || OF_A_RATE.test(text) || AN_AMOUNT.test(text)) return NO_MEASURE;
  if (!IN_FULL.test(text)) return measureOfLine(text);
  // "Payments in full USD" is "Payments in USD", and "USD in full" is USD.
  const { currency } = measureIn(
    text
      .trim()
      .replace(/\sin full(?=\s)/i, ' in')
      .replace(IN_FULL, ' '),
  );
  return currency === null ? NO_MEASURE : { ...NO_MEASURE, unit: '1', currency };
}

/** The first measure of several parts: "Payments, which are in full USD". */
function measureOfParts(parts: readonly string[], whole: string): Measure {
  for (const part of parts) {
    const measure = measureOfPart(daysIn(part, whole).rest);
    if (Object.values(measure).some((one) => one !== null)) return measure;
  }
  return NO_MEASURE;
}
/**
 * What holds for the lists that a line leaves out. "EUR thousands, except payments" speaks of the
 * thousands: the euros stay. "In EUR, except payments" leaves the currency open, unless it says it.
 */
function measureOfLeft(own: Measure, left: Measure): Measure {
  const isOfUnit = own.unit !== null || left.unit !== null;
  return { ...left, currency: left.currency ?? (isOfUnit ? own.currency : null) };
}

/** The days of a line that its figures can be of, the ones that are of something else, and the text without them. */
function daysIn(text: string, whole: string): { days: string[]; rest: string } {
  const { dates, words } = datesIn(text);
  const days: string[] = [];
  let rest = text;
  const cut = (own: readonly string[]): void => {
    const [start, end] = spanOf(rest, own);
    if (start >= 0) rest = `${upToDay(rest, start)} ${rest.slice(end)}`;
  };
  const isOther =
    OF_ANOTHER_THING.test(whole) || (OF_ANOTHER_DAY.test(whole) && !PLAINLY.test(whole));
  const file = (day: string, said: string, own: readonly string[]): void => {
    const [start] = spanOf(text, own);
    if (!isOther && isOfFigures(said, day) && !IS_LIMIT.test(text.slice(0, Math.max(start, 0))))
      days.push(day);
  };
  const time = timeAmong(words);
  const end = time === null ? null : oneDay(time.last.parts);
  if (time !== null && end !== null) {
    const own = words.slice(time.at, time.at + time.length);
    file(end, `${whole} period`, own);
    cut(own);
    return { days, rest };
  }
  for (const { text: date, parts } of dates) {
    const day = oneDay(parts);
    // A whole year is what a plan is for, and no day.
    const own = date.split(' ');
    if (day !== null && !/^(?:fy|cy|year)\W?\d+$/i.test(date))
      file(day, parts.period === null ? whole : `${whole} period`, own);
    cut(own);
  }
  return { days, rest };
}

/** The parts of a sentence that each can say something: "USD million", "positions at 30 September 2026". */
const partsOf = (text: string): string[] =>
  text
    .split(/,(?!\d|\s+(?:19|20)\d{2}\b)|[|;]| [-\u2013\u2014] |:\s| (?:and|und|et) |[()[\]]/)
    .map((part) => part.trim())
    .filter((part) => part !== '');

/** Whether some words name whom the figures of a workbook are of: one of our vehicles. */
const isWhose = (name: string): boolean => isOurs(name) || isVehicleLike(name);

/** The page a line stands on, and where. */
interface At {
  from: string;
  sheets: ReadonlySet<string>;
  /** It stands at the top, where a title does. */
  isTitle: boolean;
}

/** Reads one sentence of a page, or what stands beside a label on it. */
function saidIn(sentence: string, { from, sheets, isTitle }: At, label = ''): Said[] {
  const whole = `${label} ${sentence}`.trim();
  const text = sentence.replace(UNLESS_FIRST, '');
  const found = EXCEPT.exec(text);
  const own = found === null ? text : text.slice(0, found.index);
  const left =
    found === null ? '' : unmarked(text.slice(found.index + found[0].length).trim(), ' .()');
  const isPlain = left === '' || LEAVES_NOTHING_OUT.test(left);
  const except = isPlain ? OF_ALL_SHEETS : namedByAll(partsOf(left).map(subjectIn), sheets);
  const isKnown = except !== null && !isOfAll(except);
  // In a list of the sheets a line is the name of one, and speaks of that alone: "Holdings (EUR)".
  const key = headingKey(whole);
  const ofOwn =
    sheets.has(key) && subjectIn(whole).length > 0
      ? { kinds: OF_ALL_SHEETS.kinds, sheets: new Set([key]) }
      : null;
  const said: Said[] = [];
  // What a part is about can stand in the one before it: "Positions at 30 September 2026, USD million".
  let phrases = label === '' ? [] : [subjectIn(label)];
  let isCarried = phrases.length > 0;
  for (const part of partsOf(own)) {
    const { days, rest: all } = daysIn(part, whole);
    const rest = upToValue(all);
    const measure = measureOfPart(rest);
    const says = days.length > 0 || Object.values(measure).some((one) => one !== null);
    const here = subjectIn(rest);
    if (here.length > 0) phrases = isCarried ? [...phrases, here] : [here];
    isCarried = !says;
    if (!says) continue;
    const of = ofOwn ?? namedByAll(phrases, sheets);
    // "Returns at 30 September 2026, USD m" is said of a table under it, and its day of them all.
    const isOfTable =
      of === null &&
      isTitle &&
      !IS_SENTENCE.test(whole) &&
      phrases.flat().every((word) => isOfSheet(word));
    // A title names whose figures the workbook holds, and the day beside it is theirs.
    const isNamed = isTitle && isWhose(phrases.flat().join(' '));
    const [day = null, another] = [...new Set(days)];
    const isDay = another === undefined && (of !== null || isOfTable || isNamed);
    const one: Said = {
      from,
      words: unmarked(sentence.trim(), ' .'),
      of: of ?? OF_ALL_SHEETS,
      except: except ?? OF_ALL_SHEETS,
      isOpen: !isPlain && !isKnown,
      isLeftOut: false,
      isUnless: text !== sentence || /\bunless\b|\bexcept (?:where|as)\b/i.test(sentence),
      isOfEvery: of !== null && SPEAKS_OF_ALL.test(whole),
      isBare: phrases.length === 0,
      measure: of === null && !isOfTable && !isNamed ? NO_MEASURE : measure,
      day: isDay ? day : null,
      otherDay: isDay ? null : day,
    };
    said.push(one);
    if (except === null || !isKnown || one.measure === NO_MEASURE) continue;
    const other = measureOfLeft(measure, measureOfParts(partsOf(left), whole));
    said.push({
      ...one,
      of: except,
      except: OF_ALL_SHEETS,
      isLeftOut: measure.currency !== null && other.currency === null,
      measure: other,
      day: null,
      otherDay: null,
    });
  }
  return said;
}

/** Whether a label is one for the unit or the currency of the amounts. */
const isOfMeasure = (label: string): boolean =>
  UNIT_LABEL.test(label) ||
  /\b(?:units?|scale|denominations?)$/i.test(label) ||
  (/\bcurrency\b/.test(readHeading(label).key) && !OF_ANOTHER_CURRENCY.test(label));

/** Reads what stands beside a label: "Currency | EUR", "Quarter ended | 2026-09-30", "Positions | USD m". */
function besideLabel(label: string, value: string, at: At): Said[] {
  if (!OF_DAY.test(label)) return saidIn(value, at, label);
  // "Date" alone can be the day somebody wrote the sheet, so it is taken as any day in a title.
  const lead = /^date$/i.test(label) ? '' : 'as of';
  return saidIn(value, at, lead).map((one) => ({ ...one, measure: NO_MEASURE }));
}

/** "1. ", "(2) ", "- " before a point, and "Note: ". */
const POINT =
  /^(?:\(?(?:\d{1,2}|[a-z])[.)]\s+|[-*\u2022]\s+)?(?:(?:please )?notes?:\s+|n\.?b\.?:?\s+)?/i;
/** The sentences of a cell, each without the number of its point. */
const sentencesOf = (text: string): string[] =>
  text
    .split(/\n/)
    .map((line) => line.replace(POINT, ''))
    .flatMap((line) => line.split(SENTENCE_END))
    .flatMap((line) => line.split(/;\s/))
    .map((line) => line.trim())
    .filter((line) => line !== '');

/** Reads the text of one cell: each sentence, and a label with its value in one. */
const readText = (text: string, at: At): Said[] =>
  sentencesOf(text).flatMap((sentence) => {
    const { label = '', value = '' } = pairInside(sentence) ?? {};
    if (MADE_LABEL.test(label)) return [];
    return OF_DAY.test(label) || isOfMeasure(label)
      ? besideLabel(label, value, at)
      : saidIn(sentence, at);
  });

/** Reads one row of a page: a text of its own, or labels with what stands beside them. */
function readLine(cells: readonly PlacedCell[], page: string, at: Omit<At, 'from'>): Said[] {
  const [first, second] = cells;
  const from = (place: string): string => `${place} of "${page}"`;
  if (first === undefined) return [];
  if (second === undefined) return readText(first.cell.text, { ...at, from: from(first.at) });
  const labelOf = ({ cell }: PlacedCell): string => unmarked(cell.text.trim(), ': ');
  if (cells.some((one) => MADE_LABEL.test(labelOf(one)))) return [];
  const said: Said[] = [];
  for (let i = 0; i < cells.length; i += 1) {
    const [one, next] = [cells[i], cells[i + 1]];
    if (one === undefined) continue;
    const label = labelOf(one);
    const isPair = OF_DAY.test(label) || isOfMeasure(label);
    // "Positions | USD m" is said of those, where the row holds nothing else.
    const isList = cells.length === 2 && i === 0 && !isPair && isListOf(label, at.sheets);
    if (next !== undefined && one.cell.kind === 'text' && (isPair || isList)) {
      const place = `${from(next.at)}, beside "${label}"`;
      said.push(...besideLabel(label, next.cell.text, { ...at, from: place }));
      i += 1;
    } else if (one.cell.kind === 'text' && SPEAKS_OF_ALL.test(one.cell.text))
      said.push(...readText(one.cell.text, { ...at, from: from(one.at) }));
  }
  return said;
}
/** Whether a label names a sort of list, or one of the sheets. */
function isListOf(label: string, sheets: ReadonlySet<string>): boolean {
  const words = subjectIn(label);
  const of = words.length === 0 ? null : namedBy(words, sheets);
  return of !== null && !isOfAll(of);
}

/** All that a page says of the sheets. */
function readPage(grid: BookGrid, sheets: ReadonlySet<string>): Said[] {
  const said: Said[] = [];
  let lines = 0;
  for (let row = 0; row < Math.min(LINES, grid.rows.length); row += 1) {
    const cells = filledIn(grid, row).filter(({ cell }) => cell.kind !== 'error');
    if (cells.length === 0) continue;
    lines += 1;
    if (cells.some(({ cell }) => isFigure(cell))) continue;
    const isTitle = lines <= TITLES;
    for (const one of readLine(cells, grid.name, { sheets, isTitle }))
      // "EUR" alone further down is the heading of what stands under it.
      if (isTitle || !one.isBare) said.push(one);
  }
  // Two of them on one page are the headings of a list by currency.
  const bare = new Set(said.flatMap(({ isBare, measure }) => (isBare ? [measure.currency] : [])));
  bare.delete(null);
  return bare.size > 1 ? said.filter(({ isBare }) => !isBare) : said;
}

/* ---- For a sheet ---- */

/** A unit that a page of the workbook states, with where it stands; null where it is none that is known. */
export interface UnitSaid extends Fact {
  unit: Unit | null;
  /** It leaves something out, and nobody can say whether that is this sheet. */
  isOpen: boolean;
  /** The page says itself that a sheet can have another. */
  isUnless: boolean;
}
export interface CurrencySaid extends Fact {
  isUnless: boolean;
}
/** What is said of the currency and leaves it open, with what it does not say. */
export interface NoCurrencySaid extends Fact {
  but: string | null;
}
/** What the pages of a workbook say of a sheet that does not say it itself. */
export interface SaidElsewhere {
  /** The units they state, each once: one can be taken, and two make a question. */
  units: readonly UnitSaid[];
  /** The unit over the own table of a summary, which other sheets need not have. */
  unitOfItsOwn: Fact | null;
  currencies: readonly CurrencySaid[];
  /** What is said of the currency and names none, or not for which sheets. */
  noCurrency: NoCurrencySaid | null;
  days: readonly Fact[];
  /** A day that stands on a page and is not said to be of the figures: it is only ever offered. */
  otherDay: Fact | null;
}
/** What a page does not say that leaves something out which no list is called by. */
export const LEAVES_OUT = 'not whether this sheet is left out';
export const NOTHING_ELSEWHERE: SaidElsewhere = {
  units: [],
  unitOfItsOwn: null,
  currencies: [],
  noCurrency: null,
  days: [],
  otherDay: null,
};

/** The facts of each value, the first of them. */
function each<T extends Fact>(facts: readonly T[]): T[] {
  const found = new Map<string, T>();
  for (const fact of facts) if (!found.has(fact.value)) found.set(fact.value, fact);
  return [...found.values()];
}

/** A page with what it says. */
interface Page {
  name: string;
  said: readonly Said[];
  /** It has figures of its own, so that a unit over them is of those. */
  hasOwn: boolean;
}

/** What the pages of a workbook say of its sheets. */
export class WorkbookFacts {
  private readonly pages: readonly Page[];

  /** `today` is the day it is: figures are of no day that is still to come. */
  constructor(
    grids: readonly BookGrid[],
    private readonly today?: string,
  ) {
    const sheets = new Set(grids.map(({ name }) => headingKey(name)));
    this.pages =
      grids.length < 2
        ? []
        : grids.flatMap((grid) => {
            if (grid.hidden?.sheet === true) return [];
            const [isCalled, hasOwn] = [isPageOfAll(grid.name), holdsFigures(grid)];
            // A sheet of another name is a page where it is only words, and speaks of all.
            if (!isCalled && hasOwn) return [];
            const isPage = isCalled || isFewLines(grid);
            const said = readPage(grid, sheets).filter((one) => isPage || one.isOfEvery);
            return said.length === 0 ? [] : [{ name: grid.name, said, hasOwn }];
          });
  }

  /** What they say of the records of a kind on a sheet. */
  of(name: string, kind: BookKind): SaidElsewhere {
    const key = headingKey(name);
    const names = ({ kinds, sheets }: Of): boolean => kinds.has(kind) || sheets.has(key);
    const all = this.pages.flatMap((page) =>
      page.name === name
        ? []
        : page.said.flatMap((one) =>
            (isOfAll(one.of) || names(one.of)) && !names(one.except)
              ? [{ ...one, isOwn: page.hasOwn && !one.isOfEvery }]
              : [],
          ),
    );
    if (all.length === 0) return NOTHING_ELSEWHERE;
    /** What is said of this sheet, or of its sort of list, counts before what is said of all. */
    const nearest = <T>(pick: (one: (typeof all)[number]) => readonly T[]): T[] => {
      const near = all.filter(({ of }) => !isOfAll(of)).flatMap(pick);
      return near.length > 0 ? near : all.filter(({ of }) => isOfAll(of)).flatMap(pick);
    };
    const units = nearest(({ measure, words, from, isOwn, isOpen, isUnless }): UnitSaid[] => {
      const { unit, oddUnit } = measure;
      if (isOwn || (unit === null && oddUnit === null)) return [];
      if (unit === null || isOpen) return [{ unit: null, value: words, from, isUnless, isOpen }];
      return [{ unit, value: UNIT_WORDS[unit], from, isUnless, isOpen }];
    });
    const [unitOfItsOwn = null] = all.flatMap(({ measure: { unit }, from, isOwn }) =>
      isOwn && unit !== null ? [{ value: UNIT_WORDS[unit], from }] : [],
    );
    const currencies = nearest(({ measure: { currency }, from, isOpen, isUnless }) =>
      currency === null || isOpen ? [] : [{ value: currency, from, isUnless }],
    );
    const [noCurrency = null] = nearest(
      ({ measure, words, from, isOpen, isLeftOut }): NoCurrencySaid[] => {
        const isSaid = isOpen && measure.currency !== null;
        if (measure.noCurrency === null && !isSaid && !isLeftOut) return [];
        const but = isSaid ? LEAVES_OUT : isLeftOut ? 'not what this sheet is in' : null;
        return [{ value: words, from, but }];
      },
    );
    const isPast = (day: string): boolean => this.today === undefined || day <= this.today;
    const days = nearest(({ day, from }) =>
      day === null || !isPast(day) ? [] : [{ value: day, from }],
    );
    const [otherDay = null] = all.flatMap(({ otherDay: day, from }) =>
      day === null || !isPast(day) ? [] : [{ value: day, from }],
    );
    const known = new Set(units.flatMap(({ unit }) => (unit === null ? [] : [unit])));
    return {
      // One that says it in full settles another that leaves something open.
      units: each(known.size > 0 ? units.filter(({ unit }) => unit !== null) : units),
      unitOfItsOwn,
      currencies: each(currencies),
      noCurrency: currencies.length > 0 ? null : noCurrency,
      days: each(days),
      otherDay,
    };
  }
}
