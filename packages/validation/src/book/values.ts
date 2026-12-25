import {
  D,
  alignedQuarterEnd,
  dateWords,
  daysInMonth,
  formatIso,
  isCalendarDate,
  isQuarterEnd,
  parseIso,
  trimFractionZeros,
} from '@pb/calc';
import { foldAccents } from '../linking.js';
import { WORKBOOK_SIGNIFICANT_DIGITS, dateOfDayNumber, plainDecimalOf } from '../holdings/cells.js';
import type { Account } from './bank-accounts.js';
import { regionOf } from './city-regions.js';
import { countryNameOf, countryOf } from './countries.js';
import { bookCurrencyOf, currencyNamed, currencyOfCell, isSameCurrency } from './currencies.js';
import { UNSAVED_FORMULA } from './grids.js';
import type { BookField } from './kinds.js';
import type { BookCell } from './reading.js';
import { moneyWords } from './say.js';
import { listQuestion, questionOfOthers, termKey, valueNamed, wordsOfList } from './terms.js';
import type { Term, TermLists } from './terms.js';

/*
 * One cell to one canonical value, by the type of its field (decision 0041, D7). Nothing is
 * guessed: a cell that cannot be read is a gap with a word about it, a cell that could mean two
 * things is a question for its sheet, and a dash is a gap and never a zero. What a whole column
 * settles (which mark is the decimal one, which way round its dates go) is worked out by its
 * reader and passed in as a ColumnStyle.
 */

/** What an amount is multiplied by to be whole. */
export type Unit = '1' | '1000' | '100000' | '1000000' | '10000000' | '1000000000';

/** What a column says of every cell in it. */
export interface ColumnStyle {
  /** Which mark is the decimal one where a number could be read under both. */
  mark: 'point' | 'comma' | null;
  /** Which way round "3/4/2026" goes. */
  order: 'day first' | 'month first' | null;
  /** Whether 12.5 is twelve and a half percent, or 0.125 is. */
  share: 'points' | 'fraction' | null;
  /** What its amounts are multiplied by, unless a cell states its own unit. */
  unit: Unit;
  /** Every amount of the column is written as a negative one, so the sign says nothing of a cell. */
  flip?: true;
  /** Two names of the column differ only by a mark such as "(1)", so the mark is part of the name. */
  keepMarks?: true;
  /** Accounts of vehicles, by their names, each of which is read for the vehicle that has it. */
  accounts?: ReadonlyMap<string, Account>;
  /** Marks behind a name in free text that the sheet has a note to, so they are none of the name. */
  noteMarks?: ReadonlySet<string>;
  /** The day that "Q3" in a cell is counted back from, where the sheet gives one. */
  upTo?: UpTo | undefined;
  /** The day a year, or a part of one, ends on where the sheet states the financial year. */
  ofYear?: ((period: string) => string | null) | undefined;
}

export const PLAIN_STYLE: ColumnStyle = { mark: null, order: null, share: null, unit: '1' };

/** What the sheet must be asked when a cell could mean two things. */
export type Question = 'decimalMark' | 'dateOrder' | 'percentStyle';

/** One thing to say about a cell. `once`: the same is true of every cell like it, so the column says it once. */
export interface Said {
  code: string;
  message: string;
  once?: true;
}

export interface CellReading {
  /** The canonical value, or null for a gap. */
  value: string | null;
  /** Why the cell could not be read. */
  problem?: Said;
  /** What was done to read it. */
  notes?: Said[];
  /** The cell could mean two things, and nothing in its column settles which. */
  question?: Question;
  /** An amount's own currency, as `currencyNamed` gives it. */
  currency?: string;
  /** An amount before it was rounded to the cent, for comparing a stated total. */
  exact?: string;
}

export interface ValueContext extends TermLists {
  bookCurrency: string;
  /** A city stands for its region. Not in the portal's own workbook, which gives the regions to choose from. */
  places?: boolean;
}

const GAP: CellReading = Object.freeze({ value: null });
const problem = (code: string, message: string): CellReading => ({
  value: null,
  problem: { code, message },
});
/** A cell in a message, cut to what a person needs to find it. */
const quoted = (text: string): string => {
  const line = text.trim().replace(/\s+/g, ' ');
  return `"${line.length > 60 ? `${line.slice(0, 57)}...` : line}"`;
};

/** One kind of space and one kind of dash, so a rule is written once. */
const tidy = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .replace(/[\u2010-\u2015\u2212\ufe58\ufe63\uff0d]/g, '-')
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .trim();

/** What people, and the programs that write files for them, put where there is nothing yet. */
const GAP_WORDS = new Set(
  (
    'n/a|na|n.a.|n.a|n/ a|nm|n.m.|n/m|n.m|tbd|tbc|t.b.d.|tba|none|null|undisclosed|pending|' +
    'unknown|blank|to be determined|to be confirmed|to follow|n.d.|nd|#n/a|#n/a n/a|nan|nat|' +
    'undefined|missing|no data|no value|none given|none provided|none stated|no data available|' +
    'no information|no information available|unavailable|unspecified|unclear|undetermined|empty|' +
    'left blank|to be added|to be advised|to be completed|to be filled in|to be provided'
  ).split('|'),
);
/** "not stated", "not explicitly stated", "information not available". */
const NOT_SAID =
  /^(?:(?:amount|data|date|figure|information|value) )?not (?:yet |clearly |explicitly )?(?:applicable|available|calculable|calculated|clear|confirmed|covered|determinable|determined|disclosed|found|given|identified|included|known|listed|meaningful|mentioned|present|provided|recorded|reported|shown|specified|stated|supplied)$/;
/** "unable to determine", "could not be found". */
const NOT_KNOWN =
  /^(?:unable to|cannot|can not|could not) (?:be )?(?:calculate|confirm|determine|find|identify|locate|verify|calculated|confirmed|determined|found|identified|located|verified)$/;
/** "not in source", "not in the source document". */
const NOT_THERE =
  /^not in (?:the |our |this )?(?:data|document|file|report|schedule|source|statement|workbook)s?(?: (?:data|document|file|material)s?)?$/;
const LONGEST_GAP = 50;
/** Who does not say it, or where it is not: "by the GP", "in the source". */
const BY_WHOM =
  / (?:by|in|from) (?:the |our |this )?[a-z]+(?: (?:data|document|file|material)s?)?$/;
/** Of the two, who does not: worth keeping where there is room for a remark. */
const BY_SOMEONE = / by (?:the |our |this )?[a-z]+$/;

/** Whether words say that there is nothing: "TBD", "not provided", "not disclosed by the GP". */
function sayNothing(words: string): boolean {
  if (words.length > LONGEST_GAP) return false;
  const key = words.toLowerCase();
  if (GAP_WORDS.has(key)) return true;
  const bare = key.replace(/^[([<]/, '').replace(/[)\]>.]$/, '');
  const alone = bare.replace(BY_WHOM, '');
  return (
    GAP_WORDS.has(bare) || NOT_THERE.test(bare) || NOT_SAID.test(alone) || NOT_KNOWN.test(alone)
  );
}

/** Whether a cell says there is nothing: a dash, dots, or words for it, with or without a sign of money. */
export function isGap(text: string): boolean {
  if (/\d/.test(text)) return false;
  const bare = tidy(text);
  if (/^[-.()\s?_*]*$/.test(bare) || sayNothing(bare)) return true;
  const beside = bare.replace(/[-()\s]/g, '');
  return beside.length < bare.length && bare.includes('-') && currencyNamed(beside) !== null;
}

/* ---- Numbers ---- */

const UNIT_WORDS: Readonly<Record<string, Unit>> = {
  k: '1000',
  thousand: '1000',
  thousands: '1000',
  tsd: '1000',
  m: '1000000',
  mm: '1000000',
  mn: '1000000',
  mln: '1000000',
  mio: '1000000',
  mil: '1000000',
  mill: '1000000',
  million: '1000000',
  millions: '1000000',
  b: '1000000000',
  bn: '1000000000',
  bln: '1000000000',
  billion: '1000000000',
  billions: '1000000000',
  mrd: '1000000000',
  // A hundred thousand and ten million, as amounts in rupees are written.
  lakh: '100000',
  lakhs: '100000',
  lac: '100000',
  lacs: '100000',
  crore: '10000000',
  crores: '10000000',
};
/** "thousands" with a point after it. */
const LONGEST_UNIT = 10;

/** The unit a word beside a number states ("m", "bn", "thousand"), or null. */
export function unitNamed(word: string): Unit | null {
  if (word.length > LONGEST_UNIT) return null;
  const key = word.toLowerCase().replace(/\.$/, '');
  return Object.hasOwn(UNIT_WORDS, key) ? (UNIT_WORDS[key] ?? null) : null;
}

/** A number taken apart: its digits under each decimal mark, and what stands beside them. */
export interface NumberParts {
  /** Read with a point as the decimal mark, sign applied; null where that cannot be. */
  point: string | null;
  comma: string | null;
  currency: string | null;
  unit: Unit | null;
  suffix: 'percent' | 'multiple' | 'basis points' | null;
  /** A footnote's mark that was left off ("*", "(1)"). */
  dropped: string | null;
  /** A word or a sign beside it says that it is not exact ("~", "approx."). */
  about: boolean;
}

/** The digits of the part before the decimal mark, or null when they are not properly grouped. */
function ungrouped(whole: string, decimal: string): string | null {
  if (/^\d*$/.test(whole)) return whole;
  const separator = /[^\d]/.exec(whole)?.[0] ?? '';
  if (separator === decimal || !",.' ".includes(separator)) return null;
  const groups = whole.split(separator);
  const first = groups[0] ?? '';
  const last = groups.at(-1) ?? '';
  // A grouped number has one to three digits first, and never a zero before them.
  if (!/^[1-9]\d{0,2}$/.test(first) || !groups.every((group) => /^\d+$/.test(group))) return null;
  if (groups.slice(1).every((group) => group.length === 3)) return groups.join('');
  // Lakh and crore: 1,25,00,000.
  const lakh = groups.length > 2 && first.length < 3 && last.length === 3;
  return lakh && groups.slice(1, -1).every((group) => group.length === 2) ? groups.join('') : null;
}

/** A run of digits and marks as a plain decimal, with one of the two marks taken as the decimal one. */
function plainUnder(core: string, decimal: '.' | ','): string | null {
  const power = /^(\d*)(?:[.,](\d*))?[eE]([+-]?\d{1,3})$/.exec(core);
  if (power !== null) {
    // A number with a power of ten is never grouped, so its one mark is the decimal one.
    const [, whole = '', fraction = '', exponent = ''] = power;
    return plainDecimalOf(`${whole || '0'}.${fraction || '0'}E${exponent}`);
  }
  const at = core.indexOf(decimal);
  if (at !== core.lastIndexOf(decimal)) return null;
  const whole = ungrouped(at < 0 ? core : core.slice(0, at), decimal);
  const fraction = at < 0 ? '' : core.slice(at + 1);
  if (whole === null || !/^\d*$/.test(fraction)) return null;
  const digits = whole.replace(/^0+(?=\d)/, '') || '0';
  return fraction === '' ? digits : `${digits}.${fraction}`;
}

/** A footnote's mark at the end of a cell: an asterisk, a dagger, a raised digit, "(1)", "[2]", "(a)". */
export function footnoteMark(text: string): string | null {
  const raised = /[*\u2020\u2021\u00b9\u00b2\u00b3\u2070-\u2079]$/.exec(text);
  if (raised !== null) return raised[0];
  const close = text.at(-1);
  if (close !== ')' && close !== ']') return null;
  const open = text.lastIndexOf(close === ')' ? '(' : '[');
  if (open < 1) return null;
  const inside = text.slice(open + 1, -1);
  return /^(?:1?\d|20|[a-z])$/i.test(inside) ? text.slice(open) : null;
}

/** What a word beside a number says: a currency, a unit, or both run together ("mEUR", "$mm"). */
function besideNumber(word: string): { currency?: string; unit?: Unit } | null {
  const currency = currencyNamed(word);
  if (currency !== null) return { currency };
  const unit = unitNamed(word);
  if (unit !== null) return { unit };
  for (let cut = 1; cut < word.length; cut += 1) {
    const [left, right] = [word.slice(0, cut), word.slice(cut)];
    const [before, after] = [unitNamed(left), unitNamed(right)];
    // Nearly no word begins or ends with a unit, so the currencies are looked for last.
    if (before === null && after === null) continue;
    const money = currencyNamed(left) ?? currencyNamed(right);
    const size = currencyNamed(left) === null ? before : after;
    if (money !== null && size !== null) return { currency: money, unit: size };
  }
  return null;
}

/** "$000" and "EUR '000" say that amounts are in thousands: three noughts by themselves are no amount. */
const OF_THOUSANDS = /^[^\d.]*000[^\d]*$/;

/**
 * A number with what stands beside it, or null when the text is not one number. The digits are
 * found first and everything before and after them must be something known: a sign, a bracket, a
 * currency, a unit, a percent sign or a multiple's x.
 */
export function numberParts(source: string): NumberParts | null {
  if (OF_THOUSANDS.test(source)) return null;
  // A program can write out the mark a spreadsheet shows before a number kept as text.
  let text = tidy(source).replace(/^'/, '');
  let dropped: string | null = null;
  for (let mark = footnoteMark(text); mark !== null; mark = footnoteMark(text)) {
    const rest = text.slice(0, text.length - mark.length).trimEnd();
    // "$(5)" is five dollars in brackets, not a footnote on nothing.
    if (!/\d/.test(rest)) break;
    text = rest;
    dropped = mark;
  }
  let first = text.search(/\d/);
  if (first < 0) return null;
  // A point or a comma right before the digits is theirs: .5
  if (/[.,]/.test(text[first - 1] ?? '') && !/[a-z]/i.test(text[first - 2] ?? '')) first -= 1;
  let last = text.length - 1;
  while (!/\d/.test(text[last] ?? '')) last -= 1;

  const parts: NumberParts = {
    point: null,
    comma: null,
    currency: null,
    unit: null,
    suffix: null,
    dropped,
    about: false,
  };
  let negative = false;
  let brackets = 0;
  const take = (word: string): boolean => {
    const lower = word.toLowerCase();
    if (
      /^(?:~|\u2248|c\.|ca\.?|circa|approx(?:\.|imately)?|about|est(?:\.|imated?)?)$/.test(lower)
    ) {
      parts.about = true;
      return true;
    }
    const said = besideNumber(word);
    if (said === null) return false;
    if (said.currency !== undefined) {
      if (parts.currency !== null && parts.currency !== said.currency) return false;
      parts.currency = said.currency;
    }
    if (said.unit !== undefined) {
      if (parts.unit !== null) return false;
      parts.unit = said.unit;
    }
    return true;
  };

  const before = text.slice(0, first);
  for (const sign of before) {
    if (sign === '(') brackets += 1;
    else if (sign === '-') negative = true;
  }
  const words = before
    .replace(/[-(+]/g, ' ')
    .replace(/[~\u2248]/g, (sign) => `${sign} `)
    .replace(/ +/g, ' ')
    .trim();
  if (words !== '' && !take(words) && !words.split(' ').every(take)) return null;

  let after = text.slice(last + 1).trim();
  while (after !== '') {
    const sign = after[0] ?? '';
    if (sign === ')') brackets -= 1;
    else if (sign === '-' && !negative) negative = true;
    else if (sign === '%' && parts.suffix === null) parts.suffix = 'percent';
    else if (sign === '(') {
      const [whole = '', inside = ''] = /^\(([^()]*)\)/.exec(after) ?? [];
      if (whole === '' || !take(inside.trim())) return null;
      after = after.slice(whole.length).trimStart();
      continue;
    } else if (sign !== '.' && sign !== ',') {
      const run = /^[^\s()%-]+/.exec(after)?.[0];
      if (run === undefined) return null;
      const suffix = /^[x\u00d7]$/i.test(run)
        ? 'multiple'
        : /^bps?\.?$/i.test(run)
          ? 'basis points'
          : null;
      if (suffix !== null) {
        if (parts.suffix !== null) return null;
        parts.suffix = suffix;
      } else if (take(after)) return finish(parts, text.slice(first, last + 1), negative, brackets);
      else if (!take(run)) return null;
      after = after.slice(run.length).trimStart();
      continue;
    }
    after = after.slice(1).trimStart();
  }
  return finish(parts, text.slice(first, last + 1), negative, brackets);

  function finish(
    into: NumberParts,
    core: string,
    minus: boolean,
    open: number,
  ): NumberParts | null {
    if (open !== 0) return null;
    const sign = minus || before.includes('(') ? '-' : '';
    const point = plainUnder(core, '.');
    const comma = plainUnder(core, ',');
    into.point = point === null ? null : sign + point;
    into.comma = comma === null ? null : sign + comma;
    return point === null && comma === null ? null : into;
  }
}

/** What a figure had beside it that the record does not keep: a word for "about", a footnote's mark. */
function saidBeside({ about, dropped }: NumberParts, text: string): Said[] {
  const said: Said[] = [];
  if (about) {
    const message = `${quoted(text)} is written as an approximate figure, and is read as it stands.`;
    said.push({ code: 'approximate', message });
  }
  if (dropped !== null) {
    const message = `The mark "${dropped}" in ${quoted(text)} is taken for a footnote and left off the figure.`;
    said.push({ code: 'mark_dropped', message });
  }
  return said;
}
/** A reading with what is to be said of it, when there is anything. */
const withNotes = (reading: CellReading, notes: Said[]): CellReading =>
  notes.length === 0 ? reading : { ...reading, notes };

/** Whether a number reads two ways: 1.250 is one and a quarter, or twelve hundred and fifty. */
const twoWays = (parts: NumberParts): boolean =>
  parts.point !== null && parts.comma !== null && !D(parts.point).eq(D(parts.comma));

export interface MarkEvidence {
  /** Some cell can only be read with a point as the decimal mark. */
  point: boolean;
  comma: boolean;
  /** Some cell needs it settled. 1,250 does not: without a word to the contrary its comma groups. */
  open: boolean;
}

/** Which decimal mark the cells of a column show they are written with. */
export function markEvidence(cells: Iterable<BookCell>): MarkEvidence {
  const evidence: MarkEvidence = { point: false, comma: false, open: false };
  for (const { kind, text } of cells) {
    // Only a number with a mark in it says anything, and a workbook's own number has no mark.
    if (kind !== 'text' || !/\d[.,]|[.,]\d/.test(text)) continue;
    const parts = numberParts(text);
    if (parts === null) continue;
    if (parts.point === null) evidence.comma = true;
    else if (parts.comma === null) evidence.point = true;
    else if (twoWays(parts) && !text.includes(',')) evidence.open = true;
  }
  return evidence;
}

/** The number of a cell under the mark its column settled, or null when that must be asked. */
function settledNumber(parts: NumberParts, style: ColumnStyle): string | null {
  if (!twoWays(parts)) return parts.point ?? parts.comma;
  if (style.mark !== null) return style.mark === 'point' ? parts.point : parts.comma;
  // 1,250 with nothing to say otherwise: the comma groups. 1.250 could be either.
  return parts.point !== null && D(parts.point).abs().gte(1000) ? parts.point : null;
}

const CELL_ERROR = 'cell_error';

function errorCell(text: string): CellReading {
  return problem(
    CELL_ERROR,
    text === UNSAVED_FORMULA
      ? 'The cell holds a formula whose result was never saved. Open the file in Excel, save it and add it again.'
      : `The cell holds ${text.trim()}, an error of the spreadsheet. Put the figure right in the file and add it again.`,
  );
}

/** The most a figure on record can hold: eighteen digits before the point. */
const LARGEST = D('1e18');

/** A number without what binary storage left past its fifteenth digit, when that is all it is. */
function withoutNoise(text: string): string {
  const short = plainDecimalOf(text, WORKBOOK_SIGNIFICANT_DIGITS);
  if (short === null || short === text) return text;
  // More than the storage of one number leaves: those are digits someone wrote.
  return D(short).minus(D(text)).abs().lt('0.00001') ? short : text;
}

/** A workbook's own number that is money as it stands: most cells of a large file. */
const MONEY = /^(-?)(\d{1,15})(?:\.(\d{1,2}))?$/;

function readAmount(cell: BookCell, style: ColumnStyle, signed: boolean): CellReading {
  const { text, kind, shown } = cell;
  if (kind === 'number' && shown === undefined && style.unit === '1' && !cell.percent) {
    const [, minus, whole = '', cents = ''] = MONEY.exec(text) ?? [];
    // Nothing to work out: the two places are written out and the digits are the file's own.
    if (minus === '' && style.flip !== true && !/^0\d/.test(whole))
      return { value: `${whole}.${cents.padEnd(2, '0')}`, exact: text };
  }
  if (kind === 'error') return errorCell(text);
  const notes: Said[] = [];
  let number: string;
  let unit: Unit = style.unit;
  let currency = shown?.currency === undefined ? null : currencyNamed(shown.currency);
  if (kind === 'number' && !cell.percent) {
    number = text;
    // The format already divides: what a person sees times the unit is what the cell holds.
    if (shown?.dividedBy !== undefined && unit !== '1')
      number = D(text).div(shown.dividedBy).toFixed();
  } else {
    if (isGap(text)) return GAP;
    if (/^(?:nil|zero|- ?0 ?-)$/i.test(tidy(text))) return { value: '0.00', exact: '0' };
    const parts = kind === 'text' ? numberParts(text) : null;
    if (parts?.suffix !== null) {
      // The file holds 1.07 where a person sees 107%.
      const seen = cell.percent && kind === 'number' ? `${D(text).times(100).toFixed()}%` : text;
      return problem(
        'not_amount',
        `${quoted(seen)} is not an amount this can read. Put one number in the cell, or leave it empty.`,
      );
    }
    const settled = settledNumber(parts, style);
    if (settled === null) return { value: null, question: 'decimalMark' };
    number = withoutNoise(settled);
    if (parts.unit !== null) unit = parts.unit;
    if (parts.currency !== null) currency = parts.currency;
    notes.push(...saidBeside(parts, text));
  }
  let exact = D(number);
  if (unit !== '1') exact = exact.times(unit);
  if (style.flip === true) exact = exact.neg();
  if (!signed && exact.isNegative() && !exact.isZero()) {
    return problem(
      'negative',
      `${quoted(text)} is negative, and this cannot be. Put the sign right in the file, or leave the column out.`,
    );
  }
  if (exact.abs().gte(LARGEST)) {
    return problem('too_large', `${quoted(text)} is larger than any amount this can hold.`);
  }
  const cents = exact.toDecimalPlaces(2);
  const reading: CellReading = {
    value: cents.isZero() ? '0.00' : cents.toFixed(2),
    exact: exact.isZero() ? '0' : exact.toFixed(),
  };
  if (currency !== null) reading.currency = currency;
  if (!cents.eq(exact)) {
    const message = `${moneyWords(exact.toFixed())} has more decimals than money: read as ${moneyWords(cents.toFixed(2))}.`;
    notes.unshift({ code: 'rounded', message });
  }
  return withNotes(reading, notes);
}

/** The places the record holds of a rate and of a multiple. */
const RATE_PLACES = 8;
const MULTIPLE_PLACES = 6;

/** The number of a cell of a rate or a multiple: its mark is always the decimal one. */
function ratio(parts: NumberParts, style: ColumnStyle): string | null {
  if (!twoWays(parts)) return parts.point ?? parts.comma;
  if (style.mark !== null) return style.mark === 'point' ? parts.point : parts.comma;
  // The reading in which the mark does not group is the smaller one.
  const [point, comma] = [parts.point ?? '0', parts.comma ?? '0'];
  return D(point).abs().lt(D(comma).abs()) ? point : comma;
}

const decimalText = (value: ReturnType<typeof D>, places: number): string => {
  const kept = value.toDecimalPlaces(places);
  return kept.isZero() ? '0' : trimFractionZeros(kept.toFixed());
};

/** Shares of a whole, which is all they can be: what we own, and what a fund takes or gives first. */
const OF_THE_WHOLE = new Set([
  'ownership',
  'managementFee',
  'carriedInterest',
  'preferredReturn',
  'offeredFee',
  'offeredCarry',
  'offeredCostShare',
]);
/** What a fee is asked for each year, as a share. */
const FEES = new Set(['managementFee', 'offeredFee']);
/** The most a share can be; null for a return. A fund that invests again what came back passes 100%. */
const mostOf = (field: string): number | null =>
  OF_THE_WHOLE.has(field) ? 1 : field === 'investedShare' ? 2 : null;

function readShare(field: BookField, cell: BookCell, style: ColumnStyle): CellReading {
  const { text, kind } = cell;
  if (kind === 'error') return errorCell(text);
  if (kind !== 'number' && isGap(text)) return GAP;
  const parts = kind === 'number' || kind === 'text' ? numberParts(text) : null;
  if (parts?.unit !== null || parts.currency !== null || parts.suffix === 'multiple')
    return problem(
      'not_percent',
      `${quoted(text)} is not a percentage this can read. Write it as 12.5% or leave it empty.`,
    );
  let share = D(ratio(parts, style) ?? '0');
  if (parts.suffix === 'percent') share = share.div(100);
  else if (parts.suffix === 'basis points') share = share.div(10_000);
  else if (!cell.percent && !share.isZero()) {
    if (style.share === null) return { value: null, question: 'percentStyle' };
    if (style.share === 'points') share = share.div(100);
  }
  const most = mostOf(field.key);
  if (most === null ? share.lt(-1) : share.gt(most) || share.isNegative()) {
    // The file keeps 4.5 for a cell that shows 450%.
    const shown = quoted(cell.percent ? `${decimalText(share.times(100), RATE_PLACES)}%` : text);
    return problem(
      'out_of_range',
      most === null
        ? `${shown} is a return below minus 100%, which cannot be. Put it right in the file, or leave the column out.`
        : `${shown} is not a share between 0% and ${String(most * 100)}%. Put it right in the file, or leave the column out.`,
    );
  }
  return withNotes({ value: decimalText(share, RATE_PLACES) }, saidBeside(parts, text));
}

function readMultiple(cell: BookCell, style: ColumnStyle): CellReading {
  const { text, kind } = cell;
  if (kind === 'error') return errorCell(text);
  if (kind !== 'number' && isGap(text)) return GAP;
  const parts = kind === 'number' || kind === 'text' ? numberParts(text) : null;
  if (parts?.unit !== null || parts.currency !== null || parts.suffix === 'basis points')
    return problem(
      'not_multiple',
      `${quoted(text)} is not a multiple this can read. Write it as 1.8x or leave it empty.`,
    );
  let multiple = D(ratio(parts, style) ?? '0');
  if (parts.suffix === 'percent') multiple = multiple.div(100);
  if (multiple.isNegative() && !multiple.isZero())
    return problem('negative', `${quoted(text)} is negative, and a multiple cannot be.`);
  return withNotes({ value: decimalText(multiple, MULTIPLE_PLACES) }, saidBeside(parts, text));
}

/* ---- Shares, what one costs and how many it becomes ---- */

type Counted = 'shares' | NonNullable<BookField['counts']>;
/** What each sort of quantity is called when a cell is not one, and how it is written. */
const COUNTED: Readonly<Record<Counted, readonly [what: string, how: string]>> = {
  shares: ['a number of shares', 'Write it in digits, such as 1250000'],
  price: ['what one share costs', 'Write it in digits, such as 10.00'],
  ratio: ['a ratio', 'Write 2 for 2:1'],
  rate: ['what one unit was worth in US dollars', 'Write it in digits, such as 1.0832'],
};
/** The places the record keeps after the point, and the digits before it. */
const SHARE_PLACES = 8;
const PRICE_PLACES = 10;
const RATE_OF_A_DAY_PLACES = 8;
const QUANTITY_DIGITS = 24;
const RATE_DIGITS = 20;
type Quantity = Pick<BookField, 'counts'>;
/** The places a quantity is kept to. */
export const placesOfQuantity = ({ counts }: Quantity): number =>
  counts === undefined ? SHARE_PLACES : counts === 'rate' ? RATE_OF_A_DAY_PLACES : PRICE_PLACES;
/** The least number of its sort that is too large for the record. */
export const tooManyFor = (field: Quantity): string =>
  `1e${(field.counts === 'rate' ? RATE_DIGITS : QUANTITY_DIGITS) - placesOfQuantity(field)}`;

/** Words that only say again what is counted: "1,250,000 shares", "$10.00 per share". */
const OF_SHARES = / ?(?:(?:per|\/|a) ?)?(?:shares?|units?)$/i;

const MINUTES_A_DAY = 1440;
/** No ratio is typed with more than this behind its colon; a true fraction seldom falls on so few minutes. */
const MOST_MINUTES = 10;
const DIGITS_OF_A_TIME = 10;
/**
 * The ratio someone typed where the spreadsheet kept a time of day: 2:1 is one minute past two,
 * 121 minutes of 1,440, and no number written by hand has all of those digits.
 */
function typedAsTime(text: string): string | null {
  if ((text.split('.')[1] ?? '').length < DIGITS_OF_A_TIME) return null;
  const minutes = D(text).times(MINUTES_A_DAY);
  const whole = minutes.toDecimalPlaces(0);
  if (minutes.minus(whole).abs().gt('0.000001')) return null;
  const [hours, past] = [whole.div(60).floor(), whole.mod(60)];
  return hours.lt(1) || past.lt(1) || past.gt(MOST_MINUTES)
    ? null
    : `${hours.toFixed()}:${past.toFixed()}`;
}

/** The number of one side of a ratio; null for none, undefined when its comma could mean two things. */
function sideOf(text: string, style: ColumnStyle): string | null | undefined {
  const parts = numberParts(text);
  if (parts?.unit !== null || parts.currency !== null || parts.suffix !== null) return null;
  if (twoWays(parts) && style.mark === null && text.includes(',')) return undefined;
  return ratio(parts, style);
}

/** "2:1", "2 for 1", "2-for-1", "2x" and "2" as shares for one share. */
function readRatio(field: BookField, text: string, style: ColumnStyle): CellReading | null {
  const sides = text.replace(/ ?x$/i, '').split(/:|[ -]for[ -]| to /i);
  const numbers = sides.map((side) => sideOf(side.trim(), style));
  if (numbers.includes(undefined)) return { value: null, question: 'decimalMark' };
  const [many = null, one = '1', ...more] = numbers;
  if (many === null || one === null || more.length > 0 || D(one).isZero()) return null;
  return { value: decimalText(D(many).div(one), placesOfQuantity(field)) };
}

/** What a number of shares written as money is: how much of a note, unless its type says otherwise. */
export const faceAmount = (text: string): Said => ({
  code: 'face_amount',
  message: `${quoted(text)} is an amount of money, so it is read as the face amount of a note.`,
});

function readQuantity(field: BookField, cell: BookCell, style: ColumnStyle): CellReading {
  const { kind, shown } = cell;
  if (kind === 'error') return errorCell(cell.text);
  if (kind !== 'number' && isGap(cell.text)) return GAP;
  const counts: Counted = field.counts ?? 'shares';
  const [what, how] = COUNTED[counts];
  const refused = problem(
    `not_${counts}`,
    `${quoted(cell.text)} is not ${what} this can read. ${how}, or leave it empty.`,
  );
  if ((kind !== 'number' && kind !== 'text') || cell.percent) return refused;
  const text = kind === 'number' ? cell.text : tidy(cell.text);
  const time = counts === 'ratio' && kind === 'number' ? typedAsTime(text) : null;
  if (time !== null) {
    const message = `The spreadsheet turned ${time} into a time of day, which it keeps as ${text}: read as ${time}.`;
    return {
      ...(readRatio(field, time, style) ?? refused),
      notes: [{ code: 'time_of_day', message }],
    };
  }
  if (/^(?:nil|zero)$/i.test(text)) return counts === 'rate' ? refused : { value: '0' };
  const currency = shown?.currency === undefined ? null : currencyNamed(shown.currency);
  if (counts === 'ratio')
    return (currency === null ? readRatio(field, text, style) : null) ?? refused;
  const parts = numberParts(text.replace(OF_SHARES, ''));
  const money = parts?.currency ?? currency;
  if (parts?.suffix !== null || (counts !== 'shares' && parts.unit !== null)) return refused;
  // "EUR 0.92" beside the euro is how many of them a dollar bought, and no rate of this record.
  if (counts === 'rate' && money !== null && !isSameCurrency(money, 'USD')) return refused;
  // One unit of no currency is worth a thousand dollars, so 1,084 is a little more than one.
  const settled = counts === 'rate' ? ratio(parts, style) : settledNumber(parts, style);
  if (settled === null) return { value: null, question: 'decimalMark' };
  // The unit of the amounts is none of the shares: only their own heading and the cell state one.
  const number = D(withoutNoise(settled)).times(parts.unit ?? style.unit);
  if (number.isNegative() && !number.isZero())
    return problem(
      'negative',
      `${quoted(cell.text)} is negative, and ${what} cannot be negative. Put the sign right in the file.`,
    );
  if (number.gte(tooManyFor(field)))
    return problem('too_large', `${quoted(cell.text)} is larger than ${what} this can hold.`);
  const reading: CellReading = { value: decimalText(number, placesOfQuantity(field)) };
  if (counts === 'rate' && D(reading.value ?? '0').isZero())
    return problem(
      'zero_rate',
      `${quoted(cell.text)} comes to zero, and ${what} cannot be zero. Leave it empty until there is a rate.`,
    );
  const notes = saidBeside(parts, cell.text);
  // The dollars of a rate are what it is of: they are the currency of no amount.
  if (money !== null && counts !== 'rate') {
    reading.currency = money;
    if (counts === 'shares') notes.push(faceAmount(cell.text));
  }
  return withNotes(reading, notes);
}

/** No fund takes this much of itself in a year, so a fee of 0.75 beside no other is a question. */
const NO_FEE = '0.1';

/**
 * Whether the plain numbers of a percentage column are points (12.5 is 12.5%) or shares (0.125
 * is). A share of a company is never above the whole, so one number above 1 settles ownership; a
 * return can be, so there the most of the column must agree. Null when it is not settled.
 */
export function shareStyleOf(
  fieldKey: string,
  cells: Iterable<BookCell>,
): 'points' | 'fraction' | null {
  let above = 0;
  let below = 0;
  let isFee = true;
  for (const cell of cells) {
    if (cell.percent || (cell.kind !== 'number' && cell.kind !== 'text')) continue;
    const parts = isGap(cell.text) ? null : numberParts(cell.text);
    if (parts?.suffix !== null) continue;
    const size = D(ratio(parts, PLAIN_STYLE) ?? '0').abs();
    if (size.gt(1)) above += 1;
    // One and nothing else is a hundredth or the whole, so it settles nothing.
    else if (!size.isZero() && !size.eq(1)) {
      below += 1;
      if (size.gte(NO_FEE)) isFee = false;
    }
  }
  if (above + below === 0) return null;
  if (above === 0) return !FEES.has(fieldKey) || isFee ? 'fraction' : null;
  if (below === 0 || OF_THE_WHOLE.has(fieldKey)) return 'points';
  if (above >= below * 2) return 'points';
  return below >= above * 2 ? 'fraction' : null;
}

/* ---- Dates ---- */

/** The twelve months by the words for them, short and long, in the languages the files come in. */
const MONTHS: ReadonlyMap<string, number> = new Map(
  [
    'jan january januar janvier enero gennaio januari janeiro janv ene gen',
    'feb february februar fevrier febrero febbraio februari fevereiro fevr fev',
    'mar march marz maerz mars marzo maart marco mrz mrt',
    'apr april avril abril aprile avr abr',
    'may mai mayo maggio mei maio mag',
    'jun june juni juin junio giugno junho giu',
    'jul july juli juillet julio luglio julho juil lug',
    'aug august aout agosto augustus ago',
    'sep sept september septembre septiembre settembre setembro set',
    'oct october oktober octobre octubre ottobre outubro okt ott out',
    'nov november novembre noviembre novembro',
    'dec december dezember decembre diciembre dicembre dezembro dez dic',
  ].flatMap((words, i) => words.split(' ').map((word): [string, number] => [word, i + 1])),
);
const WEEKDAY =
  /^(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b[.,]?\s*/;
/** The quarter or the half some words count to: "third quarter", "3rd qtr", "first half". */
const NTH_PART = /\b(first|second|third|fourth|1st|2nd|3rd|4th) (quarter|qtr|half)\b/;
const ORDINAL_WORDS: Readonly<Record<string, number>> = {
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  sixth: 6,
};

/** A date as a cell writes it: a day read either way round, or only a period with its last day. */
export interface DateParts {
  dayFirst: string | null;
  monthFirst: string | null;
  /** The last day of the month, quarter, half or year the text names without a day. */
  period: string | null;
}

/** A year written with two digits is of this century up to 79, as spreadsheets read it nearly alike. */
const yearOf = (digits: string): number => {
  const year = Number(digits);
  if (digits.length > 2) return year;
  return year < 80 ? 2000 + year : 1900 + year;
};

const FIRST_YEAR = 1900;
const LAST_YEAR = 2100;
function dayOf(year: string, month: number, day: string): string | null {
  const y = yearOf(year);
  if (y < FIRST_YEAR || y > LAST_YEAR || month < 1 || month > 12) return null;
  const iso = formatIso({ year: y, month, day: Number(day) });
  return isCalendarDate(iso) ? iso : null;
}
const monthEnd = (year: string, month: number): string | null =>
  dayOf(year, month, String(daysInMonth(yearOf(year), month)));

/** The most days a month has. February has 29 in some years. */
const longest = (month: number): number => daysInMonth(2024, month);
/** Whether a number beside a month is its last day. */
const isLastDay = (month: number, day: string): boolean =>
  Number(day) === longest(month) || (month === 2 && Number(day) === 28);

const onlyDay = (day: string | null): DateParts | null =>
  day === null ? null : { dayFirst: day, monthFirst: day, period: null };
const onlyPeriod = (period: string | null): DateParts | null =>
  period === null ? null : { dayFirst: null, monthFirst: null, period };

/** The words of a quarter, a half or a year run together: "third quarter 2026" is "q32026". */
const squeezed = (text: string): string =>
  text
    .replace(NTH_PART, (_, nth: string, what: string) => {
      const count = ORDINAL_WORDS[nth] ?? Number(nth[0]);
      return `${what === 'half' ? 'h' : 'q'}${count}`;
    })
    .replace(/\b(?:quarter|qtr) ([1-4])\b/, 'q$1')
    .replace(/[\s'/,._-]+/g, '');

/** A quarter, a half or a year by name: "Q3 2026", "3Q26", "2026 H1", "FY26", "third quarter 2026". */
function namedPeriod(text: string): string | null {
  const words = squeezed(text);
  const found =
    /^(q|h)([1-4])(?:fy|cy)?(\d{4}|\d{2})$/.exec(words) ??
    /^([1-4])(q|h)(?:fy|cy)?(\d{4}|\d{2})$/.exec(words);
  if (found !== null) {
    const [, a = '', b = '', year = ''] = found;
    const [letter, number] = /\d/.test(a) ? [b, Number(a)] : [a, Number(b)];
    if (letter === 'h' && number > 2) return null;
    return monthEnd(year, number * (letter === 'h' ? 6 : 3));
  }
  const turned =
    /^(?:fy|cy)?(\d{4})(q|h)([1-4])$/.exec(words) ??
    /^(?:fy|cy)?(\d{4})([1-4])(q|h)$/.exec(words) ??
    /^(?:fy|cy)(\d{2})(q|h)([1-4])$/.exec(words) ??
    /^(?:fy|cy)(\d{2})([1-4])(q|h)$/.exec(words);
  if (turned !== null)
    return namedPeriod(`${turned[2] ?? ''}${turned[3] ?? ''} ${turned[1] ?? ''}`);
  const year = /^(?:fy|cy|fye|ye|yearend|year)(\d{4}|\d{2})$/.exec(words)?.[1];
  if (year !== undefined) return monthEnd(year, 12);
  // A year by itself, with nothing that says it is one.
  return /^20\d{2}$/.test(words) ? monthEnd(words, 12) : null;
}

/** What people put before a date: "as of", "quarter ended". */
const BEFORE_DATE =
  /^(?:as of|as at|at|on|dated|per|(?:for the )?(?:quarter|period|year|month|half|qtr) (?:ended|ending|end)|(?:q|p|y|m)\/?e)\b:?\s*/;

/** The text of a date without what people put before it. */
const dateText = (source: string): string =>
  foldAccents(tidy(source)).replace(BEFORE_DATE, '').replace(WEEKDAY, '').trim();
/** Only a date's own marks may stand between its parts. */
const DATE_MARKS = /^[\da-z\s/.,'-]+$/;
const DATE_FILLER = /^(?:st|nd|rd|th|er|of|de|del|the)$/;

/** Reads a date from text, or null when it is not one. Nothing about the column is used here. */
export function dateParts(source: string): DateParts | null {
  let text = dateText(source);
  // A time of day says nothing here.
  text = text
    .replace(
      /[t ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d{1,7})?)?(?: ?[ap]\.?m\.?)?(?:z| ?[+-]\d{2}:?\d{2})?$/,
      '',
    )
    .trim();
  if (/^\d{8}$/.test(text))
    return onlyDay(dayOf(text.slice(0, 4), Number(text.slice(4, 6)), text.slice(6)));

  const tokens = text.match(/\d+|[a-z]+/g) ?? [];
  if (!DATE_MARKS.test(text) || tokens.length === 0) return null;
  const words: string[] = [];
  const numbers: string[] = [];
  let named: number | null = null;
  let monthAt = -1;
  for (const token of tokens) {
    if (/^\d/.test(token)) numbers.push(token);
    else if (MONTHS.has(token)) {
      if (named !== null) return null;
      named = MONTHS.get(token) ?? null;
      monthAt = numbers.length;
    } else if (!DATE_FILLER.test(token)) words.push(token);
  }
  if (words.length > 0) return onlyPeriod(namedPeriod(text));
  const [a = '', b = '', c = ''] = numbers;
  if (named !== null) {
    if (numbers.length === 1) {
      // "Sep-26" and "Sep 2026" are a month; "30 Sep" and "Sep 30" are a day of no year.
      const isYear = a.length === 4 || (a.length === 2 && monthAt === 0 && !isLastDay(named, a));
      return isYear ? onlyPeriod(monthEnd(a, named)) : null;
    }
    if (numbers.length !== 2) return null;
    if (a.length === 4) return b.length === 4 ? null : onlyDay(dayOf(a, named, b));
    return a.length < 3 && (b.length === 4 || b.length === 2) ? onlyDay(dayOf(b, named, a)) : null;
  }
  if (numbers.length === 1) return onlyPeriod(namedPeriod(text));
  if (numbers.length === 2) {
    // 2026-09 and 09/2026 are months; 9/30 is a day of no year.
    if (a.length === 4 && b.length < 3) return onlyPeriod(monthEnd(a, Number(b)));
    return b.length === 4 && a.length < 3 ? onlyPeriod(monthEnd(b, Number(a))) : null;
  }
  if (numbers.length !== 3) return null;
  if (a.length === 4) return onlyDay(dayOf(a, Number(b), c));
  if (a.length > 2 || b.length > 2 || (c.length !== 4 && c.length !== 2)) return null;
  const dayFirst = dayOf(c, Number(b), a);
  const monthFirst = dayOf(c, Number(a), b);
  return dayFirst === null && monthFirst === null ? null : { dayFirst, monthFirst, period: null };
}

const LETTERED =
  /^(.*\d) ?\(?(a|act|actuals?|[befp]|est|estimated?|bud|budget|fcst|forecast|proj|projected|plan)\.?\)?$/i;
/** A period with what stands behind it for whether it came true: "Q3 2026A", "FY2027 (B)". */
export function letteredPeriod(source: string): { parts: DateParts; isActual: boolean } | null {
  const [, period = '', letter = ''] = LETTERED.exec(source.trim()) ?? [];
  const parts = period === '' ? null : dateParts(period);
  return parts === null ? null : { parts, isActual: /^a/i.test(letter) };
}

/** A day and its month as they stand in a date without their year: "09-30". */
const inYear = (month: number, day: number): string =>
  formatIso({ year: 2024, month, day }).slice(5);

/**
 * A day, a month, a quarter or a half that gives no year, as its month and its last day: "Q3",
 * "Sept", "30 Sep", "September 30" and "9/30" are all 09-30. February ends on 02-29. Null for
 * anything else, a date with its year too.
 */
export function dayOfNoYear(source: string): string | null {
  const text = dateText(source);
  const part = squeezed(text);
  const [, first = '', second = ''] =
    /^([qh])([1-4])$/.exec(part) ?? /^([1-4])([qh])$/.exec(part) ?? [];
  if (first !== '') {
    const isHalf = first === 'h' || second === 'h';
    const count = Number(/\d/.test(first) ? first : second);
    const month = count * (isHalf ? 6 : 3);
    return month > 12 ? null : inYear(month, longest(month));
  }
  // Without a word only the last day of a month is told from a share or a ratio: 9/30, not 9/15.
  const [, a = '', b = ''] =
    /^(\d{1,2})[/-](\d{1,2})$/.exec(text) ?? /^(\d{1,2})\.(\d{1,2})\.$/.exec(text) ?? [];
  for (const [month, day] of [
    [Number(a), b],
    [Number(b), a],
  ] as const)
    if (month >= 1 && month <= 12 && isLastDay(month, day)) return inYear(month, Number(day));
  const tokens = text.match(/\d+|[a-z]+/g) ?? [];
  if (!DATE_MARKS.test(text)) return null;
  const [month, ...others] = tokens.flatMap((token) => MONTHS.get(token) ?? []);
  const numbers = tokens.filter((token) => /^\d/.test(token));
  const known = tokens.every(
    (token) => /^\d/.test(token) || MONTHS.has(token) || DATE_FILLER.test(token),
  );
  const [day] = numbers;
  if (month === undefined || others.length > 0 || numbers.length > 1 || !known) return null;
  if (day === undefined) return inYear(month, longest(month));
  const isFirst = tokens[0] === day;
  if (day.length > 2 || Number(day) < 1 || Number(day) > longest(month)) return null;
  // "Sep 26" is September 2026.
  return isFirst || isLastDay(month, day) ? inYear(month, Number(day)) : null;
}

/** A day of no year in some year. The end of February is its 28th or its 29th. */
export function dayInYear(yearless: string, year: number): string {
  const [month = 1, day = 1] = yearless.split('-').map(Number);
  return formatIso({ year, month, day: Math.min(day, daysInMonth(year, month)) });
}

/** The last time a day of no year came round, up to some day: 12-31 up to 2026-09-30 is 2025-12-31. */
export function lastTime(yearless: string, upTo: string): string {
  const { year } = parseIso(upTo);
  const here = dayInYear(yearless, year);
  return here <= upTo ? here : dayInYear(yearless, year - 1);
}

/**
 * The years of days whose year nothing gives. Such a day keeps its place among the others, so that
 * a sheet can be told apart and its columns asked about together, and no real day is mistaken for
 * one. It never leaves the reader: a figure of such a day waits for a person's answer.
 */
const NO_YEARS_FROM = 9900;
export const LAST_OF_NO_YEAR = '9990-12-31';
export const isUnplaced = (day: string): boolean => Number(day.slice(0, 4)) >= NO_YEARS_FROM;

/** The day that figures without a year are counted back from, and where it is said. */
export interface UpTo {
  /** The day itself, or the last one of a year when only a year is given. */
  day: string;
  from: string;
  /** Only a year is given. */
  isYear: boolean;
}
/** What the place says of it: "2026", "Sep 30, 2026". */
export const saidDay = ({ day, isYear }: Pick<UpTo, 'day' | 'isYear'>): string =>
  isYear ? day.slice(0, 4) : dateWords(day);

export interface DateEvidence {
  /** Some cell can only be read with its day first. */
  dayFirst: boolean;
  monthFirst: boolean;
  /** Some cell needs it settled. */
  open: boolean;
}

/** Which way round the cells of a column show their dates go. */
export function dateEvidence(cells: Iterable<BookCell>): DateEvidence {
  const evidence: DateEvidence = { dayFirst: false, monthFirst: false, open: false };
  for (const { kind, text } of cells) {
    if (kind !== 'text' || !/\d/.test(text)) continue;
    const parts = dateParts(text);
    if (parts?.period !== null) continue;
    if (parts.monthFirst === null) evidence.dayFirst = true;
    else if (parts.dayFirst === null) evidence.monthFirst = true;
    else if (parts.dayFirst !== parts.monthFirst) evidence.open = true;
  }
  return evidence;
}

/** The day numbers read as dates when a date column holds plain ones: 1950 to 2099. */
const FIRST_DAY_NUMBER = 18_264;
const LAST_DAY_NUMBER = 73_050;

/** What an exit date says of a holding that has none. */
const NOT_EXITED = new Set(
  'unrealized|unrealised|current|active|held|present|ongoing|open|not exited|still held|n/a - held'.split(
    '|',
  ),
);

const NOT_DATE = 'Write it as 2026-09-30 or 30 Sep 2026.';

/** A day somebody expects is known only so well: a month, a quarter or a year stands for its last day. */
const EXPECTED_DAYS: ReadonlySet<string> = new Set(['expectedClose', 'nextRaise']);
export const isExpected = ({ key }: Pick<BookField, 'key'>): boolean => EXPECTED_DAYS.has(key);

function readDate(field: BookField, cell: BookCell, style: ColumnStyle): CellReading {
  const { text, kind, shown } = cell;
  if (kind === 'error') return errorCell(text);
  const quarter = field.type === 'quarter_end';
  const isOfFigures = quarter || field.key === 'asOf';
  const takesPeriod = isOfFigures || isExpected(field);
  const lastDayOf = (day: string, said: string): CellReading => ({
    value: day,
    notes: [
      {
        code: 'period_end',
        once: true,
        message: `${said} is read as its last day, ${dateWords(day)}.`,
      },
    ],
  });
  const settle = (day: string): CellReading => (quarter ? toQuarterEnd(day, text) : { value: day });

  if (kind === 'date') {
    const { year, month, day } = parseIso(text);
    if (shown?.monthOnly !== true || day !== 1) return settle(text);
    // Typed as a month, kept by the spreadsheet as its first day.
    if (takesPeriod) {
      const end = formatIso({ year, month, day: daysInMonth(year, month) });
      const read = quarter ? toQuarterEnd(end, text) : { value: end };
      return read.value === null ? read : lastDayOf(end, 'A cell that shows only its month');
    }
    return {
      value: text,
      notes: [
        {
          code: 'month_shown',
          once: true,
          message: `The cell shows a month without its day, and holds ${dateWords(text)}. Check that the day is right.`,
        },
      ],
    };
  }
  const bare = tidy(text);
  if (isGap(bare) || (field.key === 'exitDate' && NOT_EXITED.has(bare.toLowerCase()))) return GAP;
  // An empty date cell a formula points at comes through as nought.
  if (/^0(?:\.0+)?$/.test(bare)) return GAP;
  const number = /^(\d{5})(?:\.\d+)?$/.exec(bare)?.[1];
  if (
    number !== undefined &&
    Number(number) >= FIRST_DAY_NUMBER &&
    Number(number) <= LAST_DAY_NUMBER
  ) {
    const day = dateOfDayNumber(number, false);
    const read = day === null ? GAP : settle(day);
    if (day === null || read.value === null) return read;
    const message = `${number} is the number a spreadsheet keeps for a day: read as ${dateWords(day)}.`;
    return { ...read, notes: [{ code: 'day_number', once: true, message }, ...(read.notes ?? [])] };
  }
  const lettered = letteredPeriod(bare);
  const came = lettered?.isActual === true ? lettered.parts : null;
  const parts = kind === 'flag' ? null : (dateParts(bare) ?? came);
  if (parts === null) {
    const ofYear = kind === 'flag' ? null : dayOfNoYear(bare);
    if (ofYear === null)
      return problem('not_date', `${quoted(text)} is not a date this can read. ${NOT_DATE}`);
    if (!isOfFigures || style.upTo === undefined)
      return problem('no_year', `${quoted(text)} names no year. ${NOT_DATE}`);
    const day = lastTime(ofYear, style.upTo.day);
    const read = settle(day);
    if (read.value === null) return read;
    const message = `${quoted(text)} names no year, and is read as ${dateWords(day)}, because ${style.upTo.from} says ${saidDay(style.upTo)}.`;
    return { ...read, notes: [{ code: 'year_taken', once: true, message }, ...(read.notes ?? [])] };
  }
  if (parts.period !== null) {
    const day = style.ofYear?.(bare) ?? parts.period;
    if (!takesPeriod)
      return problem('no_day', `${quoted(text)} names no day, and this needs one. ${NOT_DATE}`);
    if (quarter && !isQuarterEnd(day)) return toQuarterEnd(day, text);
    return lastDayOf(day, quoted(text));
  }
  const { dayFirst, monthFirst } = parts;
  if (dayFirst === null || monthFirst === null || dayFirst === monthFirst)
    return settle(dayFirst ?? monthFirst ?? '');
  if (style.order === null) return { value: null, question: 'dateOrder' };
  return settle(style.order === 'day first' ? dayFirst : monthFirst);
}

/** How far from a quarter's last day a date may lie and still be meant for it. */
const QUARTER_TOLERANCE_DAYS = 7;

/** A quarter's last day from a date near it, said when it moved; a date of no quarter's end is a problem. */
function toQuarterEnd(day: string, text: string): CellReading {
  if (isQuarterEnd(day)) return { value: day };
  const { year, month, day: ofMonth } = parseIso(day);
  let end: string | null = null;
  if (ofMonth === 1 && month % 3 === 0)
    end = formatIso({ year, month, day: daysInMonth(year, month) });
  // The first day of a quarter is as likely its name as a day late for the last one's.
  else if (!(ofMonth === 1 && month % 3 === 1)) {
    const near = alignedQuarterEnd(day, QUARTER_TOLERANCE_DAYS);
    if (isQuarterEnd(near)) end = near;
  }
  if (end === null) {
    return problem(
      'not_quarter_end',
      `${quoted(text)} is not the end of a quarter. Company figures are kept by calendar quarter: give the quarter's last day.`,
    );
  }
  return {
    value: end,
    notes: [
      {
        code: 'quarter_aligned',
        once: true,
        message: `${dateWords(day)} is read as the end of its quarter, ${dateWords(end)}.`,
      },
    ],
  };
}

/* ---- The other types ---- */

const FIRST_VINTAGE = 1980;

function readYear({ text, kind }: BookCell): CellReading {
  if (kind === 'error') return errorCell(text);
  if (isGap(text)) return GAP;
  const digits =
    kind === 'date'
      ? text.slice(0, 4)
      : /^(?:fy|cy|vintage|')?\s?'?(\d{4}|\d{2})(?:\.0+)?$/i.exec(tidy(text))?.[1];
  const year = digits === undefined ? null : yearOf(digits);
  if (year === null || year < FIRST_VINTAGE || year > LAST_YEAR)
    return problem(
      'not_year',
      `${quoted(text)} is not one year. Write it as 2021 or leave it empty.`,
    );
  return { value: String(year) };
}

function readCount({ text, kind }: BookCell): CellReading {
  if (kind === 'error') return errorCell(text);
  if (isGap(text)) return GAP;
  const line = foldAccents(tidy(text));
  const numbers = line.match(/\d+(?:\.\d+)?/g) ?? [];
  const word = line.split(' ').find((part) => Object.hasOwn(ORDINAL_WORDS, part));
  const [only] = numbers;
  if (numbers.length === 1 && only !== undefined && /^\d{1,6}(?:\.0+)?$/.test(only))
    return { value: String(Number(only.split('.')[0])) };
  if (numbers.length === 0 && word !== undefined) return { value: String(ORDINAL_WORDS[word]) };
  return problem('not_count', `${quoted(text)} is not one whole number.`);
}

function readCurrency({ text, kind }: BookCell, context: ValueContext): CellReading {
  if (kind === 'error') return errorCell(text);
  if (isGap(text)) return GAP;
  const named = currencyOfCell(text);
  if (named === null)
    return problem(
      'unknown_currency',
      `${quoted(text)} is not a currency this can read. Use its three-letter code, such as USD or EUR.`,
    );
  return { value: bookCurrencyOf(named, context.bookCurrency) };
}

function readFlag({ text, kind }: BookCell): CellReading {
  if (kind === 'error') return errorCell(text);
  if (isGap(text)) return GAP;
  const word = tidy(text).toLowerCase();
  if (/^(?:yes|y|true|x|1|\u2713|\u2714)$/.test(word)) return { value: 'true' };
  if (/^(?:no|n|false|0)$/.test(word)) return { value: 'false' };
  return problem('not_flag', `${quoted(text)} is neither yes nor no.`);
}

const LONGEST_NAME = 300;
export const LONGEST_TEXT = 4000;

function readName({ text, kind }: BookCell, style: ColumnStyle): CellReading {
  if (kind === 'error') return errorCell(text);
  if (isGap(text)) return GAP;
  const line = text.trim().replace(/\s+/g, ' ');
  if (line.length > LONGEST_NAME)
    return problem('too_long', `${quoted(line)} is too long to be a name. Is it a note?`);
  const account = style.accounts?.get(text.trim());
  if (account !== undefined) {
    const message = `"${line}" is a bank account of "${account.holder}", and is read for it.`;
    return { value: account.holder, notes: [{ code: 'account_of', message }] };
  }
  let name = line;
  let marks = 0;
  for (;;) {
    const mark = style.keepMarks === true ? null : footnoteMark(name);
    const rest = mark === null ? '' : name.slice(0, name.length - mark.length).trimEnd();
    if (rest === '') break;
    name = rest;
    marks += 1;
  }
  if (marks === 0) return { value: line };
  const dropped = line.slice(name.length).trim();
  const [what, taken] =
    marks === 1
      ? [`The mark "${dropped}"`, 'is taken for a footnote']
      : [`The marks "${dropped}"`, 'are taken for footnotes'];
  const message = `${what} after "${name}" ${taken} and left off the name.`;
  return { value: name, notes: [{ code: 'mark_dropped', message }] };
}

function readText(
  field: BookField,
  { text, kind }: BookCell,
  { noteMarks }: ColumnStyle,
): CellReading {
  if (kind === 'error') return errorCell(text);
  if (isGap(text) && !BY_SOMEONE.test(tidy(text).toLowerCase())) return GAP;
  const whole = text.trim();
  const mark = noteMarks === undefined ? null : footnoteMark(whole);
  const name = mark === null ? '' : whole.slice(0, -mark.length).trimEnd();
  if (mark !== null && name !== '' && noteMarks?.has(mark.toLowerCase()) === true) {
    const message = `The mark "${mark}" after "${name}" is taken for a footnote and left off the name.`;
    return { value: name, notes: [{ code: 'mark_dropped', message }] };
  }
  if (whole.length <= LONGEST_TEXT) return { value: whole };
  const more = `The text has ${whole.length} characters, more than the ${LONGEST_TEXT} the record holds`;
  if (field.whole === true) return problem('too_long', `${more}. Make two rows of it.`);
  return {
    value: whole.slice(0, LONGEST_TEXT),
    notes: [
      {
        code: 'shortened',
        message: `${more}: the end is left off.`,
      },
    ],
  };
}

/** The one address of a text: alone, as a link, or behind a name as a mail has it. */
function addressIn(text: string): string | null {
  const line = text.trim();
  const address = (/<([^<>]*)>$/.exec(line)?.[1] ?? line).replace(/^mailto:/i, '').trim();
  return /^[^\s@,;<>]+@[^\s@,;<>.]+(?:\.[^\s@,;<>.]+)+$/.test(address) && address.length <= 254
    ? address
    : null;
}

/** "Kim Example <kim@firm.example>" in its two parts; null for a name alone. */
export function nameWithAddress(text: string): { name: string; address: string } | null {
  const at = text.lastIndexOf('<');
  const address = at < 0 ? null : addressIn(text.slice(at));
  const name = text.slice(0, Math.max(at, 0)).replaceAll('"', '').trim();
  return address === null || name === '' ? null : { name, address };
}

function readEmail({ text, kind }: BookCell): CellReading {
  if (kind === 'error') return errorCell(text);
  if (isGap(text)) return GAP;
  const address = addressIn(text);
  return address === null
    ? problem('not_email', `${quoted(text)} is not one email address.`)
    : { value: address };
}

function readCountry({ text, kind }: BookCell): CellReading {
  if (kind === 'error') return errorCell(text);
  if (isGap(text)) return GAP;
  const code = countryOf(text);
  if (code === null)
    return problem(
      'unknown_country',
      `${quoted(text)} is not a country this portal knows, so it is left empty. Write its name or its two-letter code, such as Germany or DE.`,
    );
  const name = countryNameOf(code);
  // Its own name and its codes need no word; "England" is said to be read as the United Kingdom.
  if (/^[a-z]{2,3}$/i.test(text.trim()) || foldAccents(text.trim()) === foldAccents(name))
    return { value: code };
  return {
    value: code,
    notes: [{ code: 'read_as', once: true, message: `${quoted(text)} is read as ${name}.` }],
  };
}

/** A value the list does not have, as the person said to read it. */
function asSaid(what: string, term: Term | null): CellReading {
  const message = `${what} is ${term === null ? 'left empty' : `read as ${term.label}`}, as you said.`;
  return { value: term?.code ?? null, notes: [{ code: 'read_as', once: true, message }] };
}

const NONE = 'none';
/** The list of regions, whose values a city has as well. */
const REGIONS = 'geography';
const OF_ITS_CITY = 'The cell names a city, and what is read is the region it lies in.';

function readTerm(field: BookField, { text, kind }: BookCell, context: ValueContext): CellReading {
  if (kind === 'error') return errorCell(text);
  const domain = field.domain ?? '';
  const words = wordsOfList(context, domain);
  // "None" says there is nothing, unless the list has a value for it: no protection, no compounding.
  if (isGap(text) && !(termKey(text) === NONE && words.has(NONE))) return GAP;
  const answer = context.answers?.get(listQuestion(domain, text) ?? '');
  if (answer !== undefined) return asSaid(quoted(text), answer);
  const list = context.lists.get(domain) ?? [];
  const term = valueNamed(text, words);
  if (term === null) {
    const place = context.places === true && domain === REGIONS ? regionOf(text, words) : null;
    if (place !== null)
      return { value: place.code, notes: [{ code: 'read_as', once: true, message: OF_ITS_CITY }] };
    const others = context.answers?.get(questionOfOthers(domain));
    if (others !== undefined) return asSaid('What is not on the list', others);
    const has =
      list.length === 0 ? '' : ` The list has: ${list.map(({ label }) => label).join(', ')}.`;
    return problem(
      'unknown_term',
      `${quoted(text)} is not on the list for this field, so it is left empty.${has}`,
    );
  }
  const written = foldAccents(text.trim());
  const own = [term.code, term.label, term.code.slice(term.code.indexOf('.') + 1)];
  if (own.some((word) => foldAccents(word) === written)) return { value: term.code };
  return {
    value: term.code,
    notes: [{ code: 'read_as', once: true, message: `${quoted(text)} is read as ${term.label}.` }],
  };
}

/** Where "nil" is nought. For a name, a day or a word of a list it says that there is none. */
const FIGURES: ReadonlySet<BookField['type']> = new Set([
  'amount',
  'signed',
  'percent',
  'multiple',
  'quantity',
]);

/** One cell as a value of a field, under what its column says. */
export function readCell(
  field: BookField,
  cell: BookCell,
  column: ColumnStyle,
  context: ValueContext,
): CellReading {
  if (cell.kind === 'empty') return GAP;
  if (!FIGURES.has(field.type) && cell.text.trim().toLowerCase() === 'nil') return GAP;
  // A workbook's own number has a point, whatever mark the texts of its column are written with.
  const style: ColumnStyle = cell.kind === 'number' ? { ...column, mark: 'point' } : column;
  switch (field.type) {
    case 'amount':
      return readAmount(cell, style, false);
    case 'signed':
      return readAmount(cell, style, true);
    case 'percent':
      return readShare(field, cell, style);
    case 'multiple':
      return readMultiple(cell, style);
    case 'quantity':
      return readQuantity(field, cell, style);
    case 'date':
    case 'quarter_end':
      return readDate(field, cell, style);
    case 'year':
      return readYear(cell);
    case 'count':
      return readCount(cell);
    case 'currency':
      return readCurrency(cell, context);
    case 'country':
      return readCountry(cell);
    case 'flag':
      return readFlag(cell);
    case 'term':
      return readTerm(field, cell, context);
    case 'email':
      return readEmail(cell);
    case 'name':
      return readName(cell, style);
    case 'text':
      return readText(field, cell, style);
  }
}
