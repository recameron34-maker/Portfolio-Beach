import { D } from '@pb/calc';
import { currencyNamed } from './currencies.js';
import { datesAmong, piecesOf } from './headings.js';
import type { Heading } from './headings.js';
import { termKey } from './terms.js';
import type { TermWords } from './terms.js';
import { unitNamed } from './values.js';

/*
 * What stands in a ledger and is no flow of its own (decision 0041, D7): what was called and what
 * was distributed in all, the net of the two, what is still held, a commitment. Such a line is
 * told by its words, and every word of it must be one that such lines have, so that a company
 * called "Net Capital Group" stays a company. What a total names is then added up from the flows
 * of those types, because one column holds the money of every type.
 */

export type LedgerLine =
  /** Adds up flows: of these types when it names any, and of what the words left over name. */
  | { is: 'total'; types: ReadonlySet<string>; rest: string }
  | { is: 'net' | 'value' | 'commitment' };

const listOf = (words: string): ReadonlySet<string> => new Set(words.split(' '));

/** Words of such a line that say nothing of which flows it is about. */
const FILL = listOf(
  'the of and to for in on at as by all since from date itd inception so far total totals sub ' +
    'subtotal subtotals grand overall sum cumulative aggregate combined amount amounts cash flow ' +
    'flows cashflow cashflows capital fund funds investment investments deal deals portfolio',
);
const VALUE = listOf('nav fmv value values valuation balance balances');
const VALUE_TOO = listOf(
  'net asset assets fair market carrying book ending closing residual terminal current final ' +
    'remaining unrealized unrealised opening beginning starting reported estimated latest brought ' +
    'carried forward b c f',
);
/**
 * What the last line of an IRR's working is called: the value of today, or what it would be sold
 * for. A company can be called "Mark Capital", so these are for a type and a remark alone.
 */
const VALUE_NOW = listOf([...VALUE, 'fv rv tv mtm mark marks unrealized unrealised'].join(' '));
const AS_IF_SOLD = listOf('hypothetical assumed notional deemed theoretical implied if');
const VALUE_NOW_TOO = listOf(
  [...VALUE_TOO, 'est today now year end quarter month equity'].join(' '),
);
const SOLD = listOf('exit sale sold liquidation realization realisation proceeds');
/** "30 Sep", without the year that would make it a day by itself. */
const IN_A_DAY =
  /^(?:\d{1,4}|q[1-4]|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/;
const COMMITMENT = listOf('commitment commitments unfunded uncalled undrawn');
const COMMITMENT_TOO = listOf(
  'original initial new additional revised increase increased remaining available open outstanding',
);
const NET = listOf('net gain gains loss losses profit profits');
const NET_TOO = listOf(
  'called call calls contributed contribution contributions distributed distribution distributions ' +
    'invested paid position activity movement change realized realised unrealized unrealised result ' +
    'return returned funding inflow inflows outflow outflows proceeds cost exposure outstanding',
);
/** What the list of types does not have for them, under a word it does. */
const ALSO: ReadonlyMap<string, string> = new Map([
  ['cost', 'contribution'],
  ['returned', 'distribution'],
  ['received', 'distribution'],
  ['realized', 'distribution'],
  ['realised', 'distribution'],
  ['paid out', 'distribution'],
]);
/** A type by itself, and in "all investments" only what the flows are of. */
const NO_TYPE = listOf('investment investments');
const LONGEST_NAME = 4;

/** The words of a line, without its dates, its currency, its unit and the mark of a footnote. */
function wordsOf(text: string): string[] {
  const words = piecesOf(text).flatMap(({ word, inside }) =>
    inside && word.length <= 2 ? [] : [word],
  );
  for (const { at, length } of datesAmong(words).reverse()) words.splice(at, length);
  return words
    .filter((word) => currencyNamed(word) === null && unitNamed(word) === null)
    .flatMap((word) => termKey(word).split(' '))
    .filter((word) => word !== '');
}

/** The type some words name, as a value of the list. */
function typeNamed(words: readonly string[], types: TermWords): string | null {
  const name = words.join(' ');
  if (NO_TYPE.has(name)) return null;
  const also = ALSO.get(name);
  const term =
    types.get(name) ??
    (name.endsWith('s') ? types.get(name.slice(0, -1)) : undefined) ??
    (also === undefined ? undefined : types.get(also));
  return term?.code ?? null;
}

/** The types a line names, and its words that name none and say something else. */
function typesIn(words: readonly string[], types: TermWords): { types: Set<string>; rest: string } {
  const named = new Set<string>();
  const rest: string[] = [];
  for (let at = 0; at < words.length; at += 1) {
    // The longest name first: "return of capital" is one.
    for (let end = Math.min(words.length, at + LONGEST_NAME); end > at; end -= 1) {
      const code = typeNamed(words.slice(at, end), types);
      if (code !== null) {
        named.add(code);
        at = end - 1;
        break;
      }
      const word = words[at] ?? '';
      if (end === at + 1 && !FILL.has(word)) rest.push(word);
    }
  }
  return { types: named, rest: rest.join(' ') };
}

/** What a line of a ledger is by its words, or null when they could be anything. */
export function ledgerLineOf(text: string, types: TermWords): LedgerLine | null {
  const words = wordsOf(text);
  const isOf = (strong: ReadonlySet<string>, too: ReadonlySet<string>): boolean =>
    words.some((word) => strong.has(word)) &&
    words.every((word) => strong.has(word) || too.has(word) || FILL.has(word));
  if (isOf(VALUE, VALUE_TOO)) return { is: 'value' };
  if (isOf(COMMITMENT, COMMITMENT_TOO)) return { is: 'commitment' };
  if (isOf(NET, NET_TOO)) return { is: 'net' };
  const named = typesIn(words, types);
  return named.types.size === 0 ? null : { is: 'total', ...named };
}

/** How something is shared out or worked out, and no value: a bill split "By NAV", a fee "on NAV". */
const BY_WHAT = /^\W*(?:by|per|on|pro|based|using)\b/i;
/** What a remark on a value adds to be plain: "NAV, not cash", "Q3 mark (no payment)". */
const NOT_PAID =
  /\b(?:not?|non|without)[ -](?:an? |any |yet |actual )?(?:cash|money|payments?|paid|received|realised|realized|sold|flows?)(?: flows?| received| moved| paid)?\b/i;
/** Whose the value is, where that is ourselves: "our NAV", "value of our stake", "our share of NAV". */
const OURS =
  /\b(?:our (?:share|part|stake|interest) (?:of|in)|(?:of )?our(?: (?:share|part|stake|interest|holding|position))?|to us)\b/gi;
/** Whether a type or a remark says that its line is what the investment is worth: "Q3 mark", "NAV (est.)". */
export function isValueNow(text: string): boolean {
  if (BY_WHAT.test(text)) return false;
  const said = text.replace(NOT_PAID, ' ').replace(OURS, ' ');
  const words = wordsOf(said).filter((word) => !IN_A_DAY.test(word));
  const has = (list: ReadonlySet<string>): boolean => words.some((word) => list.has(word));
  const all = [VALUE_NOW, VALUE_NOW_TOO, AS_IF_SOLD, SOLD, FILL];
  if (!words.every((word) => all.some((list) => list.has(word)))) return false;
  // "Sale at NAV" was one, and "Assumed sale at NAV" was none.
  return has(SOLD) ? has(AS_IF_SOLD) : has(VALUE_NOW);
}

/** The same of a heading, whose unit can be written into one word with its currency: "Value (USDm)". */
export const givesValueNow = ({ text, key }: Pick<Heading, 'text' | 'key'>): boolean =>
  isValueNow(text) || (isValueNow(key) && !BY_WHAT.test(text));

/* ---- The flows by type ---- */

type Amount = ReturnType<typeof D>;
const ZERO: Amount = D('0');

/** Money paid in, and money paid back. A total that names one type is often of its whole side. */
export const PAID_IN: readonly string[] = [
  'flow_type.contribution',
  'flow_type.fee',
  'flow_type.expense',
];
const PAID_BACK = [
  'flow_type.distribution',
  'flow_type.recallable',
  'flow_type.interest',
  'flow_type.principal',
];

/** Some flows by their places in the list: from one up to another, or each by itself. */
export type Flows = { from: number; to: number } | readonly number[];

const placesOf = (flows: Flows): readonly number[] =>
  'from' in flows
    ? Array.from({ length: Math.max(0, flows.to - flows.from) }, (_, i) => flows.from + i)
    : flows;

export interface Covered {
  places: number[];
  /** Stated without the minus its flows have, or with one they do not have. */
  turned: boolean;
}

const [PAID = '', BACK = ''] = [PAID_IN[0], PAID_BACK[0]];
/** The same flows where a sheet writes its signs the other way round. */
const otherWay = (types: ReadonlySet<string>): ReadonlySet<string> =>
  new Set([...types].map((type) => (type === PAID ? BACK : type === BACK ? PAID : type)));

/** The flows of a ledger so far, added up by type for the totals under them. */
export class FlowSums {
  private readonly types: string[] = [];
  /** The sum of each type up to each place. */
  private readonly sums = new Map<string, Amount[]>();

  /** Without a column of types the sign tells money paid in from money paid back, and which is which is not known. */
  constructor(private readonly bySign: boolean) {}

  /** Adds the next flow. One whose type is not known counts for no total by type. */
  add(type: string | null, amount: string | null): void {
    const code = type ?? '';
    const place = this.types.length;
    this.types.push(code);
    if (!this.sums.has(code)) this.sums.set(code, Array<Amount>(place + 1).fill(ZERO));
    for (const [each, sums] of this.sums) {
      const before = sums[place] ?? ZERO;
      sums.push(each === code && amount !== null ? before.plus(amount) : before);
    }
  }

  private sumOf(types: readonly string[], flows: Flows): Amount {
    const between = (type: string, from: number, to: number): Amount => {
      const sums = this.sums.get(type);
      return (sums?.[to] ?? ZERO).minus(sums?.[from] ?? ZERO);
    };
    if ('from' in flows)
      return types.reduce((sum, type) => sum.plus(between(type, flows.from, flows.to)), ZERO);
    return flows.reduce((sum, place) => {
      const type = this.types[place] ?? '';
      return types.includes(type) ? sum.plus(between(type, place, place + 1)) : sum;
    }, ZERO);
  }

  /** What some words can stand for: the types they name, then those with others of the same side. */
  private groupsOf(named: ReadonlySet<string>): string[][] {
    const groups: string[][] = named.size === 0 ? [] : [[...named]];
    for (const side of [PAID_IN, PAID_BACK]) {
      const own = named.size === 0 ? side.slice(0, 1) : side.filter((type) => named.has(type));
      if (own.length === 0 || own.length < named.size) continue;
      if (named.size === 0) groups.push(own);
      const others = side.filter((type) => !own.includes(type) && this.sums.has(type));
      for (let mask = 1; mask < 2 ** others.length; mask += 1)
        groups.push([...own, ...others.filter((_, i) => (mask >> i) % 2 === 1)]);
    }
    return groups;
  }

  private covered(types: readonly string[], flows: Flows, stated: string): Covered {
    const sum = this.sumOf(types, flows);
    const places = placesOf(flows).filter((place) => types.includes(this.types[place] ?? ''));
    return { places, turned: !sum.isZero() && sum.isNegative() !== D(stated).isNegative() };
  }

  /** The flows whose sum a total states, among some of them in turn; null when no group of types has it. */
  coverOf(stated: string, named: ReadonlySet<string>, among: readonly Flows[]): Covered | null {
    const amount = D(stated).abs();
    if (named.size === 0 && amount.isZero()) return null;
    const groups = this.readings(named).flatMap((types) => this.groupsOf(types));
    for (const flows of among)
      for (const types of groups)
        if (this.sumOf(types, flows).abs().eq(amount)) return this.covered(types, flows, stated);
    return null;
  }

  /** The flows of the types a total names, whatever they add up to. */
  ofTypes(stated: string, named: ReadonlySet<string>, flows: Flows): Covered {
    const away = (types: ReadonlySet<string>): Amount =>
      this.sumOf([...types], flows)
        .abs()
        .minus(D(stated).abs())
        .abs();
    const [nearest = named] = [...this.readings(named)].sort((a, b) => away(a).cmp(away(b)));
    return this.covered([...nearest], flows, stated);
  }

  private readings(named: ReadonlySet<string>): readonly ReadonlySet<string>[] {
    return this.bySign && named.size > 0 ? [named, otherWay(named)] : [named];
  }

  /** Whether an amount is what was paid in less what came back, where the flows have no signs. */
  isNet(stated: string, among: readonly Flows[]): boolean {
    const amount = D(stated).abs();
    return among.some((flows) => {
      const [paidIn, back] = [this.sumOf(PAID_IN, flows).abs(), this.sumOf(PAID_BACK, flows).abs()];
      return !paidIn.isZero() && !back.isZero() && paidIn.minus(back).abs().eq(amount);
    });
  }
}
