import type { BookKind } from '@pb/contracts';
import { withoutAfter } from './after-a-day.js';
import { headingKey, keyOf, wordsOf } from './heading-key.js';
import { byNumber, byParts, isSlip, loosely } from './heading-parts.js';
import type { Look } from './heading-parts.js';
import { dayIn, piecesOf, readHeading } from './heading-text.js';
import type { Heading } from './heading-text.js';
import {
  BY_KIND,
  COUNTS_THEM,
  FLAG_REASONS,
  HEADS_A_COLUMN,
  HOW_MANY,
  ID_OF,
  IGNORABLE,
  IGNORABLE_ON_STATEMENTS,
  LEFT_OUT,
  LEFT_OUT_EVERYWHERE,
  OF_ONE_PERIOD,
  PART_OF_A_YEAR,
  PIVOT_FIGURES,
  PIVOT_ROWS,
  RUNNING,
  SHARED,
  SHEET_NAMES,
  WORKED_OUT,
} from './heading-words.js';
import type { NamedParty } from './heading-words.js';
import { READ_KINDS, bookField, readFieldsOf } from './kinds.js';
import type { BookField, BookFieldType } from './kinds.js';
import { rateHeading } from './rate-words.js';
import { withoutFirstDay } from './opening-day.js';
import { apartFromTime } from './part-of-a-year.js';
import { signsOfHeading } from './sign-words.js';
import { lastTime } from './values.js';

/*
 * What a heading means (decision 0041, D7). It is first taken apart (`heading-text.ts`): its unit,
 * its currency and its period say how to read the column, and what is left says what the column
 * is. That is then looked up in the written lists (`heading-words.ts`) and nowhere else.
 */

export { firstWord, headingKey } from './heading-key.js';
export {
  datesAmong,
  dayIn,
  nameIn,
  namesTwo,
  oneDay,
  onlyDay,
  piecesOf,
  readHeading,
  timeAmong,
  wordsBeside,
} from './heading-text.js';
export type { DateAmong, DayNamed, Heading, TimeAmong } from './heading-text.js';

/* ---- Whose IDs ---- */

const idKeys = new Map(
  (Object.entries(ID_OF) as [NamedParty, string][]).flatMap(([party, words]) =>
    words.split('|').map((word): [string, NamedParty] => [headingKey(word), party]),
  ),
);
/** Whose IDs stand under a heading such as "Vehicle ID", or null when it is over no IDs of others. */
export const idsUnder = ({ key }: Heading): NamedParty | null => idKeys.get(key) ?? null;

/* ---- What a heading means ---- */

export interface HeadingMatch {
  /** The field; null for a column that is known and left out. */
  field: string | null;
  /** strong: a word of the list. weak: a word that means it when nothing better does. near: a slip of the pen away. */
  strength: 'strong' | 'weak' | 'near';
  /** Why it is left out, to follow "is not taken in: ". */
  reason?: string;
  /** It names a part of the field, which is added to the others unless a column gives the whole. */
  part?: true;
  /** It has words the lists do not, so its cells must bear it out (`heading-parts.ts`). */
  pieced?: true;
}

type Dictionary = ReadonlyMap<string, readonly HeadingMatch[]>;
const dictionaries = new Map<BookKind, Dictionary>();
/** The words of a dictionary by their first letter and length, each with its first match and its place. */
type ByStart = ReadonlyMap<string, readonly { key: string; first: HeadingMatch; place: number }[]>;
const starts = new WeakMap<Dictionary, ByStart>();

/** The words of one kind by their shared form. Built when first asked for, and kept. */
function dictionaryOf(kind: BookKind): Dictionary {
  const known = dictionaries.get(kind);
  if (known !== undefined) return known;
  const strong = new Map<string, HeadingMatch[]>();
  const weak = new Map<string, HeadingMatch[]>();
  const add = (words: string, match: HeadingMatch, into: Map<string, HeadingMatch[]>): void => {
    for (const word of words.split('|')) {
      const key = headingKey(word);
      const here = into.get(key);
      if (here === undefined) into.set(key, [match]);
      else if (!here.some(({ field }) => field === match.field)) here.push(match);
    }
  };
  const fields = readFieldsOf(kind);
  // The label a form and the blank workbook use comes first, before any word of the lists.
  for (const { key, label } of fields) add(label, { field: key, strength: 'strong' }, strong);
  for (const { key } of fields) {
    const [certain, loose, part] = BY_KIND[kind][key] ?? SHARED[key] ?? [];
    if (certain !== undefined) add(certain, { field: key, strength: 'strong' }, strong);
    if (part !== undefined) add(part, { field: key, strength: 'strong', part: true }, strong);
    if (loose !== undefined) add(loose, { field: key, strength: 'weak' }, weak);
    const party = bookField(kind, key)?.party;
    if (party !== undefined && party in ID_OF)
      add(ID_OF[party as NamedParty], { field: key, strength: 'weak' }, weak);
  }
  const words = new Map<string, HeadingMatch[]>(strong);
  for (const [key, matches] of weak) {
    const here = words.get(key) ?? [];
    words.set(key, [
      ...here,
      ...matches.filter((m) => !here.some(({ field }) => field === m.field)),
    ]);
  }
  for (const [text, reason] of [...(LEFT_OUT[kind] ?? []), ...LEFT_OUT_EVERYWHERE]) {
    for (const word of text.split('|')) {
      const key = headingKey(word);
      if (!words.has(key)) words.set(key, [{ field: null, strength: 'strong', reason }]);
    }
  }
  dictionaries.set(kind, words);
  return words;
}

/** The shortest words a slip of the pen is looked for in, and those long enough for two. */
const LONG_ENOUGH = 6;
const VERY_LONG = 10;

const startOf = (word: string, length: number): string => `${word.charAt(0)}${length}`;

/** The words of a dictionary by how they begin and how long they are. A large file has many to look for. */
function byStart(words: Dictionary): ByStart {
  const known = starts.get(words);
  if (known !== undefined) return known;
  const sorted = new Map<string, { key: string; first: HeadingMatch; place: number }[]>();
  let place = 0;
  for (const [key, [first]] of words) {
    place += 1;
    if (first === undefined) continue;
    const start = startOf(key, key.length);
    const here = sorted.get(start);
    if (here === undefined) sorted.set(start, [{ key, first, place }]);
    else here.push({ key, first, place });
  }
  starts.set(words, sorted);
  return sorted;
}

/** The entry one or two letters away from a word, when all such entries mean one field. */
function nearMatch(core: string, words: Dictionary): HeadingMatch | null {
  if (core.length < LONG_ENOUGH) return null;
  const allowed = core.length >= VERY_LONG ? 2 : 1;
  let found: { first: HeadingMatch; place: number } | null = null;
  for (let length = core.length - allowed; length <= core.length + allowed; length += 1) {
    for (const { key, first, place } of byStart(words).get(startOf(core, length)) ?? []) {
      if (!isSlip(core, key)) continue;
      if (found !== null && found.first.field !== first.field) return null;
      if (found === null || found.place < place) found = { first, place };
    }
  }
  return found === null ? null : { ...found.first, strength: 'near' };
}

/** A heading's core without the words that only fill it out. */
const shorterCore = (core: string, ignorable: ReadonlySet<string>): string =>
  keyOf(core.split(' ').filter((word) => !ignorable.has(word)));

/** "Fund sponsor" and "Sponsor fund" are the same words, and the last one says which it is. */
function byLastWord(matches: readonly HeadingMatch[], { text }: Heading): readonly HeadingMatch[] {
  const isEither = ['fund', 'sponsor'].every((key) => matches.some(({ field }) => field === key));
  if (!isEither) return matches;
  const last = wordsOf(text).findLast((word) => word !== 'name');
  return matches.filter(({ field }) => (field === 'fund') === (last === 'fund'));
}

/**
 * Fields whose words are told from others only by what the lists leave out of a heading: "Reply by"
 * and "Reply" are one word there, "Terms from" and "Terms", "Invested as of" and "Invested", and
 * "Closing" and "Closed", and a deal that closed on a day is not expected to close on it.
 */
const SAID_BY: Partial<Record<BookKind, Readonly<Record<string, (text: string) => boolean>>>> = {
  deal: {
    answerBy: (text) => /\b(?:by|due|deadline|required|needed)\b|\bbid date\b/i.test(text),
    termsFrom: (text) => /\b(?:from|per|source|according)\b/i.test(text),
    expectedClose: (text) => !/\bclosed\b/i.test(text),
  },
  fund: {
    investedAsOf: (text) => /\b(?:as (?:of|at)|date)\b/i.test(text),
    decidedBy: (text) => /\b(?:by|who|makers?|lead)\b/i.test(text),
  },
};
const asSaid = (
  kind: BookKind,
  matches: readonly HeadingMatch[],
  { text }: Heading,
): readonly HeadingMatch[] =>
  matches.filter(({ field }) => SAID_BY[kind]?.[field ?? '']?.(text) !== false);

/** What each heading was found to mean. Every step of the reading asks again, and of every name in a column. */
const meanings = new WeakMap<Heading, Map<BookKind, readonly HeadingMatch[]>>();

/** Every field a heading can mean in a kind, the likeliest first; empty when it is not known there. */
export function fieldsOfHeading(kind: BookKind, heading: Heading): readonly HeadingMatch[] {
  let known = meanings.get(heading);
  if (known === undefined) {
    known = new Map<BookKind, readonly HeadingMatch[]>();
    meanings.set(heading, known);
  }
  let found = known.get(kind);
  if (found === undefined) {
    const said = asSaid(kind, byLastWord(matchesOf(kind, heading), heading), heading);
    found = withoutAfter(heading.text, said);
    known.set(kind, found);
  }
  return found;
}

/** Its own words, then those of its lower line alone. */
const coresOf = ({ core, or = [] }: Heading): string[] =>
  [core, ...or].filter((words) => words !== '');

/** Looks words up in the lists of a kind, and again without the ones that only fill a heading out. */
function lookIn(kind: BookKind): Look {
  const words = dictionaryOf(kind);
  const ignorable = kind === 'statement' ? IGNORABLE_ON_STATEMENTS : IGNORABLE;
  return (core) => words.get(core) ?? words.get(shorterCore(core, ignorable));
}

/** What a heading of more words than the lists have means in a kind; empty when nothing does. */
function piecedTogether(kind: BookKind, heading: Heading): readonly HeadingMatch[] {
  const fields = readFieldsOf(kind);
  const [look, keys] = [lookIn(kind), fields.map(({ key }) => key)];
  const found = byParts(heading, look, keys);
  if (found.length > 0) return found;
  // A figure behind the words of a figure is a footnote; behind those of a fund it is its name.
  const measures = ({ field }: HeadingMatch): boolean =>
    fields.some(({ key, type }) => key === field && MEASURES.has(type));
  return byNumber(heading, look).filter(measures);
}
const MEASURES: ReadonlySet<BookFieldType> = new Set([
  'amount',
  'signed',
  'percent',
  'multiple',
  'quantity',
  'date',
  'quarter_end',
] as const);

/** "Cumulative contributions" down a ledger add up lines that are each recorded. */
const RUNS = /\b(?:cumulative|todate|running)\b/;

/** What moved, where the record keeps all of it since the start. */
const TO_DATE = new Set(['paidIn', 'distributions', 'recallable']);
/** "Distributions this quarter" are not the distributions to date, and "Q3 2026 distributions" may not be. */
function sinceStart(
  kind: BookKind,
  { key, flags, spans }: Heading,
  found: readonly HeadingMatch[],
): readonly HeadingMatch[] {
  if (kind === 'cash_flow' && isMoney(kind, found[0]?.field) && RUNS.test(key))
    return [leftOut(RUNNING)];
  if (kind === 'statement' || !TO_DATE.has(found[0]?.field ?? '')) return found;
  const words = new Set(key.split(' '));
  const says = (...some: string[]): boolean => some.some((word) => words.has(word));
  if (says('todate', 'cumulative', 'asof', 'end')) return found;
  if (
    flags.has('part year') ||
    says('inperiod', 'quarter', 'month', 'period', 'last', 'latest', 'recent')
  )
    return [leftOut(OF_ONE_PERIOD)];
  return spans === true || says('current') ? loosely(found) : found;
}

/** Figures given as an estimate until they are final. An estimate of any other is a forecast. */
const ESTIMATED = new Set(['value', 'unfunded', 'targetCommitment']);

/** Over rates, what the words say only in the order they are written in; null when they say it anyway. */
function matchesOfRates({ text }: Heading): readonly HeadingMatch[] | null {
  const said = rateHeading(text);
  if (said === null) return null;
  return said.is === 'left out'
    ? [leftOut(said.reason)]
    : [{ field: 'dollars', strength: said.isSure ? 'strong' : 'weak' }];
}

function matchesOf(kind: BookKind, heading: Heading): readonly HeadingMatch[] {
  const rates = kind === 'exchange_rate' ? matchesOfRates(heading) : null;
  if (rates !== null) return rates;
  if (COUNTS_THEM.test(heading.text)) return [leftOut(HOW_MANY)];
  if (kind === 'cash_flow' && signsOfHeading(heading.text) !== null)
    return [{ field: 'amount', strength: 'strong' }];
  const opening = kind === 'statement' ? withoutFirstDay(heading.text) : null;
  if (opening !== null) return matchesOf(kind, readHeading(opening));
  const words = dictionaryOf(kind);
  const whole = heading.key === '' ? undefined : words.get(heading.key);
  if (whole !== undefined) return whole;
  const timed = overTime(kind, heading);
  if (timed !== null) return timed;
  const cores = coresOf(heading);
  const known = cores.map(lookIn(kind)).filter((matches) => matches !== undefined);
  // A heading some other kind knows is no slip of the pen: "Fair value" is not "Firm value".
  const near = (): readonly HeadingMatch[] =>
    (knownHeading(heading) === null ? cores : [])
      .map((core) => nearMatch(core, words))
      .filter((match) => match !== null)
      .slice(0, 1);
  const pieced = known.length > 0 ? [] : piecedTogether(kind, heading);
  // Of a heading two rows deep, the reading that names a field for certain goes first.
  let found =
    known.find(([first]) => first?.strength === 'strong') ??
    known[0] ??
    (pieced.length > 0 ? pieced : near());
  // "Prior quarter" or "Change" alone is of the figure in the columns beside it.
  if (found.length === 0 && heading.core === '' && heading.period === null) {
    const says = (['change', 'earlier'] as const).find((flag) => heading.flags.has(flag));
    return says === undefined ? [] : [leftOut(FLAG_REASONS[says])];
  }
  // A share of a figure is no figure: "Cost %", "FMV % of total".
  if (heading.percent && isMoney(kind, found[0]?.field)) return [leftOut(WORKED_OUT)];
  found = sinceStart(kind, heading, found);
  for (const flag of heading.flags) {
    if (flag === 'local' || flag === 'base' || found.length === 0) continue;
    // What an investment cost at entry is its cost, where no column gives what it is by now.
    if (flag === 'entry' && found[0]?.field === 'cost') {
      found = loosely(found);
      continue;
    }
    // A known figure of another date, or a forecast of one, is not the figure on record.
    if (flag !== 'estimate' || !ESTIMATED.has(found[0]?.field ?? ''))
      return found[0]?.field === null ? found : [leftOut(FLAG_REASONS[flag])];
    found = loosely(found);
  }
  return found;
}
/** More letters than a heading over a column has. */
const LONGEST_HEADING = 250;
/** The results of a company, which are kept for twelve months, where the heading says how long they run. */
const RESULTS: ReadonlySet<string> = new Set(['revenueLtm', 'ebitdaLtm']);
function overTime(kind: BookKind, heading: Heading): readonly HeadingMatch[] | null {
  if (kind !== 'quarter' || heading.key.split(' ').includes('ltm')) return null;
  // Each time named in a remark over a table would be taken off in turn, and each rest looked up twice.
  if (heading.text.length > LONGEST_HEADING) return null;
  const apart = apartFromTime(heading.text);
  if (apart === null) return null;
  const found = matchesOf(kind, readHeading(apart.rest));
  if (!RESULTS.has(found[0]?.field ?? '')) return null;
  return apart.covers === 'year' ? found : [leftOut(PART_OF_A_YEAR)];
}
function isMoney(kind: BookKind, field: string | null | undefined): boolean {
  const type = bookField(kind, field ?? '')?.type;
  return type === 'amount' || type === 'signed';
}
const leftOut = (reason: string): HeadingMatch => ({ field: null, strength: 'strong', reason });

const headsAColumn: ReadonlySet<string> = new Set(HEADS_A_COLUMN.split('|').map(headingKey));
/** Whether a heading is one of the few words for a pipeline that no list has in its cells. */
export const isOfPipeline = ({ key }: Heading): boolean => headsAColumn.has(key);

/** The words of a kind without those that stand in cells too: "Lead", "Follow up", "Approved". */
function* ofHeadingsAlone(kind: BookKind): Generator<[string, readonly HeadingMatch[]]> {
  for (const [key, matches] of dictionaryOf(kind)) {
    const isSure = headsAColumn.has(key);
    const kept = matches.flatMap((match): HeadingMatch[] => {
      if (isSure) return [{ ...match, strength: 'strong' }];
      return bookField(kind, match.field ?? '')?.common === true ? [] : [match];
    });
    if (kept.length > 0) yield [key, kept];
  }
}

/** The words of every kind, with every field one can mean. */
interface EveryWord {
  look: Look;
  fields: readonly string[];
}
let everyWord: EveryWord | undefined;
function wordsOfEveryKind(): EveryWord {
  if (everyWord !== undefined) return everyWord;
  const all = new Map<string, HeadingMatch[]>();
  const fields = new Set<string>();
  for (const kind of READ_KINDS) {
    for (const { key } of readFieldsOf(kind)) fields.add(key);
    for (const [key, matches] of ofHeadingsAlone(kind))
      all.set(key, [...(all.get(key) ?? []), ...matches]);
  }
  const look: Look = (core) => all.get(core) ?? all.get(shorterCore(core, IGNORABLE));
  everyWord = { look, fields: [...fields] };
  return everyWord;
}

let wordsOfHeadings: ReadonlySet<string> | undefined;
/** Whether a word is one that headings are made of, as `wordsOf` gives it: "fund", "size", "date". */
export function isWordOfHeadings(word: string): boolean {
  wordsOfHeadings ??= new Set(
    READ_KINDS.flatMap((kind) => [...ofHeadingsAlone(kind)].flatMap(([key]) => key.split(' '))),
  );
  return wordsOfHeadings.has(word);
}

/**
 * What a sheet or a part of it is called. A right has fields of these names; alone in a row they are
 * no row of headings, and over a column the others beside them are.
 */
const TITLES: ReadonlySet<string> = new Set(['summary', 'detail', 'right', 'term']);

type Certainty = 'certain' | 'loose' | null;
const certainties = new WeakMap<Heading, Certainty>();

/** Whether a heading is one any kind knows: for certain, loosely, or not at all. */
export function knownHeading(heading: Heading): Certainty {
  let known = certainties.get(heading);
  if (known === undefined) certainties.set(heading, (known = howKnown(heading)));
  return known;
}
function howKnown(heading: Heading): Certainty {
  // "At entry" over figures says when they are of, and "Budget" that they are planned. That a
  // field has the name too makes no row of headings of it: where it is one, others that are known
  // stand beside it.
  const { core, flags, text } = heading;
  if (core === '' && (flags.has('entry') || flags.has('forecast'))) return null;
  // No kind has a place for "Row Labels", and nothing else than a pivot table is headed so.
  if (PIVOT_ROWS.test(text) || PIVOT_FIGURES.test(text)) return 'certain';
  const { look, fields } = wordsOfEveryKind();
  let best: 'loose' | null = null;
  for (const core of [heading.key, ...coresOf(heading)]) {
    const known = core === '' ? undefined : look(core);
    if (known === undefined) continue;
    if (!TITLES.has(core) && known.some(({ strength }) => strength === 'strong')) return 'certain';
    best = 'loose';
  }
  if (best !== null || byParts(heading, look, fields).length > 0) return 'loose';
  return overTime('quarter', heading) === null ? null : 'loose';
}

/**
 * The day of a heading two rows deep. A quarter or a day without its year is of the year over it,
 * or of the one under it: "Q3" under "2025", and "September 30," over "2025".
 */
function dayUnder(
  over: Heading,
  under: Heading,
  whole: Heading,
): Pick<Heading, 'period' | 'yearless' | 'isYear'> {
  const none = { yearless: null, isYear: false };
  if (under.yearless !== null && over.period !== null)
    return { ...none, period: lastTime(under.yearless, over.period) };
  if (over.yearless !== null && under.period !== null && under.isYear)
    return { ...none, period: lastTime(over.yearless, under.period) };
  const { period = null, isYear = false } =
    [under, whole, over].find((heading) => heading.period !== null) ?? {};
  const yearless = period === null ? (under.yearless ?? over.yearless) : null;
  return { period, yearless, isYear };
}

/** What is so on a day: figures, and what is said of them. */
const OF_A_DAY: ReadonlySet<string> = new Set([
  'amount',
  'signed',
  'percent',
  'multiple',
  'quantity',
]);
const REMARKS: ReadonlySet<string> = new Set(['commentary', 'note']);

/** Whether a heading is for certain over what a row is of, which has no date and no side: "Sector". */
export function describesRow(heading: Heading): boolean {
  if (TITLES.has(heading.core)) return false;
  const named = READ_KINDS.flatMap((kind) =>
    fieldsOfHeading(kind, heading).flatMap(({ field, strength }) =>
      field === null || strength !== 'strong' ? [] : (bookField(kind, field) ?? []),
    ),
  );
  return (
    named.length > 0 && named.every(({ key, type }) => !OF_A_DAY.has(type) && !REMARKS.has(key))
  );
}

/** Whether a heading is for certain that of a figure: an amount, a share, a multiple or a number of something. */
export const namesFigure = (heading: Heading): boolean =>
  READ_KINDS.some((kind) =>
    fieldsOfHeading(kind, heading).some(
      ({ field, strength }) =>
        field !== null && strength === 'strong' && OF_A_DAY.has(bookField(kind, field)?.type ?? ''),
    ),
  );

/** Headings over the names of figures. */
const OVER_FIGURES: ReadonlySet<string> = new Set(
  (
    'metric|measure|line item|item|line|kpi|figure|data point|account|description|financial metric|' +
    'financials|caption|category|type|field|indicator|key figure|key metric|name|particulars|value type|' +
    'amount type|ltm|last twelve months'
  )
    .split('|')
    .map(headingKey),
);
/** Whether a heading is over the names of figures: "Metric", "Line item", or nothing but their unit. */
export const isOverFigures = ({ core }: Heading): boolean => core === '' || OVER_FIGURES.has(core);

/** The kinds whose rows have days beside the one their figures are of. */
const WITH_DAYS = ['holding', 'commitment', 'security'] as const;
/** What a heading is for on the record of an investment, whichever kind of one it is. */
export const fieldsOfInvestment = (heading: Heading): BookField[] =>
  WITH_DAYS.flatMap((kind) =>
    fieldsOfHeading(kind, heading).flatMap(({ field }) =>
      field === null ? [] : (bookField(kind, field) ?? []),
    ),
  );

/** "Close date", "Exit date", "Vintage": when something happened, and not the day of any figure. */
export function isOtherDay(heading: Heading): boolean {
  const fields = fieldsOfInvestment(heading);
  return (
    fields.some(({ key, type }) => type === 'date' || key === 'vintage') &&
    !fields.some(({ key }) => key === 'asOf')
  );
}

/** Whether a heading is over the names of those the rows are of: "Company", "Fund", "Client". */
export const isOverParties = (heading: Heading): boolean =>
  READ_KINDS.some((kind) =>
    fieldsOfHeading(kind, heading).some(
      ({ field, strength }) =>
        strength === 'strong' && bookField(kind, field ?? '')?.party !== undefined,
    ),
  );

/** A heading two rows deep, or three: the words of a group over the heading of its column. */
export function headingUnder(group: string, under: Heading): Heading {
  if (group.trim() === '') return under;
  const over = readHeading(group);
  const whole = readHeading(`${over.text} ${under.text}`);
  // A quarter under a day is of the year of that day, and neither of the two is a word of it.
  const isInside = under.yearless !== null && over.period !== null;
  return {
    ...whole,
    ...(isInside ? { core: keyOf([...wordsOf(over.core), ...wordsOf(under.core)]) } : {}),
    ...dayUnder(over, under, whole),
    unit: under.unit ?? over.unit,
    currency: under.currency ?? over.currency,
    flags: new Set([...over.flags, ...under.flags]),
    or: under.core === '' ? [over.core] : [under.core, ...(under.or ?? [])],
    groups: [over.text, ...(under.groups ?? [])],
  };
}

/** The likeliest field a heading means in a kind, or null when it is not known there. */
export const fieldOfHeading = (kind: BookKind, heading: Heading): HeadingMatch | null =>
  fieldsOfHeading(kind, heading)[0] ?? null;

/* ---- What a sheet is called ---- */

let namesOfSheets: ReadonlyMap<string, BookKind> | undefined;
const sheetNames = (): ReadonlyMap<string, BookKind> =>
  (namesOfSheets ??= new Map(
    READ_KINDS.map((kind) => [kind, SHEET_NAMES[kind]] as const).flatMap(([kind, words]) =>
      words.split('|').map((word): [string, BookKind] => [headingKey(word), kind]),
    ),
  ));

/** What a sheet of exactly this name holds, or null: "Fund commitments", and not "New commitments". */
export const kindOfWholeName = (name: string): BookKind | null =>
  sheetNames().get(headingKey(name)) ?? null;

/** Words of a sheet's name that say nothing of what it holds. */
const PASSING =
  /^(?:q[1-4]|fy|ytd|final|draft|copy|v\d+|new|old|current|latest|updated|master|data|sheet|tab|list|table|\d+)$/;

/** The lists of those the figures of other sheets can be parted by. */
const REGISTERS: ReadonlySet<BookKind> = new Set([
  'vehicle',
  'sponsor',
  'fund',
  'company',
  'client',
  'contact',
]);
/** "By vehicle" says what the figures of a sheet are parted by, and not what it holds. */
const withoutParting = (name: string, instead: string): string =>
  name
    .split(/(?= - |[:(|_,])/)
    .map((part) => {
      const at = part.search(/(?:^| )by ./i);
      return at === -1 ? part : `${part.slice(0, at)}${instead}`;
    })
    .join('');
/** The end of a numbered name or of one with its legal form, with a colon before what is said of it. */
const ENDS_NAME = /\s(?:[IVX]{1,5}|\d{1,2}|L\.?P\.?|LLC|Ltd|Inc)\.?: /g;
/** What is said of a name behind a colon, the last where there are several; empty when nothing is. */
function saidOfName(text: string): string {
  let from: number | null = null;
  for (const end of text.matchAll(ENDS_NAME)) from = end.index + end[0].length;
  return from === null ? '' : text.slice(from).trim();
}
/**
 * What a sheet's name says it holds, or null. The whole name counts first, then the last words of
 * each part of it: "Trial Fund II - Holdings", "Holdings by sector", "Deal pipeline Q3".
 */
export function kindOfSheetName(name: string): BookKind | null {
  const names = sheetNames();
  const look = (words: readonly string[]): BookKind | null => names.get(keyOf(words)) ?? null;
  const cut = (text: string): string[] => {
    const words = piecesOf(text).map(({ word }) => word);
    return wordsOf((dayIn(words)?.rest ?? words).join(' ')).filter((word) => !PASSING.test(word));
  };
  const whole = look(cut(name));
  // "Investments by vehicle" is no list of investment vehicles, whatever its words are.
  const isParted = withoutParting(name, '') !== name;
  if (whole !== null && !(isParted && REGISTERS.has(whole))) return whole;
  // "Sample Beach Fund of Funds I: fund commitments" has a name first, and then what it holds.
  const said = saidOfName(name);
  const held = said === '' ? null : kindOfSheetName(said);
  if (held !== null) return held;
  // Before a comma only a whole name counts: "Commitment pacing, plan against actual".
  const [before = '', ...behind] = name.split(', ');
  const alone = behind.length === 0 ? null : look(cut(before));
  if (alone !== null) return alone;
  for (const part of withoutParting(name, ' ').split(/ - |[:(|_]| (?:for|in|of|at|as) /i)) {
    const words = cut(part);
    for (let at = 0; at < words.length; at += 1) {
      const kind = look(words.slice(at));
      if (kind !== null) return kind;
    }
  }
  return null;
}

/** Headings that name an investment of either sort: a company, or a sponsor's fund. */
export const EITHER_INVESTMENT: ReadonlySet<string> = new Set(
  'investment|investment name|name|holding|asset|position|description|deal|deal name'
    .split('|')
    .map(headingKey),
);
