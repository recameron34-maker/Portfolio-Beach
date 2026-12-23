import { D } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { saysWhere } from './bank.js';
import { isEnd, wholeUnits } from './facts.js';
import type { Fact } from './facts.js';
import { groupedBy } from './groups.js';
import { NOTHING_CALLED } from './labels.js';
import type { Called } from './labels.js';
import type { LabelReader } from './lines.js';
import { FORMS, endsName, wordsOf } from './names.js';
import type { Paper } from './paper.js';
import { foundAt } from './reading.js';
import type { Found } from './reading.js';
import { rollOf } from './roll.js';
import { sheetOf } from './sheet.js';
import type { Sheet } from './sheet.js';
import { nameOver } from './strips.js';
import type { Strip } from './strips.js';
import { ACCOUNT_WORDS } from './vocabulary.js';
import type { Concept, Name } from './vocabulary.js';

/*
 * Whose an amount is where one column holds the whole fund's and our part of it. "Your share" in
 * money is a share of the line above it, a line may be in our own name, and two amounts in the
 * proportion of our percentage, or of our commitment to all commitments, are the whole and the
 * part. What nothing tells apart stays as it was, and two amounts that differ are both said.
 */

/** A figure without its sign, in whole units. */
export const sizeOf = (fact: Fact | null | undefined): DecimalValue | null =>
  fact ? (wholeUnits(fact)?.abs() ?? null) : null;

export const shareColumn = (a: Fact, b: Fact): boolean =>
  a.table === b.table && a.column === b.column;

// What shows that one amount is our part of another.

export type Proof = (part: DecimalValue, whole: DecimalValue) => boolean;

/** The one is this share of the other, as closely as the share is printed. */
const isShare =
  (share: DecimalValue, room: DecimalValue): Proof =>
  (part, whole) =>
    part.div(whole).minus(share).abs().lte(room);

/** "Ownership percentage 4.00%": our part of the fund. */
export const isOurShare = ({ name, kind, value }: Fact): boolean =>
  name.concept === 'share' && kind === 'percent' && value !== null;

/** Printed so finely that a line it fits is our part, whatever that line is called: 4.00%, and not 4%. */
export const isFine = ({ value, places }: Fact): boolean =>
  value !== null && percentRoom(places).lte(D(value).abs().times('0.005'));

/** Half of the last printed place: "2.5%" is anything from 2.45% to 2.55%. */
const percentRoom = (places: number): DecimalValue => D('0.005').div(D('10').pow(places));
const percentOf = (share: DecimalValue, places: number): Proof[] =>
  share.isZero() || share.gte('1') ? [] : [isShare(share, percentRoom(places))];

/** "Your share (2.5%)". */
export const percentsIn = (text: string): Proof[] =>
  [...text.matchAll(/(\d{1,2}(?:\.(\d{1,8}))?) ?%/g)].flatMap(([, digits = '0', decimals = '']) =>
    percentOf(D(digits).div('100'), decimals.length),
  );

/** Our percentage, on a line of its own. */
export const percentProofs = (
  facts: readonly Fact[],
  names: readonly Concept[] = ['share'],
): Proof[] =>
  facts.flatMap(({ name, kind, value, scope, places }): Proof[] => {
    if (kind !== 'percent' || value === null || scope === 'fund') return [];
    if (scope !== 'ours' && !names.includes(name.concept)) return [];
    return percentOf(D(value).abs(), places);
  });

/** What we committed beside what all investors did. */
export const commitmentProofs = (
  ours: readonly DecimalValue[],
  all: readonly DecimalValue[],
): Proof[] =>
  ours.flatMap((part) =>
    all.flatMap((whole) => {
      const share = part.div(whole);
      return share.gte('1') ? [] : [isShare(share, share.times('0.005'))];
    }),
  );

/** The larger amount is the whole and the smaller our part: by a proof, or by the word of a line that says it is ours. */
export function isWhole(
  large: Fact,
  small: Fact,
  proofs: readonly Proof[],
  says: (whole: DecimalValue, part: DecimalValue) => boolean,
): boolean {
  // Asked first, because it costs nothing: a long paper has millions of pairs in different columns.
  if (!shareColumn(large, small)) return false;
  const [whole, part] = [sizeOf(large), sizeOf(small)];
  if (whole === null || part === null || part.isZero() || whole.lte(part)) return false;
  // One investor's account is no part of another's, whatever their proportion.
  if (large.account !== null && small.account !== null && large.account !== small.account)
    return false;
  if (large.scope !== null && large.scope !== 'fund') return false;
  if ([...proofs, ...percentsIn(small.label.text)].some((proves) => proves(part, whole)))
    return true;
  const isOurs = small.scope === 'ours' || (isInvestors(small) && !isInvestors(large));
  return isOurs && whole.gte(part.times('2')) && says(whole, part);
}

/**
 * "Investor balance" and "LP commitment": the investor's, where a line beside it is not. "Client
 * Gamma Separate Account" in a list of accounts is a name.
 */
const isInvestors = ({ label, across, account }: Fact): boolean =>
  !(across && account !== null) &&
  /^(?:investor|limited partner|lp|partner|member|shareholder|client)(?:['\u2019]s)? /i.test(
    label.text,
  );

export const MAY_BE_ALL = 'it may be the amount of all investors';
export const totalBeside = (share: Fact): string =>
  `It is a total, and the paper gives our share, "${share.found.quote}": ${MAY_BE_ALL}.`;

/** The amounts in the column of a figure on rows whose names are not known, as they are printed. */
export function strangersBeside(
  { table, column }: Fact,
  { paper, tables }: Sheet,
): { value: DecimalValue; found: Found }[] {
  return (tables[table]?.rows ?? []).flatMap((row) =>
    row.label.name !== null || isEnd(row.label.text)
      ? []
      : row.figures.flatMap((figure) => {
          const { value, kind } = figure.amount;
          if (figure.column !== column || kind !== 'plain' || value === null) return [];
          const found = foundAt(paper.lines, row.parts, row.at, figure);
          return saysWhere(found.quote) ? [] : [{ value: D(value).abs(), found }];
        }),
  );
}

// Lines that are ours by what they are called.

const isMoney = (fact: Fact): boolean => sizeOf(fact)?.gt('100') === true;

/** "Your share | $250,000": a share in money is a part of an amount, and "Share | 2.5" a percentage. */
export const isShareInMoney = (fact: Fact): boolean =>
  fact.name.concept === 'share' && fact.kind === 'plain' && isMoney(fact);

const withoutForm = (words: readonly string[]): string[] =>
  words.slice(0, words.findLastIndex((word) => !FORMS.has(word)) + 1);

/**
 * The strips of a paper that lists the accounts of several investors, once our name is known: the
 * account with our name is ours, no other is, and their total is of all of them.
 */
export function withOurAccount(strips: readonly Strip[], investor: string | null): Strip[] {
  const nameOf = (text: string): string => withoutForm(wordsOf(text)).join(' ');
  const own = nameOf(investor ?? '');
  if (own === '') return [...strips];
  // "Investor: X" over a table gives its name to every row that has none of its own.
  const isListed = ({ account, total, facts: [fact] }: Strip): boolean => {
    if (account === null || total || fact === undefined) return false;
    if (nameOver(fact) !== null) return true;
    const [name, words] = [nameOf(account), nameOf(fact.label.text)];
    // A name over two lines has one half of it on the line of the figures, or none.
    if (words === '') return account !== fact.section.account;
    return words.includes(name) || name.includes(words);
  };
  const lists = new Set(strips.filter(isListed).map(({ table }) => table));
  const isOfAll = ({ total, table }: Strip): boolean => total && lists.has(table);
  const isOwn = (strip: Strip): boolean =>
    !isOfAll(strip) && strip.account !== null && nameOf(strip.account) === own;
  const isFound = strips.some(isOwn);
  return strips.map((strip): Strip => {
    if (lists.size === 0 || strip.owner === 'whole') return strip;
    if (isOfAll(strip)) return { ...strip, account: null, owner: isFound ? 'whole' : strip.owner };
    if (!isFound || strip.account === null) return strip;
    return { ...strip, owner: isOwn(strip) ? 'ours' : 'other' };
  });
}

/**
 * What a line says beside our own name: nothing for "Sample Beach Co-Invest I, L.P.", and "amount
 * due from" where that stands before it. Null when our name is not on the line.
 */
function besideOurName(fact: Fact, own: readonly string[]): string | null {
  if (own.length < 2 || fact.across || fact.label.name !== null || fact.kind !== 'plain')
    return null;
  const words = wordsOf(fact.label.text);
  const from = words.findIndex((_word, index) =>
    own.every((word, at) => words[index + at] === word),
  );
  if (from === -1) return null;
  const behind = words.slice(from + own.length).filter((word) => !FORMS.has(word));
  return [...words.slice(0, from), ...behind].filter((word) => /[a-z]/.test(word)).join(' ');
}

/** The figures with those lines read. What a line is that says no more than whose it is, `plain` tells. */
export function ownLines(
  { facts, label }: { facts: readonly Fact[]; label: LabelReader },
  investor: string | null,
  plain: (fact: Fact, index: number) => Pick<Fact, 'name' | 'moment' | 'span'> | null,
): Fact[] {
  const own = investor === null ? [] : withoutForm(wordsOf(investor));
  return facts.map((fact, index) => {
    const rest = isShareInMoney(fact) ? '' : besideOurName(fact, own);
    if (rest === null) return fact;
    if (rest === '') {
      const read = plain(fact, index);
      return read === null ? fact : { ...fact, ...read, scope: 'ours' };
    }
    const read = label(rest);
    // A name with a time of its own ("Contributions to date") is left to the words it has.
    if (read.name === null || read.when !== null) return fact;
    return {
      ...fact,
      name: read.name,
      label: { ...read, text: fact.label.text },
      scope: 'ours',
    };
  });
}

// A statement, or a fund's report.

/** A line named like an investor or a fund, that says nothing else. It counts when it is our own name. */
const NAMED: Name = { concept: 'unclear', loss: false, bare: true };
export function accountSheet(paper: Paper, called: Called = NOTHING_CALLED): Sheet {
  const sheet = sheetOf(paper, ACCOUNT_WORDS, {
    called,
    unnamed: ({ text }) => (endsName(wordsOf(text).at(-1) ?? '') ? NAMED : null),
  });
  return { ...sheet, facts: withEstimates(sheet.facts).map(inYear) };
}

/**
 * "June 30, 2026 (estimated)" over the only column of an account is no plan: it is what the
 * statement says, and is looked at. Beside a column of what was it stays one.
 */
function withEstimates(facts: readonly Fact[]): Fact[] {
  const told = new Set(
    facts.filter(({ basis, prior }) => basis === null && prior === null).map(({ table }) => table),
  );
  return facts.map((fact) => {
    const { basis, table, heading, section } = fact;
    const over = [heading.text, ...section.texts].find((text) => ESTIMATE.test(text));
    return basis !== 'plan' || told.has(table) || over === undefined
      ? fact
      : { ...fact, basis: null, aside: over };
  });
}
const ESTIMATE = /\best(?:imate[ds]?)?\b/i;

/** "Twelve months ended December 31, 2025" is the year to date, where only movements are asked for. */
const inYear = (fact: Fact): Fact => {
  const starts = [fact.label, fact.heading, fact.section].map(({ start }) => start);
  const first = starts.find((start) => start !== null);
  return fact.span === 'ltm' && first?.endsWith('-01-01') === true
    ? { ...fact, span: 'year' }
    : fact;
};

/** The sheet with every figure told that one column holds of the whole fund and of us. */
export function withOwners(sheet: Sheet, investor: string | null = null): Sheet {
  const read = ownLines(sheet, investor, (fact, index) => {
    const above = sheet.facts
      .slice(0, index)
      .findLast((one) => one.kind === 'plain' && one.name !== NAMED && shareColumn(one, fact));
    // A share is no more than what it is a share of.
    return above !== undefined && above.scope !== 'ours' && sizeOf(above)?.gt(sizeOf(fact) ?? '0')
      ? { name: above.name, moment: above.moment, span: above.span }
      : null;
  });
  const facts = read.filter(({ name }) => name !== NAMED);
  const { wholes, own } = toldApart(facts);
  const marked = facts.map((fact): Fact => {
    if (wholes.has(fact)) return { ...fact, scope: 'fund' };
    return own.has(fact) ? { ...fact, scope: 'ours' } : fact;
  });
  return { ...sheet, facts: goneOn(marked) };
}

const isAble = ({ across, single, prior, basis, kind, name, moment }: Fact): boolean =>
  !across &&
  !single &&
  prior === null &&
  basis === null &&
  kind === 'plain' &&
  !(name.concept === 'balance' && name.bare && moment === null);

/** One thing at one time: "Net asset value" beside "Ending balance" is the same as well. */
const thingOf = (fact: Fact): string => {
  const { concept } = fact.name;
  const moment = concept === 'balance' ? (fact.moment ?? 'closing') : '';
  return [columnOf(fact), concept, moment, fact.span ?? ''].join('|');
};
/** One column of a table, or its part under the name of one account. */
const columnOf = ({ table, column, account }: Fact): string =>
  [String(table), String(column), account ?? ''].join('|');

function toldApart(facts: readonly Fact[]): { wholes: Set<Fact>; own: Set<Fact> } {
  const [wholes, own] = [new Set<Fact>(), new Set<Fact>()];
  const able = facts.filter(isAble);
  const tell = (some: readonly Fact[], proofs: readonly Proof[]): void => {
    for (const like of groupedBy(some, thingOf).values()) {
      const ours = like.filter(({ scope }) => scope === 'ours');
      // "Total commitment" under two of our own that make it is ours.
      const isSum = (whole: DecimalValue): boolean =>
        ours.length > 1 &&
        ours.reduce((sum, fact) => sum.plus(sizeOf(fact) ?? '0'), D('0')).eq(whole);
      for (const large of like)
        for (const small of like)
          if (
            (small.scope === null || small.scope === 'ours') &&
            isWhole(large, small, proofs, (whole) => !isSum(whole))
          ) {
            wholes.add(large);
            own.add(small);
          }
    }
  };
  // The commitments first: their proportion tells the other lines apart.
  const isCommitment = ({ name }: Fact): boolean => name.concept === 'commitment';
  const percents = percentProofs(facts);
  tell(able.filter(isCommitment), percents);
  const sizes = (test: (fact: Fact) => boolean): DecimalValue[] =>
    able.filter(isCommitment).flatMap((fact) => {
      const size = test(fact) ? sizeOf(fact) : null;
      return size === null || size.isZero() ? [] : [size];
    });
  const isFunds = (fact: Fact): boolean => fact.scope === 'fund' || wholes.has(fact);
  const commitments = commitmentProofs(
    sizes((fact) => !isFunds(fact) && (fact.scope === null || fact.scope === 'ours')),
    sizes(isFunds),
  );
  tell(
    able.filter((fact) => !isCommitment(fact)),
    [...percents, ...commitments],
  );
  for (const closing of able.filter(({ name }) => name.concept === 'balance').filter(isFunds))
    for (const fact of accountTo(closing, able)) wholes.add(fact);
  return { wholes, own };
}

/** The lines of the account that closes on a balance of the fund's, when they add up to it. */
function accountTo(closing: Fact, facts: readonly Fact[]): Fact[] {
  const column = facts.filter(
    (fact) => columnOf(fact) === columnOf(closing) && fact.scope !== 'ours',
  );
  const upTo = column.slice(0, column.indexOf(closing) + 1);
  const { opening, check } = rollOf(upTo);
  return opening !== null && check?.agrees === true ? upTo.slice(upTo.indexOf(opening)) : [];
}

/** "Your commitment", and under it "Contributions to date": the words of a line hold until another says whose it is. */
function goneOn(facts: readonly Fact[]): Fact[] {
  const ours = new Set<Fact>();
  for (const column of groupedBy(facts, columnOf).values()) {
    const has = (scope: Fact['scope']): boolean =>
      column.some((fact) => fact.scope === scope && !fact.across);
    if (!has('ours') || !has('fund')) continue;
    let last: Fact['scope'] = null;
    for (const fact of column) {
      if (fact.scope === null && last === 'ours') ours.add(fact);
      last = fact.scope ?? last;
    }
  }
  return facts.map((fact) => (ours.has(fact) ? { ...fact, scope: 'ours' } : fact));
}
