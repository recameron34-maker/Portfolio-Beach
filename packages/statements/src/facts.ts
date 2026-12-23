import { D, ZERO, addYears, parseIso, toDollars } from '@pb/calc';
import type { DecimalValue, IsoDate, MoneyUnit } from '@pb/calc';
import type { Amount, Scale } from './amounts.js';
import { datesIn, dayBefore, isMonthEnd, periodIn, withoutDates } from './dates.js';
import {
  feesNamed,
  feesOf,
  isName,
  isPart,
  kindsOf,
  saysActual,
  scopeOf,
  strangersIn,
} from './headings.js';
import type { Basis, Fees, Heading, Scope } from './headings.js';
import { readPhrase } from './labels.js';
import type { Label, When } from './labels.js';
import type { Manner, ReadLine } from './lines.js';
import { ownYearOf } from './own-year.js';
import type { OwnYear } from './own-year.js';
import type { Paper } from './paper.js';
import { foundAt } from './reading.js';
import type { Found } from './reading.js';
import { moneyNote } from './scale.js';
import type { MoneyNote } from './scale.js';
import type { Figure, Row, Section, Table } from './tables.js';
import { canBe } from './vocabulary.js';
import type { Concept, Name } from './vocabulary.js';
import { plainWords } from './words.js';

/*
 * Each figure of a paper with all that is known about it. A label may say when ("Contributions to
 * date"), or leave it to the column ("Year to date"), or to the words over a group of rows, and
 * so may a unit, and whose figure it is: the nearest word counts, and what nothing says stays
 * unknown. Whether a figure is the one asked for is decided later, by the reader of its paper.
 */

export type Span = Exclude<When, 'opening' | 'closing'>;
export type Assumed = 'size' | 'currency';

export interface Fact {
  name: Name;
  /** What the rows it stands under are named, when that is something else: "Management fees" under "Capital contributions". */
  under: Name | null;
  /** Its name stands over its column, so the figures that belong with it stand beside it and not above and below. */
  across: boolean;
  /** Printed digits, below nought when they are printed so or their name says a loss; null for a dash. */
  value: string | null;
  kind: Amount['kind'];
  /** How many decimals were printed. */
  places: number;
  scale: Scale | null;
  /** Its unit is printed with it, as in "$25.0 million", and says nothing of the amounts beside it. */
  ownUnit: boolean;
  /** Why it is taken for whole units where the paper names none: for its size, or for a currency that stands alone. */
  assumed: Assumed | null;
  /** An ISO code, or null when the paper names no currency. */
  currency: string | null;
  /** For a balance: at the start of the paper's time, or at its end. */
  moment: 'opening' | 'closing' | null;
  /** For a movement: over which stretch of time. */
  span: Span | null;
  /** How many months the stretch has, when its days are printed. */
  months: number | null;
  /** Of an earlier period or year than the paper's own, or of a later day. */
  prior: 'period' | 'year' | 'later' | null;
  /** The year or quarter of the company's own that its time is read from. */
  ownYear: OwnYear | null;
  basis: Basis | null;
  /** All that stands over its column, where some of the words are not known here: "LTM Dec-26 Covenant". */
  aside: string | null;
  scope: Scope | null;
  /** A return before the fund's costs or after them, when its name leaves that to the words around it. */
  fees: Fees | null;
  /** The investor or vehicle its row or its group is named after. */
  account: string | null;
  total: boolean;
  /** One payment on its own day, or one part of a column's total. */
  single: boolean;
  label: Label;
  heading: Heading;
  section: Section;
  /** The table it stands in, by its place, and its row and column there. */
  table: number;
  row: number;
  column: number;
  at: number;
  found: Found;
}

const UNITS: Readonly<Record<Scale, MoneyUnit>> = {
  ones: 'USD',
  thousands: 'USD_K',
  millions: 'USD_M',
  billions: 'USD_B',
};
/** The unit a figure in US dollars is written in. */
export const unitOf = (scale: Scale): MoneyUnit => UNITS[scale];

/** A money figure in whole units of its currency, or null when it is a dash or its scale is not known. */
export function wholeUnits(fact: Pick<Fact, 'value' | 'scale'>): DecimalValue | null {
  if (fact.value === null || fact.scale === null) return null;
  return toDollars(fact.value, UNITS[fact.scale]);
}

/** Half of the last printed place of a figure, which is as far as it may be from what it rounds. */
export function halfPlaceOf({ scale, places }: Fact): DecimalValue {
  const unit = wholeUnits({ value: '1', scale: scale ?? 'ones' }) ?? ZERO;
  return unit.div(D('10').pow(places)).div('2');
}

/** What the roundings of some figures may come to, and never less than one unit. */
export function roomFor(facts: readonly Fact[]): DecimalValue {
  return roomOf(facts.reduce((total, fact) => total.plus(halfPlaceOf(fact)), ZERO));
}
export const roomOf = (halves: DecimalValue): DecimalValue => (halves.gt('1') ? halves : D('1'));

export interface Clock {
  start: IsoDate | null;
  end: IsoDate | null;
  /** The month a year such as "FY26" ends in, where the paper says or shows another than December. */
  lastMonth?: number | null;
}

/** What a row is that its own words do not name: "Total" under the parts of a call, for one. */
export type Unnamed = (label: Label) => Name | null;

export interface FactsInput {
  paper: Paper;
  lines: readonly ReadLine[];
  tables: readonly Table[];
  manner: Manner;
  clock: Clock;
  unnamed?: Unnamed | undefined;
}

export function factsOf({ paper, lines, tables, manner, clock, unnamed }: FactsInput): Fact[] {
  const units = unitsOf(lines, tables, manner);
  return tables.flatMap((table, index) => {
    const across = new Set(
      table.headings.flatMap(({ name }) => (name === null ? [] : [name.concept])),
    );
    const listed = table.rows.filter((row) => isDay(row.label));
    const periods =
      listed.length > 0 &&
      listed.every(({ label }) => label.asOf !== null && isMonthEnd(label.asOf));
    const timed = table.headings.filter((heading) => kindsOf(heading).includes('time')).length > 1;
    // "Budget comparison" over "Actual | Budget | Variance": its columns say it of themselves.
    const told = table.headings.some(({ basis, text }) => basis !== null || saysActual(text));
    const ends = endsOf(table);
    return table.rows
      .map((row) => rowInYear(row, clock))
      .flatMap((row, place) =>
        row.figures.flatMap((figure): Fact[] => {
          const named =
            nameOf(row, figure, across.size > 1) ?? ends(row, figure) ?? byKind(row, unnamed);
          if (named === null || (timed && isSilent(figure.heading))) return [];
          const { name, under, part, account, across: beside } = named;
          const { amount, column } = figure;
          const heading = withYear(figure.heading, clock);
          const day = isDay(row.label);
          const single = part || (day ? !periods : isPayment(row.label, name.concept, clock));
          const time = timeOf(row, heading, name.concept, clock, {
            listed: day && periods,
            single,
          });
          const { value, kind } = valueOf(amount, name, row.label.percent || heading.percent);
          const unit = units.of(index, figure, row);
          return [
            {
              name,
              under,
              across: beside,
              value,
              kind,
              places: amount.places,
              scale: kind === 'plain' ? unit.scale : null,
              ownUnit: amount.scale !== null,
              assumed: kind === 'plain' ? unit.assumed : null,
              currency: kind === 'plain' ? unit.currency : null,
              ...time,
              ownYear: row.ownYear ?? ownYearOf(figure.heading, clock.lastMonth ?? null),
              basis: heading.basis ?? (told ? null : basisOf(row.section)),
              aside: asideOver(heading),
              scope: whoseOf(row, heading, name.concept),
              fees:
                feesOf(row.label.text) ??
                feesNamed(heading.named) ??
                heading.fees ??
                row.section.fees,
              account,
              total: row.label.total || heading.total,
              single,
              label: row.label,
              heading,
              section: row.section,
              table: index,
              row: place,
              column,
              at: row.at,
              found: foundAt(paper.lines, row.parts, row.at, figure),
            },
          ];
        }),
      );
  });
}

/**
 * Whose a figure is: as its own row says, before its column and its section do. "Amount payable to
 * you" with a figure under "Total partnership" and one under "Limited Partner" goes by those.
 */
function whoseOf(
  { label, figures, section }: Row,
  { scope }: Heading,
  concept: Concept,
): Scope | null {
  const said = label.scope ?? scopeOf(label.text);
  // "Partnership interest 4.00%" names the fund it is a share of, and not whose the share is.
  const own = said === 'fund' && concept === 'share' ? null : said;
  if (own === null) return scope ?? section.scope;
  const over = new Set(figures.map((figure) => figure.heading.scope));
  return over.size < 2 ? own : (scope ?? (over.has(own) ? null : own));
}

const basisOf = ({ basis }: Section): Basis | null => (basis === 'actual' ? null : basis);

/**
 * What stands over a column where it leaves open what the figures are: words that are not known and
 * are nobody's name (those are told apart elsewhere), beside a name or alone, or a balance before
 * carried interest.
 */
function asideOver({ name, named, aside, text }: Heading): string | null {
  if (aside !== null) return named;
  const isStrange = name === null && strangersIn(text).length > 0 && !isName(text);
  return isStrange || readPhrase(text)?.carry === 'gross' ? text : null;
}

/** No word over a column where others have their times: its figures are of no time that can be told. */
const isSilent = (heading: Heading): boolean =>
  heading.text === '' && kindsOf(heading).length === 0;

// What a figure is named.

/** A row named by nothing but a day: one of a list of quarters or of payments. */
const isDay = (label: Label): boolean => label.asOf !== null && label.name === null;

const saysOnly = (text: string): boolean => readPhrase(text) !== null;

interface Named {
  name: Name;
  under: Name | null;
  across: boolean;
  /** The figure is a part of what its column is named after. */
  part: boolean;
  account: string | null;
}

/** The name of a figure: its row's own, its column's, or the one over its group of rows. */
function nameOf(row: Row, { heading, amount }: Figure, across: boolean): Named | null {
  const { label, section } = row;
  const own = label.name;
  const over = heading.name;
  // "LP amount (current notice)" beside "Contributions" and "Distributions" is the amount of each.
  const each = own?.concept === 'amount' && over !== null && !isAmount(over);
  // "Net IRR 18.1%" in the column of "Fund size" is none of its amounts.
  const misfit =
    own !== null && over !== null && canBe(own.concept, amount) && !canBe(over.concept, amount);
  if (
    own !== null &&
    !each &&
    (over === null ||
      !across ||
      misfit ||
      over.concept === own.concept ||
      isAmount(over) ||
      saysBefore(heading))
  ) {
    const under = section.name?.concept === own.concept ? null : section.name;
    return { name: own, under, across: false, part: false, account: section.account };
  }
  if (over !== null) {
    // The figures may stand between the two lines of a name, and have no words on their own.
    const words = label.text === '' ? (row.who ?? '') : label.text;
    const plain =
      own !== null ||
      isDay(label) ||
      words === '' ||
      saysOnly(words) ||
      isPart(words) ||
      scopeOf(words) !== null ||
      feesOf(words) !== null;
    const account = plain ? section.account : (row.who ?? words);
    const part = own !== null && !each && !label.total;
    return { name: over, under: null, across: true, part, account };
  }
  if (section.name !== null && (isDay(label) || saysOnly(label.text)))
    return {
      name: section.name,
      under: null,
      across: false,
      part: false,
      account: section.account,
    };
  return null;
}

/** Words that name the balances at the two ends of an account, where its movements stand beside them. */
const ENDS: ReadonlySet<string> = new Set(
  [
    'opening',
    'beginning',
    'starting',
    'brought forward',
    'b/f',
    'closing',
    'ending',
    'carried forward',
    'c/f',
  ].map((words) => plainWords(words).join(' ')),
);
export const isEnd = (text: string): boolean =>
  ENDS.has(plainWords(withoutDates(text, datesIn(text, null))).join(' '));
/** "Investor: Sample Beach Co-Invest I, L.P." over "Beginning": a field of the paper says nothing of the column. */
function isEndUnderField(text: string): boolean {
  const words = text.split(' ');
  return [1, 2].some(
    (count) =>
      isEnd(words.slice(-count).join(' ')) && /: ?\S/.test(words.slice(0, -count).join(' ')),
  );
}
const BALANCE: Name = { concept: 'balance', loss: false, bare: true };
const MOVES: ReadonlySet<Concept> = new Set<Concept>(['contributions', 'distributions', 'gain']);

/** What else opens and closes with contributions between: a commitment, the cost, the units held. */
const OF_ANOTHER =
  /\b(?:commit\w*|unfunded|uncalled|undrawn|remaining|(?:re)?call\w*|cost|basis|units|shares|loans?|debt|carry|carried interest|fees?|expenses?|tax|invest(?:ed|ments?))\b/i;

/** Whether some names are of an account: its movements, and no other thing that opens and closes with them. */
function areOfAccount(named: readonly Pick<Label, 'name' | 'when'>[]): boolean {
  const others = named.some(
    ({ name, when }) =>
      (when === 'opening' || when === 'closing') && name !== null && name.concept !== 'balance',
  );
  return !others && named.some(({ name }) => name !== null && MOVES.has(name.concept));
}

/** "Opening | Contributions | Distributions | Closing", down the page or across it: the balances the lines lead between. */
function endsOf({ headings, rows }: Table): (row: Row, figure: Figure) => Named | null {
  const down = areOfAccount(rows.map(({ label }) => label));
  const over = areOfAccount(headings);
  return ({ label, section: { account, texts } }, { heading }) => {
    const { name, text } = heading;
    const across = over && name === null && (isEnd(text) || isEndUnderField(text));
    const own = down && label.name === null && isEnd(label.text);
    if ((!across && !own) || OF_ANOTHER.test([...texts, text].join(' '))) return null;
    return { name: BALANCE, under: null, across, part: false, account };
  };
}

/** A row without a name, where the kind of paper says what such a row is. */
function byKind({ label, section }: Row, unnamed: Unnamed | undefined): Named | null {
  const name = unnamed?.(label) ?? null;
  const { account } = section;
  return name === null ? null : { name, under: null, across: false, part: false, account };
}

/** "Amount due" over a column says that amounts stand in it, and not which. */
const isAmount = (name: Name): boolean => name.concept === 'amount' || name.bare;

/** "Previously called" beside "This call": what stood before, of each line, and no field of its own. */
const saysBefore = ({ name, when }: Heading): boolean =>
  when === 'opening' && (name?.concept === 'contributions' || name?.concept === 'distributions');

function valueOf(
  amount: Amount,
  name: Name,
  percent: boolean,
): { value: string | null; kind: Amount['kind'] } {
  const { value, kind } = amount;
  if (value === null) return { value, kind: percent ? 'percent' : kind };
  // Ten times the whole and more is no share of it: such a figure stands under another's heading.
  const share = percent && kind === 'plain' && !/^-?\d{4}/.test(value);
  if (share) return { value: hundredth(value), kind: 'percent' };
  const negate = name.loss && kind === 'plain' && !value.startsWith('-') && !/^[0.]*$/.test(value);
  return { value: negate ? `-${value}` : value, kind };
}

/** A share of one from a percentage printed without its sign, digit for digit: "3.1" is "0.031". */
function hundredth(text: string): string {
  const negative = text.startsWith('-');
  const [whole = '0', fraction = ''] = text.replace('-', '').split('.');
  const digits = whole.padStart(3, '0');
  const cut = digits.length - 2;
  return `${negative ? '-' : ''}${digits.slice(0, cut)}.${digits.slice(cut)}${fraction}`;
}

// When it is of.

const STOCKS: ReadonlySet<Concept> = new Set<Concept>([
  'balance',
  'commitment',
  'unfunded',
  'recallable',
  'total_value',
  'share',
]);

/** A figure that stands at a moment, where the others happened over a stretch of time. */
export const isStock = (concept: Concept): boolean => STOCKS.has(concept);

type Time = Pick<Fact, 'moment' | 'span' | 'months' | 'prior'>;
type Timed = Pick<Label, 'when' | 'prior' | 'asOf' | 'start'> & { year?: number | null };

/** The months from a first day to a last one, when they are whole. */
function monthsOf(start: IsoDate, end: IsoDate): number | null {
  const [from, to] = [parseIso(start), parseIso(end)];
  if (from.day !== 1 || !isMonthEnd(end)) return null;
  return (to.year - from.year) * 12 + to.month - from.month + 1;
}

/** Which stretch of time some words name, by their own word or by the days they print. */
function spanOf(said: Timed): Pick<Fact, 'span' | 'months'> {
  const { when, asOf, start } = said;
  const months = start !== null && asOf !== null ? monthsOf(start, asOf) : null;
  if (when !== null && when !== 'opening' && when !== 'closing') return { span: when, months };
  // "Jun-26" over a column is the day it ends on more often than the month alone.
  if (start === null || asOf === null || months === 1) return { span: null, months: null };
  if (months === 3) return { span: 'quarter', months };
  if (months !== null && months <= 12) return { span: 'year', months };
  return { span: months === null && asOf < addYears(start, 1) ? 'period' : 'to_date', months };
}

/** Whether a figure's own label or its column names its time, and not only a title over all of them. */
export const saysTime = ({ label, heading }: Fact): boolean =>
  [label, heading].some((said) => spanOf(said).span !== null);

/** The time in a figure's own name: "Contributions to date", in front of it or over its column. */
export const ownSpan = ({ label, heading, across }: Fact): Span | null =>
  spanOf(across ? heading : label).span;

/** Whether a day or a year is the paper's own or an earlier one. */
function priorOf(said: Timed, end: IsoDate | null): Fact['prior'] {
  if (said.prior !== null) return said.prior;
  if (end === null) return null;
  if (said.asOf !== null) {
    if (said.asOf === end) return null;
    if (said.asOf > end) return 'later';
    return said.asOf === addYears(end, -1) ? 'year' : 'period';
  }
  const year = said.year ?? null;
  if (year === null) return null;
  const own = parseIso(end).year;
  return year === own ? null : year < own ? 'year' : 'later';
}

/** A row whose label, or the words over its group, name a year of the company's own, by that year. */
function rowInYear(row: Row, { lastMonth = null }: Clock): Row & { ownYear: OwnYear | null } {
  const { label, section } = row;
  const own = ownYearOf(label, lastMonth);
  const over = ownYearOf({ ...section, text: section.texts.join(' ') }, lastMonth);
  return {
    ...row,
    label: own === null ? label : { ...label, start: own.start, asOf: own.end },
    section: over === null ? section : { ...section, start: over.start, asOf: over.end },
    ownYear: own ?? over,
  };
}

/** "June 30" or "Q1" over a column, and no year anywhere: the last one that is not after the paper's own time. */
function withYear(heading: Heading, { end, lastMonth = null }: Clock): Heading {
  const own = ownYearOf(heading, lastMonth);
  if (own !== null) return { ...heading, start: own.start, asOf: own.end, year: null };
  if (heading.open === null || heading.asOf !== null || end === null) return heading;
  const { year } = parseIso(end);
  for (const one of [year, year - 1]) {
    const time = periodIn(`${heading.open} ${String(one)}`, null);
    if (time !== null && time.end <= end) return { ...heading, asOf: time.end, start: time.start };
  }
  return heading;
}

/** Whether a column holds what is or was, at the paper's own time: no plan, no change and no earlier year. */
export const isOfNow = (heading: Heading, clock: Clock): boolean =>
  heading.basis === null && priorOf(withYear(heading, clock), clock.end) === null;

function timeOf(
  row: Row,
  heading: Heading,
  concept: Concept,
  clock: Clock,
  { listed, single }: { listed: boolean; single: boolean },
): Time {
  const { label, section } = row;
  const stock = isStock(concept);
  const opens = clock.start === null ? null : dayBefore(clock.start);
  // A balance with its own day in the label is the opening one or the closing one, not an old one,
  // and a payment on a day of the paper's time is none of an earlier time.
  const own = single && label.asOf !== null && isWithin(label.asOf, clock);
  const dated = own || (stock && !listed && label.asOf !== null && label.start === null);
  const sources: Timed[] = [
    {
      ...label,
      // "Prior period ending balance" opens this period; "Prior contributions" are none of it.
      prior: label.when !== 'opening' ? label.prior : stock ? null : 'period',
      ...(dated ? { asOf: null } : {}),
    },
    heading,
    section,
  ];
  const spans = sources.map(spanOf);
  const { span, months } = spans.find((one) => one.span !== null) ?? { span: null, months: null };
  const prior = sources.map((said) => priorOf(said, clock.end)).find((one) => one !== null) ?? null;
  const moment = !stock
    ? null
    : dated && clock.end !== null && label.asOf !== null
      ? label.asOf < clock.end
        ? 'opening'
        : 'closing'
      : (momentOf(label) ??
        (heading.prior === null || heading.name !== null ? momentOf(heading) : null) ??
        momentOn([heading.asOf, label.asOf, section.asOf], clock.end, opens));
  return { moment, span, months, prior };
}

const isWithin = (day: IsoDate, { start, end }: Clock): boolean =>
  (start === null || day >= start) && (end === null || day <= end);

const momentOf = ({ when }: Pick<Label, 'when'>): Fact['moment'] =>
  when === 'opening' || when === 'closing' ? when : null;

/** A balance under a day: the paper's last day closes, and the day before its first opens. */
function momentOn(
  days: readonly (IsoDate | null)[],
  end: IsoDate | null,
  opens: IsoDate | null,
): Fact['moment'] {
  const day = days.find((one) => one !== null) ?? null;
  if (day === null) return null;
  return day === end ? 'closing' : day === opens ? 'opening' : null;
}

/** "Capital contributions, April 15, 2026": one payment, and not the sum of the quarter. */
const isPayment = (label: Label, concept: Concept, clock: Clock): boolean =>
  !isStock(concept) && label.asOf !== null && label.start === null && label.asOf !== clock.end;

// What it is in.

type Unit = Pick<Fact, 'scale' | 'currency' | 'assumed'>;
interface PlacedNote {
  at: number;
  page: number;
  note: MoneyNote;
}

/** Words that say a sentence is about the figures of the paper. */
const ABOUT_FIGURES =
  /\b(?:amounts?|figures?|values?|balances?|dollars|stated|expressed|presented|shown|reported|denominated|unless)\b/i;

/** The scale and the currency of every figure: its own, its label's, its column's, its group's, the page's. */
export function unitsOf(
  lines: readonly ReadLine[],
  tables: readonly Table[],
  manner: Manner,
): {
  of: (table: number, figure: Figure, row: Row) => Unit;
  /** The unit of an amount that stands in no table: what is written with it, or what its page says. */
  loose: (amount: Amount, at: { page: number; line: number }) => Unit;
} {
  const notes = notesIn(lines);
  const named = (code: string | null | undefined): string | null =>
    code === '$' ? manner.dollar : (code ?? null);
  const paper = paperCurrency(notes, tables, named);
  const near = tables.map((table) => ({
    scale: nearest(notes, table, ({ scale }) => scale),
    currency: nearest(notes, table, ({ currency }) => currency),
  }));
  const whole = tables.map((table) => areWholeUnits(table));
  return {
    of: (index, { amount, heading }, { label, section }) => {
      const own = [label.note, heading.note, section.note];
      const page = near[index];
      const scale =
        amount.scale ??
        own.map((note) => note?.scale ?? null).find((one) => one !== null) ??
        page?.scale;
      const currency =
        named(amount.currency) ??
        own.map((note) => named(note?.currency)).find((one) => one !== null) ??
        named(page?.currency) ??
        paper;
      if (scale) return { scale, currency, assumed: null };
      // A column headed "USD" with no scale anywhere holds dollars.
      const said = own.some((note) => note !== null && note.scale === null);
      const large = whole[index] === true;
      if (!said && !large) return { scale: null, currency, assumed: null };
      const assumed = said || page?.currency ? 'currency' : 'size';
      return { scale: 'ones', currency, assumed };
    },
    loose: (amount, { page, line }) => {
      const place = { page, rows: [{ at: line }] };
      const currency =
        named(amount.currency) ?? named(nearest(notes, place, (note) => note.currency)) ?? paper;
      const scale = amount.scale ?? nearest(notes, place, (note) => note.scale);
      if (scale !== null) return { scale, currency, assumed: null };
      return isWhole([amount])
        ? { scale: 'ones', currency, assumed: 'size' }
        : { scale: null, currency, assumed: null };
    },
  };
}

function notesIn(lines: readonly ReadLine[]): PlacedNote[] {
  return lines.flatMap((line) => {
    if (line.figures) return [];
    const texts = line.pieces.length > 1 ? [...line.pieces.map(({ text }) => text)] : [];
    return [...texts, line.line.text].flatMap((text) => {
      const note = moneyNote(text);
      if (note === null || (line.prose && !ABOUT_FIGURES.test(text))) return [];
      return [{ at: line.at, page: line.line.page, note }];
    });
  });
}

/** What the notes of a paper say for one table: the nearest above on its page, then below, then what all the others agree on. */
function nearest<T>(
  notes: readonly PlacedNote[],
  table: { page: number; rows: readonly Pick<Row, 'at'>[] },
  of: (note: MoneyNote) => T | null,
): T | null {
  const first = table.rows[0]?.at ?? 0;
  const said = notes.flatMap(({ at, page, note }) => {
    const value = of(note);
    return value === null ? [] : [{ at, page, value }];
  });
  const here = said.filter(({ page }) => page === table.page);
  const above = here.filter(({ at }) => at < first);
  const found = above[above.length - 1] ?? here.find(({ at }) => at > first);
  if (found !== undefined) return found.value;
  const others = new Set(said.map(({ value }) => value));
  const [only] = others;
  return others.size === 1 ? (only ?? null) : null;
}

/** The one currency a paper names anywhere, or null when it names none or several. */
function paperCurrency(
  notes: readonly PlacedNote[],
  tables: readonly Table[],
  named: (code: string | null | undefined) => string | null,
): string | null {
  const printed = tables.flatMap(({ rows }) =>
    rows.flatMap(({ figures, label }) => [
      ...figures.map(({ amount }) => amount.currency),
      label.note?.currency,
    ]),
  );
  const codes = new Set(
    [...notes.map(({ note }) => note.currency), ...printed]
      .map(named)
      .filter((code) => code !== null),
  );
  const [only] = codes;
  return codes.size === 1 ? (only ?? null) : null;
}

/** Amounts this large, or printed with cents, are whole units where no scale is named. */
const LARGE = 6;
const areWholeUnits = (table: Table): boolean =>
  isWhole(table.rows.flatMap(({ figures }) => figures.map(({ amount }) => amount)));

function isWhole(all: readonly Amount[]): boolean {
  const amounts = all.filter(({ kind, value }) => kind === 'plain' && value !== null);
  const digits = amounts.map(
    ({ value }) => (value ?? '').replace('-', '').split('.')[0]?.length ?? 0,
  );
  const longest = Math.max(0, ...digits);
  return longest >= LARGE || (longest > 3 && amounts.some(({ places }) => places === 2));
}
