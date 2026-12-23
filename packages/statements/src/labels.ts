import type { IsoDate } from '@pb/calc';
import { CURRENCY_CODES } from './amounts.js';
import { datesIn, periodIn, placesOf, withoutDates } from './dates.js';
import type { DayOrder } from './dates.js';
import { withoutNote } from './scale.js';
import type { MoneyNote } from './scale.js';
import { EITHER_WAY } from './vocabulary.js';
import type { Concept, Name, Vocabulary } from './vocabulary.js';
import { eitherWay } from './ways.js';
import { plainWords } from './words.js';

/*
 * What a printed label says. "Less: your distributions since inception ($000s)" is the name
 * "distributions" with four things said about it: a sign, whose they are, when, and in what unit.
 * The name is looked up in the written list; everything around it has to be a word that is known
 * too, or the label is left alone. A label with one word the reader does not know ("Contributions
 * to escrow") names something else.
 */

/** Which stretch of time a label or a heading speaks of. */
export type When =
  'opening' | 'closing' | 'period' | 'quarter' | 'month' | 'year' | 'to_date' | 'ltm';

export interface Said {
  when: When | null;
  /** It speaks of an earlier period or year than the paper's own. */
  prior: 'period' | 'year' | null;
  /** Whose it is, when the words say so. */
  scope: 'ours' | 'fund' | null;
  total: boolean;
  /** "Less:" and "Plus:" in front of the name. */
  sign: '-' | '+' | null;
  /** A balance after carried interest, or before it. */
  carry: 'net' | 'gross' | null;
  /** On a notice: the figure as it stood before this call or payment, as it stands after, or of it alone. */
  call: 'before' | 'after' | 'this' | null;
  /** An unfunded commitment with the recallable distributions in it, or without. */
  recall: 'with' | 'without' | null;
  /** The label is of a percentage: "Contributions (%)". */
  percent: boolean;
}

export interface Label extends Said {
  /** As printed. */
  text: string;
  name: Name | null;
  /** The day a label puts its figure at: "Partners' capital, June 30, 2026". */
  asOf: IsoDate | null;
  /** The first day, when the label names a stretch of time. */
  start: IsoDate | null;
  /** A year beside words that say a time and name nothing: "YTD 2026". */
  year: number | null;
  note: MoneyNote | null;
  /** What the part of a notice is said to be about: "sale of Sample Tide Energy". */
  about: string | null;
  /** What stands in brackets behind the name and is not known here: "pre-IFRS 16". */
  aside: string | null;
}

const SILENT: Said = {
  when: null,
  prior: null,
  scope: null,
  total: false,
  sign: null,
  carry: null,
  call: null,
  recall: null,
  percent: false,
};

type Side = 'before' | 'after' | 'both';
/** What a phrase says before a name and behind one: "Fund NAV" is the fund's, "due from the fund" is ours. */
const front = new Map<string, Partial<Said>>();
const back = new Map<string, Partial<Said>>();
const say = (effect: Partial<Said>, words: readonly string[], side: Side = 'both'): void => {
  for (const phrase of words) {
    const key = plainWords(phrase).join(' ');
    if (side !== 'after') front.set(key, effect);
    if (side !== 'before') back.set(key, effect);
  }
};

say({ when: 'opening' }, [
  'beginning',
  'opening',
  'starting',
  'initial',
  'start',
  'beginning balance',
  'opening balance',
  'starting balance',
  'beginning of period',
  'beginning of the quarter',
  'beginning of the month',
  'beginning of year',
  'start of period',
  'start of quarter',
  'start of year',
  'brought forward',
  'forward',
  'b/f',
  'bf',
  'bop',
  'boq',
  'carried from prior period',
  'starting period',
  'starting period balance',
  'beginning period balance',
]);
say({ when: 'closing' }, [
  'ending',
  'closing',
  'end',
  'final',
  'ending balance',
  'closing balance',
  'end of period',
  'end of quarter',
  'end of the month',
  'end of year',
  'period end',
  'quarter end',
  'year end',
  'carried forward',
  'c/f',
  'cf',
  'eop',
  'eoq',
  'ending period',
  'ending period balance',
  'current',
  'latest',
]);
say({ when: 'opening', prior: 'period' }, [
  'prior period',
  'previous period',
  'prior quarter',
  'previous quarter',
  'last quarter',
  'last period',
  'prior',
  'previous',
  'previously',
  'prior period end',
  'prior quarter end',
  'previous statement',
  'prior statement',
  'last statement',
]);
say({ when: 'period' }, [
  'period',
  'this period',
  'current period',
  'reporting period',
  'made during the period',
  'paid during the period',
  'received during the period',
  'applied during the period',
  'period ended',
  'period ending',
  'periodic',
]);
say({ when: 'quarter' }, [
  'quarter',
  'this quarter',
  'current quarter',
  'quarterly',
  'qtd',
  'quarter to date',
  'quarter ended',
  'quarter ending',
  'three months ended',
  '3 months ended',
  'three months',
  '3 months',
]);
say({ when: 'month' }, [
  'month',
  'this month',
  'current month',
  'mtd',
  'month to date',
  'month ended',
  'one month ended',
  '1 month ended',
  'one month',
  '1 month',
]);
say({ when: 'year' }, [
  'year',
  'this year',
  'current year',
  'ytd',
  'year to date',
  'calendar year to date',
  'fiscal year to date',
  'calendar ytd',
  'fiscal ytd',
  'fytd',
  'year ended',
  'six months ended',
  '6 months ended',
  'six months',
  '6 months',
  'nine months ended',
  '9 months ended',
  'nine months',
  '9 months',
]);
say({ when: 'to_date' }, [
  'to date',
  'total to date',
  'since inception',
  'inception to date',
  'itd',
  'cumulative',
  'cumulative to date',
  'cumulative since inception',
  'aggregate',
  'life to date',
  'ltd',
  'lifetime',
  'inception',
  'from inception',
  'from inception to date',
  'period from inception',
  'period from inception to date',
  'period since inception',
  'since inception to date',
  'since initial closing',
  'since first closing',
  'since initial investment',
  'since commencement',
  'since commencement of operations',
  'si',
  'so far',
  'total so far',
  'until now',
]);
say({ when: 'ltm' }, [
  'ltm',
  'ttm',
  'l12m',
  'last twelve months',
  'latest twelve months',
  'trailing twelve months',
  'rolling twelve months',
  'twelve months ended',
  'twelve months',
  'last 12 months',
  'trailing 12 months',
  'rolling 12 months',
  '12 months ended',
  '12 months',
]);
say({ prior: 'year' }, [
  'prior year',
  'previous year',
  'last year',
  'year ago',
  'a year ago',
  'year earlier',
  'a year earlier',
  'prior year period',
  'same period last year',
  'py',
]);
say({ scope: 'ours' }, [
  'your',
  'our',
  'your share',
  'our share',
  'your portion',
  'your account',
  'your pro rata share',
  'your allocable share',
  'investor share',
  'lp share',
  'limited partner share',
  'partner share',
  'attributable to you',
  'attributable to investor',
  'attributable to limited partner',
  'allocated to you',
  'allocated to investor',
  'to you',
  'from you',
  'by you',
  'you',
]);
say({}, [
  'investor',
  'limited partner',
  'lp',
  'partner',
  'member',
  'shareholder',
  'to partners',
  'to limited partners',
  'to lps',
  'to investors',
  'to members',
  'from partners',
  'from limited partners',
  'from lps',
  'from investors',
  'by partners',
  'by limited partners',
  'by lps',
  'by investors',
]);
say(
  { scope: 'fund' },
  [
    'fund',
    'partnership',
    'total fund',
    'fund total',
    'total partnership',
    'vehicle',
    'total vehicle',
    'fund level',
    'all partners',
    'all investors',
  ],
  'before',
);
say(
  {},
  [
    'to fund',
    'to the partnership',
    'fund',
    'partnership',
    'in partnership',
    'by fund',
    'to vehicle',
  ],
  'after',
);
say({ total: true }, ['total', 'grand total', 'sum']);
say({ sign: '-' }, ['less', 'minus', 'deduct'], 'before');
say({ sign: '+' }, ['add', 'plus'], 'before');
say({}, [
  'and',
  'amount',
  'balance',
  'unaudited',
  'audited',
  'estimated',
  'actual',
  'reported',
  'stated',
  'basis',
  'net of fees',
  'net of withholding tax',
  'net of withholding',
  'net of tax',
  'to',
  'from',
  'through',
  'from to',
  'between',
  'ended',
  'cash and non-cash',
  'semi-annual',
  'half-yearly',
  'input positive values',
  'input negative values',
]);
say(
  { call: 'this' },
  [
    'this call',
    'this capital call',
    'this notice',
    'this distribution',
    'this drawdown',
    'this contribution',
    'current notice',
    'current call',
    'current capital call',
    'current distribution',
    'current drawdown',
    ...['with', 'by', 'under', 'in'].flatMap((word) =>
      ['this call', 'this capital call', 'this notice', 'this distribution'].map(
        (event) => `${word} ${event}`,
      ),
    ),
    'hereby',
  ],
  'after',
);
say({ call: 'this' }, ['now']);
say({ call: 'before' }, ['already'], 'before');
say({ percent: true }, ['%', 'percent', 'in %'], 'after');
say(
  { carry: 'net' },
  [
    'net of carried interest',
    'net of accrued carried interest',
    'net of incentive allocation',
    'net of accrued incentive allocation',
    'net of carry',
    'net of accrued / earned / paid carried interest',
    'after potential incentive allocation',
    'after potential carried interest',
    'including cumulative carried interest allocation',
    'net of fees and carried interest',
    'after carried interest',
    'after accrued carried interest',
  ],
  'after',
);
say(
  { carry: 'gross' },
  [
    'gross of carried interest',
    'gross of accrued carried interest',
    'gross of incentive allocation',
    'gross of accrued incentive allocation',
    'gross of carry',
    'gross of accrued / earned / paid carried interest',
    'before potential incentive allocation',
    'before carried interest',
    'before accrued carried interest',
    'excluding accrued carried interest',
  ],
  'after',
);
say(
  { recall: 'with' },
  [
    'including recallable',
    'including recallable distributions',
    'including recallable capital',
    'including recallable amounts',
    'plus recallable distributions',
  ],
  'after',
);
say(
  { recall: 'without' },
  [
    'excluding recallable',
    'excluding recallable distributions',
    'excluding recallable capital',
    'excluding recallable amounts',
    'before recallable distributions',
  ],
  'after',
);
const EVENTS = [
  'call',
  'capital call',
  'notice',
  'drawdown',
  'distribution',
  'transaction',
  'contribution',
  'capital contribution',
];
for (const the of ['this', 'current', 'the current', 'present'])
  for (const event of EVENTS) {
    const after = [
      'after',
      'including',
      'inclusive of',
      'following',
      'reflecting',
      'net of',
      'post',
      'after giving effect to',
    ];
    const before = [
      'before',
      'prior to',
      'excluding',
      'exclusive of',
      'not including',
      'pre',
      'before giving effect to',
    ];
    say(
      { call: 'after' },
      after.map((word) => `${word} ${the} ${event}`),
    );
    say(
      { call: 'before' },
      before.map((word) => `${word} ${the} ${event}`),
    );
  }
say({ call: 'after' }, [
  'after call',
  'post call',
  'after capital call',
  'post drawdown',
  'after drawdown',
  'after distribution',
  'post distribution',
  'post capital call',
  'following call',
  'following capital call',
  'following distribution',
]);
// "Unfunded before | Unfunded after" over the columns of a notice.
say({ call: 'after' }, ['after'], 'after');
say({ call: 'before' }, ['before'], 'after');
say({ call: 'before' }, [
  'before call',
  'pre call',
  'before capital call',
  'pre drawdown',
  'before drawdown',
  'before distribution',
  'prior to distribution',
  'pre capital call',
  'pre distribution',
  'prior to call',
  'prior to capital call',
]);

/** Longer labels than this are sentences, and a sentence is not looked up as a name. */
const MAX_WORDS = 24;
const LONGEST = Math.max(...[...front.keys(), ...back.keys()].map((key) => key.split(' ').length));

interface Reach {
  /** How many separate things were said on the way here: fewer is a plainer reading. */
  steps: number;
  effect: Partial<Said>;
}

interface Named {
  name: Name;
  effect: Partial<Said>;
}

/**
 * The name inside the words and what the words around it say. Every word has to be accounted for.
 * The longest name wins, so "unfunded commitment" is never "commitment" with a stray word before it.
 */
function nameIn(words: readonly string[], vocabulary: Vocabulary): Named | null {
  const count = words.length;
  if (count === 0 || count > MAX_WORDS) return null;
  const reach = new Map<number, Reach>([[count, { steps: 0, effect: {} }]]);
  const key = (from: number, to: number): number => from * 64 + to;
  for (let size = count; size > 0; size -= 1) {
    for (let from = 0; from + size <= count; from += 1) {
      const to = from + size;
      const here = reach.get(key(from, to));
      if (here === undefined) continue;
      const name =
        vocabulary.get(words.slice(from, to).join(' ')) ?? twice(words, from, to, vocabulary);
      if (name !== null) return { name, effect: here.effect };
      const pass = (nextFrom: number, nextTo: number, effect: Partial<Said>): void => {
        const at = key(nextFrom, nextTo);
        const known = reach.get(at);
        if (known === undefined || known.steps > here.steps + 1)
          reach.set(at, { steps: here.steps + 1, effect: { ...effect, ...here.effect } });
      };
      for (let taken = 1; taken < size && taken <= LONGEST; taken += 1) {
        const before = front.get(words.slice(from, from + taken).join(' '));
        if (before !== undefined) pass(from + taken, to, before);
        const behind = back.get(words.slice(to - taken, to).join(' '));
        if (behind !== undefined) pass(from, to - taken, behind);
      }
    }
  }
  return null;
}

/** "Net asset value (NAV)" and "Contributions / capital calls": one name said twice over. */
function twice(
  words: readonly string[],
  from: number,
  to: number,
  vocabulary: Vocabulary,
): Name | null {
  for (let at = from + 1; at < to; at += 1) {
    const first = vocabulary.get(words.slice(from, at).join(' '));
    if (first === undefined || first.bare) continue;
    const second = vocabulary.get(words.slice(at, to).join(' '));
    if (second?.concept === first.concept) return first;
  }
  return null;
}

/** What the words of a phrase say when it names nothing: "Year to date", "Your share". */
function saidOnly(words: readonly string[]): Partial<Said> | null {
  if (words.length === 0) return {};
  if (words.length > MAX_WORDS) return null;
  for (let taken = Math.min(words.length, LONGEST); taken > 0; taken -= 1) {
    const phrase = words.slice(0, taken).join(' ');
    const effect = back.get(phrase) ?? front.get(phrase);
    if (effect === undefined) continue;
    const rest = saidOnly(words.slice(taken));
    if (rest !== null) return { ...rest, ...effect };
  }
  return null;
}

/** A year with no day, month or decimal beside it. */
export const YEAR_IN = /(?<![\d.,/-])(?:19|20)\d{2}(?![\d.,/-])/;

/** What is said beside a year, when nothing is that names a figure: "YTD 2026", "2026". */
function saidInYear(text: string): { year: number; effect: Partial<Said> } | null {
  const year = YEAR_IN.exec(text)?.[0];
  const effect = year === undefined ? null : saidOnly(plainWords(text.replace(YEAR_IN, ' ')));
  return effect === null ? null : { year: Number(year), effect };
}

/**
 * Lines named with a company of their own: "Investment in Trial Cedar Holdings" on a call, and
 * "Distribution of proceeds from Trial Cedar Holdings" set off against one. The list of a paper
 * has a name for such a line only where the paper has such lines.
 */
const WITH_A_COMPANY: readonly (readonly [RegExp, string])[] = [
  [
    /^(?:(?:new |follow[- ]on |add[- ]on |bridge )?investments? in(?:to)?|(?:purchase|acquisition) of) \S/i,
    'investment into company',
  ],
  [
    /^(?:less:? )?(?:cash |capital )?distributions? (?:of (?:sale |exit )?proceeds(?: from)?|from|related to|relating to|in respect of) \S/i,
    'distribution from company',
  ],
];
const namedWithACompany = (text: string, vocabulary: Vocabulary): Name | null => {
  const found = WITH_A_COMPANY.find(([words]) => words.test(text.trim()));
  return found === undefined ? null : (vocabulary.get(found[1]) ?? null);
};

/** Whether the names are those of a notice. */
const isOfNotice = (vocabulary: Vocabulary): boolean => vocabulary.has('distribution from company');

/** "Less: distribution of proceeds from Trial Cedar Holdings": the word holds before a name the list has not. */
const LESS: Partial<Said> = { sign: '-' };

/** What the amount of a notice is made of. */
const PARTS: ReadonlySet<Concept> = new Set<Concept>([
  'investments',
  'management_fees',
  'partnership_expenses',
  'fees_and_expenses',
  'return_of_capital',
  'realized_gain',
  'income',
  'withheld',
  'carried_interest',
  'other',
]);
/** What such a part may be said to be beside its name: "Management fees (outside commitment)". */
const QUALIFIES: ReadonlySet<Concept> = new Set<Concept>([
  'recallable',
  'inside_commitment',
  'outside_commitment',
]);
const BREAKS =
  / ?: | [-\u2013\u2014] ?| ?\(|, | (?:from|for|related to|relating to|in respect of|on (?:the )?(?:partial |full )?(?:sale|exit|realization|disposal|disposition|redemption|recapitalization) of) /gi;
const RECALLABLE = /\b(non[- ]?)?recallable\b/i;

/**
 * A line of a notice often says beside its name what it is about: "Return of capital: sale of
 * Sample Tide Energy", "Dividend from Trial Cedar Holdings", "Sample Tide Energy - realized gain".
 * The name holds when the other words name nothing else.
 */
function partIn(text: string, vocabulary: Vocabulary): (Named & { about: string }) | null {
  if (!isOfNotice(vocabulary)) return null;
  for (const { 0: mark, index } of text.matchAll(BREAKS)) {
    const sides = [text.slice(0, index), text.slice(index + mark.length)];
    const [first, second] = sides.map((side) => nameIn(plainWords(side), vocabulary));
    // Behind a sign the name may stand second; "Remaining commitment for investments" names no part.
    const part = first ?? (/^ ?[^ a-z]/i.test(mark) ? second : null);
    const other = part === first ? second : first;
    if (!part || !PARTS.has(part.name.concept)) continue;
    if (other && !QUALIFIES.has(other.name.concept)) continue;
    // "Dividend from the sale of Sample Tide Energy": the mark itself says that something was sold.
    const sold = mark.endsWith(' of ') ? 'sale of ' : '';
    const about = part === first ? `${sold}${sides[1] ?? ''}` : (sides[0] ?? '');
    const recall = RECALLABLE.exec(text);
    const effect: Partial<Said> =
      recall === null ? part.effect : { ...part.effect, recall: recall[1] ? 'without' : 'with' };
    return { ...part, effect, about: about.replace(/\)$/, '').trim() };
  }
  return null;
}

/**
 * "EBITDA (pre-IFRS 16)": a known name with something in brackets behind it that the list does not
 * know. The name holds, and what the brackets say of it is for a person to weigh. Where they name
 * another figure, or a rate, the whole is something else: "Contributions (management fees)".
 */
function asideIn(text: string, vocabulary: Vocabulary): (Named & { aside: string }) | null {
  const at = text.indexOf('(');
  const [before, inside] = [text.slice(0, at), text.slice(at + 1).replace(/\)\s*$/, '')];
  if (at < 1 || /[()%]|\bper\b/i.test(inside)) return null;
  const words = plainWords(inside);
  const others = words.some((_word, from) =>
    words
      .slice(from)
      .some((_next, more) => vocabulary.has(words.slice(from, from + more + 1).join(' '))),
  );
  const found = nameIn(plainWords(before), vocabulary);
  if (words.length === 0 || others || found === null || found.name.bare) return null;
  return { ...found, aside: inside.trim() };
}

/** "(including recallable distributions of $0)": an amount in a label is no word of its name. */
const withoutAmounts = (text: string): string =>
  text.replace(/(\b[A-Z]{3}|[$\u20ac\u00a3]) ?\d[\d.,]*/g, (amount, sign: string) =>
    sign.length === 1 || CURRENCY_CODES.has(sign) ? ' ' : amount,
  );

/** What leads from a name to its day: "Amount due by July 15, 2026", "payable on or before 15 July 2026". */
const TO_A_DAY = /\b(?:by|on or (?:before|about|around)|(?:no|not) later than)[ :]*$/i;

/**
 * What one manager calls the lines a paper is read for (decision 0041, D41): the plain words of a
 * label as that manager prints it, and the words the lists here have for the same line.
 */
export type Called = ReadonlyMap<string, string>;
export const NOTHING_CALLED: Called = new Map();

/** The words of a label on their own: without its unit, its days and the amounts set into it. */
function bareWords(text: string, order: DayOrder | null) {
  const { rest: plain, note } = withoutNote(text);
  const dates = datesIn(plain, order);
  const period = dates.length === 0 ? null : periodIn(plain, order);
  const places = placesOf(dates, period).map(({ from, end }) => {
    const lead = TO_A_DAY.exec(plain.slice(0, from))?.[0].length ?? 0;
    return { from: from - lead, end };
  });
  return { note, dates, period, undated: withoutAmounts(withoutDates(plain, places)) };
}

/**
 * What a label is remembered by: its plain words without what is another on the next paper, which
 * is its days, its years, its numbers and its unit.
 */
export const labelKey = (text: string, order: DayOrder | null): string =>
  keyOf(bareWords(text, order).undated);
const keyOf = (undated: string): string =>
  plainWords(undated.replace(YEARS, ' '))
    .filter((word) => /\p{L}/u.test(word))
    .join(' ');
const YEARS = new RegExp(YEAR_IN, 'g');

/** A label taken apart: its name, and what its other words say about it. */
export function readLabel(
  text: string,
  vocabulary: Vocabulary,
  order: DayOrder | null,
  called: Called = NOTHING_CALLED,
): Label {
  const { note, dates, period, undated } = bareWords(text, order);
  const own = called.size === 0 ? undefined : called.get(keyOf(undated));
  const meant = own === undefined ? null : nameIn(plainWords(own), vocabulary);
  if (meant !== null)
    return {
      ...SILENT,
      ...meant.effect,
      ...{ text, name: meant.name, note, about: null, aside: null, year: null },
      ...{ asOf: period?.end ?? null, start: period?.start ?? null },
    };
  const either = isOfNotice(vocabulary) ? eitherWay(undated) : null;
  const words = plainWords(either?.rest ?? undated);
  const known = (either && nameIn(words, EITHER_WAY)) ?? nameIn(words, vocabulary);
  const part = known === null ? partIn(undated, vocabulary) : null;
  const aside = known === null && part === null ? asideIn(undated, vocabulary) : null;
  const found = known ?? part ?? aside;
  const said = found?.effect ?? saidOnly(words);
  const inYear = said === null && dates.length === 0 ? saidInYear(undated) : null;
  const effect = said ?? inYear?.effect ?? (/^\s*less\b/i.test(undated) ? LESS : {});
  return {
    ...SILENT,
    ...effect,
    text,
    name: found?.name ?? namedWithACompany(text, vocabulary),
    asOf: period?.end ?? null,
    start: period?.start ?? null,
    year: inYear?.year ?? null,
    note,
    about: part?.about ?? null,
    aside: aside?.aside ?? null,
  };
}

/** What a phrase says when every word of it is known and none of them is a name, or null. */
export function readPhrase(text: string): Said | null {
  const effect = saidOnly(plainWords(text)) ?? saidInYear(text)?.effect ?? null;
  return effect === null ? null : { ...SILENT, ...effect };
}
