import { D } from '@pb/calc';

/*
 * Printed amounts. Administrators write them in more ways than one pattern can hold: a currency
 * before or after, a loss in brackets or with a minus before or behind, thousands parted by a
 * comma, a point, a space or an apostrophe, a scale word of their own. So a figure is scanned
 * from left to right, one part at a time, and anything the scan does not understand is no amount.
 * Nothing here is ever a JavaScript number: the digits stay text.
 */

export type Scale = 'ones' | 'thousands' | 'millions' | 'billions';

/** What stands before the decimals: 1,234.50 or 1.234,50. */
export type DecimalMark = '.' | ',';

export interface Amount {
  /**
   * The figure in plain digits with its sign and the decimals it is printed with; a percentage as
   * a share of one ("62.50%" is '0.6250'). Null when the paper shows a dash or "n/a": it states
   * nothing there.
   */
  value: string | null;
  kind: 'plain' | 'percent' | 'multiple';
  /** As written beside the figure: an ISO code, or '$' until the paper says which dollar. */
  currency: string | null;
  /** The figure's own scale word ("million"), never the page's. */
  scale: Scale | null;
  /** Decimals printed. */
  places: number;
  /** Written as only a figure is: grouped, with decimals, a sign, a currency, a percent or a scale. */
  strong: boolean;
}

export interface FoundAmount {
  amount: Amount;
  /** Where the amount ends in the text. */
  end: number;
}

/** Hyphen, non-breaking hyphen, figure dash, en dash, em dash, minus sign. */
const DASHES = '-\u2010\u2011\u2012\u2013\u2014\u2212';
const APOSTROPHES = "'\u2018\u2019";
const RAISED = '*\u2020\u2021\u00a7\u00b9\u00b2\u00b3\u2070\u2074\u2075\u2076\u2077\u2078\u2079';

const isDigit = (char: string | undefined): boolean =>
  char !== undefined && char >= '0' && char <= '9';
const isLetter = (char: string | undefined): boolean => char !== undefined && /\p{L}/u.test(char);
const isSpace = (char: string | undefined): boolean => char !== undefined && /\s/.test(char);
const isDash = (char: string | undefined): boolean => char !== undefined && DASHES.includes(char);

/** Every way a currency stands beside a figure, the longest first where one begins another. */
const CURRENCY_SIGNS: readonly (readonly [string, string])[] = [
  ['US$', 'USD'],
  ['U.S.$', 'USD'],
  ['U.S. $', 'USD'],
  ['USD$', 'USD'],
  ['AU$', 'AUD'],
  ['A$', 'AUD'],
  ['CDN$', 'CAD'],
  ['CA$', 'CAD'],
  ['C$', 'CAD'],
  ['HK$', 'HKD'],
  ['NZ$', 'NZD'],
  ['NT$', 'TWD'],
  ['S$', 'SGD'],
  ['R$', 'BRL'],
  ['$', '$'],
  ['\u20ac', 'EUR'],
  ['\u00a3', 'GBP'],
  ['\u00a5', '\u00a5'],
  ['\u20b9', 'INR'],
  ['\u20a9', 'KRW'],
  ['\u20aa', 'ILS'],
];
/** Codes read as currencies beside a figure. */
export const CURRENCY_CODES: ReadonlySet<string> = new Set(
  (
    'USD EUR GBP CHF JPY CNY AUD CAD HKD SGD NZD SEK NOK DKK PLN CZK HUF INR KRW ILS ' +
    'BRL MXN ZAR AED SAR QAR KWD TWD THB TRY'
  ).split(' '),
);

/** The currency written at a place in a text, and where its sign ends. */
export function currencyAt(text: string, at: number): { code: string; end: number } | null {
  // Every sign and every code starts with a capital or a sign of its own.
  const first = text[at] ?? ' ';
  if (first === ' ' || isDigit(first) || (first >= 'a' && first <= 'z')) return null;
  if (!isLetter(text[at - 1])) {
    const word = text.slice(at, at + 3).toUpperCase();
    if (text.slice(at, at + 3) === word && !isLetter(text[at + 3]) && text[at + 3] !== '$') {
      if (CURRENCY_CODES.has(word)) return { code: word, end: at + 3 };
      if (word === 'RMB') return { code: 'CNY', end: at + 3 };
    }
  }
  for (const [sign, code] of CURRENCY_SIGNS) {
    if (text.startsWith(sign, at) && !(isLetter(sign[0]) && isLetter(text[at - 1])))
      return { code, end: at + sign.length };
  }
  return null;
}

const SCALE_WORDS: ReadonlyMap<string, Scale> = new Map([
  ['k', 'thousands'],
  ['thousand', 'thousands'],
  ['thousands', 'thousands'],
  ['m', 'millions'],
  ['mm', 'millions'],
  ['mn', 'millions'],
  ['mio', 'millions'],
  ['mil', 'millions'],
  ['mln', 'millions'],
  ['million', 'millions'],
  ['millions', 'millions'],
  ['b', 'billions'],
  ['bn', 'billions'],
  ['bln', 'billions'],
  ['billion', 'billions'],
  ['billions', 'billions'],
]);

const PERCENT_WORDS: ReadonlySet<string> = new Set(['percent', 'pct']);

/** The letters that start at a place, or '' when none do. */
function wordAt(text: string, at: number): string {
  let end = at;
  while (isLetter(text[end])) end += 1;
  return text.slice(at, end);
}

interface Digits {
  whole: string;
  decimals: string;
  grouped: boolean;
  end: number;
}

/** The digits of one figure with the marks between them taken out, or null when they make none. */
function digitsAt(text: string, from: number, mark: DecimalMark): Digits | null {
  let end = from;
  const run = (): string => {
    const start = end;
    while (isDigit(text[end])) end += 1;
    return text.slice(start, end);
  };
  const first = run();
  const parts: { sign: string; digits: string }[] = [];
  for (;;) {
    const sign = text[end];
    if (sign === undefined || !isDigit(text[end + 1])) break;
    if (isSpace(sign)) {
      // A space parts thousands only: three digits after it, and no decimals before it.
      const three = [1, 2, 3].every((n) => isDigit(text[end + n])) && !isDigit(text[end + 4]);
      const goesOn = parts.every((part) => part.sign === ' ');
      if (!three || !goesOn || first.length > 3 || first.length === 0) break;
      end += 1;
      parts.push({ sign: ' ', digits: run() });
    } else if (sign === '.' || sign === ',' || APOSTROPHES.includes(sign)) {
      end += 1;
      parts.push({ sign: APOSTROPHES.includes(sign) ? "'" : sign, digits: run() });
    } else break;
  }
  const read = groupsOf(first, parts, mark);
  return read === null ? null : { ...read, end };
}

function groupsOf(
  first: string,
  parts: readonly { sign: string; digits: string }[],
  mark: DecimalMark,
): Omit<Digits, 'end'> | null {
  const last = parts[parts.length - 1];
  if (last === undefined) return whole(first, [], '');
  const before = parts.slice(0, -1);
  const isPoint = last.sign === '.' || last.sign === ',';
  const alone = before.every((part) => part.sign !== last.sign);
  const groupsThousands = last.digits.length === 3 && first.length <= 3 && first !== '0';
  const decimal =
    isPoint &&
    alone &&
    (before.length > 0 || last.sign === mark || !groupsThousands || first === '');
  return decimal ? whole(first, before, last.digits) : whole(first, parts, '');
}

/** The whole digits when their groups are ones people write: threes, or the pairs of the Indian way. */
function whole(
  first: string,
  groups: readonly { sign: string; digits: string }[],
  decimals: string,
): Omit<Digits, 'end'> | null {
  if (groups.length === 0) {
    if (first.length > 1 && first.startsWith('0')) return null;
    return { whole: first === '' ? '0' : first, decimals, grouped: false };
  }
  const sizes = groups.map((group) => group.digits.length);
  const threes = sizes.every((size) => size === 3) && first.length <= 3;
  const pairs =
    sizes[sizes.length - 1] === 3 &&
    sizes.slice(0, -1).every((size) => size === 2) &&
    first.length <= 2 &&
    groups.every((group) => group.sign === ',');
  const oneSign = groups.every((group) => group.sign === groups[0]?.sign);
  if (first === '' || first.startsWith('0') || !oneSign || !(threes || pairs)) return null;
  return { whole: first + groups.map((group) => group.digits).join(''), decimals, grouped: true };
}

/** A footnote mark set behind a figure in ordinary type: "(1)", "[a]". */
const NOTE = /^[([](?:\d{1,2}|[a-z])[)\]]/i;

interface Lead {
  /** Where the digits should begin. */
  at: number;
  /** The bracket that has to close behind the figure. */
  bracket: string | null;
  minus: boolean;
  currency: string | null;
}

/** What may stand before the digits, in any order: a bracket, a minus, a currency, a space. */
function leadAt(text: string, from: number): Lead {
  const lead: Lead = { at: from, bracket: null, minus: false, currency: null };
  for (;;) {
    const char = text[lead.at];
    if (char === undefined) return lead;
    if (isSpace(char) || char === '+') lead.at += 1;
    else if ((char === '(' || char === '[') && lead.bracket === null) {
      lead.bracket = char === '(' ? ')' : ']';
      lead.at += 1;
    } else if (isDash(char) && !lead.minus) {
      lead.minus = true;
      lead.at += 1;
    } else {
      const sign: { code: string; end: number } | null =
        lead.currency === null ? currencyAt(text, lead.at) : null;
      if (sign === null) return lead;
      lead.currency = sign.code;
      lead.at = sign.end;
    }
  }
}

interface Tail {
  end: number;
  kind: Amount['kind'];
  scale: Scale | null;
  minus: boolean;
  currency: string | null;
}

/** What may stand behind the digits: the closing bracket, a percent sign, a scale word, a currency, a mark. */
function tailAt(text: string, from: number, lead: Lead): Tail {
  const tail: Tail = {
    end: from,
    kind: 'plain',
    scale: null,
    minus: lead.minus,
    currency: lead.currency,
  };
  let closed = lead.bracket === null;
  /** Takes the next part and answers where it ends, or null when what follows is not the figure's. */
  const next = (at: number): number | null => {
    const char = text[at];
    if (char === undefined) return null;
    if (!closed && char === lead.bracket) {
      closed = true;
      return at + 1;
    }
    if (RAISED.includes(char)) return at + 1;
    if (closed && NOTE.test(text.slice(at, at + 4)))
      return at + (NOTE.exec(text.slice(at, at + 4))?.[0].length ?? 0);
    if (at === tail.end && isDash(char) && !tail.minus && lead.bracket === null) {
      tail.minus = endsHere(text, at + 1);
      return tail.minus ? at + 1 : null;
    }
    if (tail.kind !== 'plain') return null;
    const word = wordAt(text, at);
    const small = word.toLowerCase();
    const stands = !isDigit(text[at + word.length]);
    if (char === '%' || PERCENT_WORDS.has(small)) {
      tail.kind = 'percent';
      return at + Math.max(word.length, 1);
    }
    if (tail.scale === null && stands && (small === 'x' || char === '\u00d7')) {
      tail.kind = 'multiple';
      return at + 1;
    }
    const scale = tail.scale === null && stands ? SCALE_WORDS.get(small) : undefined;
    if (scale !== undefined) {
      tail.scale = scale;
      return at + word.length;
    }
    const sign = tail.currency === null ? currencyAt(text, at) : null;
    if (sign === null) return null;
    tail.currency = sign.code;
    return sign.end;
  };
  for (;;) {
    let at = tail.end;
    while (isSpace(text[at])) at += 1;
    const end = next(at);
    if (end === null) return tail;
    tail.end = end;
  }
}

/** The amount written at a place in a text, or null when none begins there. */
export function amountAt(text: string, from: number, mark: DecimalMark): FoundAmount | null {
  const lead = leadAt(text, from);
  if (!isDigit(text[lead.at]) && !(text[lead.at] === '.' && isDigit(text[lead.at + 1])))
    return null;
  const digits = digitsAt(text, lead.at, mark);
  if (digits === null) return null;
  const { end, kind, scale, minus, currency } = tailAt(text, digits.end, lead);
  if (joinsOn(text, end)) return null;
  const negative = lead.bracket !== null || minus;
  const printed = `${digits.whole}${digits.decimals === '' ? '' : `.${digits.decimals}`}`;
  const places = digits.decimals.length;
  const strong =
    digits.grouped ||
    places > 0 ||
    negative ||
    currency !== null ||
    scale !== null ||
    kind !== 'plain';
  const value = signed(printed, negative, kind, places);
  return { amount: { value, kind, currency, scale, places, strong }, end };
}

/** A sign that stands in a cell of its own before its figure: "$", "-$", "(", "($". */
export function loneLead(text: string): { currency: string | null; negative: boolean } | null {
  const lead = leadAt(text, 0);
  if (text.trim() === '' || lead.at < text.length || (lead.currency === null && !lead.bracket))
    return null;
  return { currency: lead.currency, negative: lead.minus || lead.bracket !== null };
}

function signed(printed: string, negative: boolean, kind: Amount['kind'], places: number): string {
  const figure =
    kind === 'percent'
      ? D(printed)
          .div('100')
          .toFixed(places + 2)
      : printed;
  return negative && !D(figure).isZero() ? `-${figure}` : figure;
}

/** Whether a sign behind a figure is the end of it, and not a range or a date going on. */
const endsHere = (text: string, at: number): boolean =>
  text[at] === undefined || isSpace(text[at]) || text[at] === ')';

/** A figure that runs on into a letter, a slash or another figure is a date, a range or a code. */
function joinsOn(text: string, end: number): boolean {
  const char = text[end];
  if (char === undefined) return false;
  if (isLetter(char) || isDigit(char)) return true;
  if (char === '/' || char === ':' || char === '.' || char === ',') return isDigit(text[end + 1]);
  return isDash(char) && (isDigit(text[end + 1]) || isLetter(text[end + 1]));
}

const NOTHING: Omit<Amount, 'currency'> = {
  value: null,
  kind: 'plain',
  scale: null,
  places: 0,
  strong: true,
};
const NOT_STATED = /^(?:n\/?a|n\.a\.?|n\/?m|n\.m\.?|not applicable|not available|not meaningful)$/i;
const NOUGHT = /^(?:nil|zero|-\s?0\s?-)$/i;

/** A dash where a figure would stand, with or without a currency, a bracket or a percent sign. */
function isDashOnly(text: string): boolean {
  let dashes = 0;
  let at = 0;
  while (at < text.length) {
    const char = text[at];
    const sign = currencyAt(text, at);
    if (isDash(char)) dashes += 1;
    else if (sign !== null) {
      at = sign.end;
      continue;
    } else if (!isSpace(char) && !'()%x'.includes(char ?? '')) return false;
    at += 1;
  }
  return dashes >= 1 && dashes <= 3;
}

/** The amount a whole text is, or null when it is anything else. */
export function amountOf(text: string, mark: DecimalMark): Amount | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (NOT_STATED.test(trimmed) || isDashOnly(trimmed)) return { ...NOTHING, currency: null };
  if (NOUGHT.test(trimmed)) return { ...NOTHING, currency: null, value: '0' };
  const found = amountAt(trimmed, 0, mark);
  return found !== null && found.end === trimmed.length ? found.amount : null;
}

export interface TailAmount {
  /** What stands before the amount. */
  label: string;
  amount: Amount;
  /** Where the amount begins in the text. */
  at: number;
}

/** The words before and the amount behind, for a label and its figure drawn as one piece of text. */
export function tailAmount(text: string, mark: DecimalMark): TailAmount | null {
  const words = [...text.matchAll(/\S+/g)];
  let found: TailAmount | null = null;
  // The longest amount that ends the text wins: "USD 12.34 million" over "million".
  for (let index = words.length - 1; index > 0 && index >= words.length - 6; index -= 1) {
    const at = words[index]?.index ?? 0;
    const amount = amountOf(text.slice(at), mark);
    const label = text.slice(0, at).trim();
    if (amount !== null && label !== '') found = { label, amount, at };
  }
  if (found === null) return gluedAmount(text, words[words.length - 1]?.index ?? 0, mark);
  // "Sample Maple Logistics$ 147,164,050": the sign touches the label, and is the figure's.
  const sign = GLUED_SIGN.exec(found.label);
  const signed = sign === null ? null : amountOf(text.slice(sign.index), mark);
  if (sign === null || signed === null) return found;
  return { label: found.label.slice(0, sign.index).trim(), amount: signed, at: sign.index };
}
const GLUED_SIGN = /(?:\bUS)?[$\u20ac\u00a3]$/;

/**
 * The amount in a last word that begins with letters: a label as wide as its column runs into its
 * figure, "(depreciation)(113,050)". Only its thousands mark tells such a figure from a name.
 */
function gluedAmount(text: string, word: number, mark: DecimalMark): TailAmount | null {
  for (let at = word + 1; at < text.length; at += 1) {
    const [before = '', first = ''] = [text[at - 1], text[at]];
    // "Holdings, Inc.57,181,680": the stop is the short form's, but a number's in "No.57,181".
    const isStop = before === '.' && !/\bno\.$/i.test(text.slice(0, at));
    if (!/[\p{L})]/u.test(before) && !(isStop && /[$\u20ac\u00a3\d]/.test(first))) continue;
    // "Foods LLC$192,409,720": the capital before the sign is the last of the company's own.
    if (/\p{Lu}/u.test(before) && isLetter(first)) continue;
    const rest = text.slice(at);
    const amount = /\d[.,]\d{3}/.test(rest) ? amountOf(rest, mark) : null;
    if (amount !== null) return { label: text.slice(0, at), amount, at };
  }
  return null;
}

/** Whether a whole text is a figure and could be nothing else, a dash for one included. */
export function isStrongAmount(text: string): boolean {
  return (amountOf(text, '.') ?? amountOf(text, ','))?.strong === true;
}

/**
 * Where amounts that touch are parted: "$1,300.00$1,158.00" before a sign that leads its amount,
 * "1.300,00€1.158,00€" behind one that ends it, "(1,234)(5,678)" between the brackets. Nowhere
 * unless every part is an amount.
 */
export function seamsOf(word: string): number[] {
  const steps: { at: number; as: 'digit' | 'sign' | 'opens' | 'closes' | 'other' }[] = [];
  for (let at = 0; at < word.length;) {
    const char = word[at] ?? '';
    const sign = currencyAt(word, at);
    if (sign !== null) steps.push({ at, as: 'sign' });
    else if (isDigit(char)) steps.push({ at, as: 'digit' });
    else if (char === '(') steps.push({ at, as: 'opens' });
    else if (/[)%x]/.test(char)) steps.push({ at, as: 'closes' });
    else if (!`.,${APOSTROPHES}`.includes(char)) steps.push({ at, as: 'other' });
    at = sign?.end ?? at + 1;
  }
  const leads = steps[steps.length - 1]?.as !== 'sign';
  const seams = steps.flatMap(({ at, as }, index) => {
    const before = steps[index - 1]?.as;
    const begins = as === 'opens' || as === 'digit' || (as === 'sign' && leads);
    const ended =
      before === 'closes' ||
      (before === 'digit' && as !== 'digit') ||
      (before === 'sign' && !leads);
    return begins && ended ? [at] : [];
  });
  const parts = [0, ...seams].map((from, index) => word.slice(from, seams[index]));
  const all = parts.every((part) => isStrongAmount(part) && !NOTE.test(part));
  return all ? seams : [];
}

/** Whether a word begins a new figure beside the figure before it, rather than ending that one. */
export function opensAmount(word: string, before: string): boolean {
  if (NOTE.test(word)) return false;
  // "1.234,00 €." at the end of a sentence.
  const both = `${before} ${word.replace(/[.,;:]$/, '')}`;
  const joined = amountOf(both, '.') ?? amountOf(both, ',');
  if (joined !== null) return false;
  const sign = currencyAt(word, 0);
  const rest = word.slice(sign?.end ?? 0);
  const isWord = isLetter(rest[1]) && currencyAt(rest, 1) === null;
  return sign !== null || isDigit(rest[0]) || (/^[(.[]/.test(rest) && !isWord) || isDash(rest[0]);
}

/**
 * How the paper writes its decimals, by the figures that can be read only one way; a point when
 * nothing tells. "1,234" alone counts for little, since either way of writing allows it.
 */
export function decimalMarkOf(texts: readonly string[]): DecimalMark {
  let comma = 0;
  let point = 0;
  for (const text of texts) {
    for (const [figure] of text.matchAll(/\d[\d.,]*\d/g)) {
      const signs = [...figure].filter((char) => char === '.' || char === ',');
      const last = signs[signs.length - 1];
      if (last === undefined) continue;
      const behind = figure.length - figure.lastIndexOf(last) - 1;
      const both = new Set(signs).size === 2;
      const vote = (decimal: string, weight: number): void => {
        if (decimal === ',') comma += weight;
        else point += weight;
      };
      const other = last === ',' ? '.' : ',';
      if (both) vote(last, 6);
      else if (signs.length > 1) {
        if (
          figure
            .split(last)
            .slice(1)
            .every((group) => group.length === 3)
        )
          vote(other, 6);
      } else if (behind === 3 && !figure.startsWith('0')) vote(other, 1);
      else vote(last, 2);
    }
  }
  return comma > point ? ',' : '.';
}
