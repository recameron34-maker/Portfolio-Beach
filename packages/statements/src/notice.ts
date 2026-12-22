import { ZERO } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { choose } from './answers.js';
import type { Answer, Candidate } from './answers.js';
import { meets, nameOn, severalAccounts, whole } from './balances.js';
import { holdUnfunded } from './commitment.js';
import { readDays } from './days.js';
import { doubt, draftOf, isUnread, note } from './draft.js';
import type { Draft } from './draft.js';
import { wholeUnits } from './facts.js';
import type { Fact } from './facts.js';
import type { Title } from './kind.js';
import type { Paper } from './paper.js';
import { proseFacts } from './prose.js';
import { gap } from './reading.js';
import type { ReadFigure } from './reading.js';
import { shownFor } from './say.js';
import { sheetOf } from './sheet.js';
import type { Sheet } from './sheet.js';
import { stripsOf } from './strips.js';
import type { Owner } from './strips.js';
import { CALL_WORDS, PAYMENT_WORDS } from './vocabulary.js';
import type { Concept, Name } from './vocabulary.js';

/*
 * A notice: money asked for, or money on its way. It says one amount that is ours, what it is made
 * up of, and where the commitment stands before and after it, in a table, in sentences or in both.
 * The whole fund's amount often stands beside ours, and is never taken for it.
 */

const TOTAL: Name = { concept: 'amount', loss: false, bare: false };
/** A line the list of names does not know: one more purpose, if the sum of the parts says so. */
const UNKNOWN: Name = { concept: 'other', loss: false, bare: true };

export const noticeSheet = (paper: Paper, payment: boolean): Sheet =>
  sheetOf(paper, payment ? PAYMENT_WORDS : CALL_WORDS, {
    timeless: true,
    unnamed: (label) => (label.total ? TOTAL : /[a-z]{3}/i.test(label.text) ? UNKNOWN : null),
  });

/** A figure of a notice, with whose it is and whether this notice is in it. */
interface Stated {
  fact: Fact;
  owner: Owner;
  stage: 'before' | 'after' | null;
  /** It stands in a sentence. */
  written: boolean;
}

export function readNotice(sheet: Sheet, payment: boolean, title: Title | null): Draft {
  const draft = draftOf(payment ? 'distribution' : 'capital_call');
  const stated = statedIn(sheet, payment);
  const amount = readAmount(stated, draft, payment, title);
  readParts(stated, amount, draft, payment);
  readStanding(stated, amount, draft, payment);
  readDays(
    sheet,
    stated.filter(of('amount')).map(({ fact }) => fact),
    draft,
  );
  return draft;
}

function statedIn(sheet: Sheet, payment: boolean): Stated[] {
  const { label } = sheet;
  const tabled = stripsOf(sheet).flatMap(({ owner, facts }) =>
    facts.map((fact): Stated => {
      const stage = fact.label.call ?? label(fact.heading.text).call;
      return { fact, owner, stage, written: false };
    }),
  );
  const written = proseFacts(sheet.lines, sheet.manner, { label, payment }).map((fact): Stated => {
    const owner = fact.scope === 'ours' ? 'ours' : fact.scope === null ? 'unknown' : 'whole';
    return { fact, owner, stage: fact.label.call, written: true };
  });
  return [...tabled, ...written].filter(({ fact }) => fact.kind === 'plain' && !fact.single);
}

const isKnown = ({ fact }: Stated): boolean => fact.label.name !== null || fact.name !== UNKNOWN;
const isToDate = ({ fact }: Stated): boolean => fact.span === 'to_date';
const of = (concept: Concept) => (one: Stated) => one.fact.name.concept === concept && isKnown(one);

/** Ours before one that does not say whose it is, and the whole fund's last. */
function ranked(
  stated: readonly Stated[],
  all: readonly Stated[],
  more: (one: Stated) => number = () => 0,
): Candidate[] {
  const owned = all.some(({ owner }) => owner === 'ours');
  return stated
    .filter(({ owner }) => owner !== 'other')
    .map((one) => ({
      fact: one.fact,
      rank: (one.owner === 'whole' ? WHOLE : one.owner === 'unknown' && owned ? 2 : 0) + more(one),
      order: one.written ? 1 : 0,
      adds: wholeUnits(one.fact)?.abs(),
    }));
}
const WHOLE = 6;

// The amount.

const NET = /\bnet\b/i;
const saysNet = ({ label, heading }: Fact): boolean =>
  NET.test(label.text) || NET.test(heading.text);

function readAmount(
  stated: readonly Stated[],
  draft: Draft,
  payment: boolean,
  title: Title | null,
): Fact | null {
  const able = stated.filter((one) => of('amount')(one) && one.stage === null && !isToDate(one));
  const against = stated.find(
    (one) =>
      of(payment ? 'contributions' : 'distributions')(one) &&
      !isToDate(one) &&
      one.stage === null &&
      one.owner !== 'whole',
  );
  const netted = title?.netted === true || against !== undefined;
  const net = netted ? able.filter(({ fact }) => saysNet(fact)) : [];
  const candidates = ranked(net.length > 0 ? net : able, stated);
  const best = Math.min(...candidates.map(({ rank }) => rank));
  const accounts = new Set(
    candidates.flatMap(({ fact, rank }) =>
      rank === best && !fact.total ? (fact.account ?? []) : [],
    ),
  );
  if (accounts.size > 1) {
    draft.figures.amount = gap(severalAccounts([...accounts]).replace('statement', 'notice'));
    note(draft, draft.figures.amount.why ?? '');
    return null;
  }
  const answer = choose(candidates);
  if (answer === null) return null;
  if (best >= WHOLE) {
    draft.figures.amount = gap(OF_THE_WHOLE, answer.fact.found);
    return null;
  }
  draft.figures.amount = answer.figure;
  if (netted) sayNetted(answer.fact, able, against?.fact ?? null, draft, payment);
  return answer.fact;
}

const OF_THE_WHOLE = 'It is the whole fund\u2019s, and the paper does not give our part of it.';

/** One notice may set a payment to us off against a call: then what moves is the difference. */
function sayNetted(
  net: Fact,
  all: readonly Stated[],
  against: Fact | null,
  draft: Draft,
  payment: boolean,
): void {
  const [called, paid] = payment ? ['paid out', 'called'] : ['called', 'paid out'];
  note(
    draft,
    `This notice sets an amount ${called} off against one ${paid}. The amount here is what is left of the two.`,
  );
  const gross = all.find(({ fact }) => fact !== net && !saysNet(fact) && fact.table === net.table);
  const [first, second, third] = [gross?.fact, against, net].map((fact) =>
    fact ? (wholeUnits(fact)?.abs() ?? null) : null,
  );
  if (!first || !second || !third || !gross || !against) return;
  const facts = [gross.fact, against, net];
  const { show, unit } = shownFor(facts);
  const left = first.minus(second);
  const agrees = meets(left, third, facts);
  draft.checks.push({
    name: 'Call less distribution',
    agrees,
    says: `${show(first)} ${called} - ${show(second)} ${paid} = ${show(left)}, ${agrees ? 'as the net amount says' : `and the net amount says ${show(third)}: ${show(left.minus(third).abs())} apart`}${unit}.`,
  });
  if (!agrees) doubt(draft, ['amount'], 'The two amounts do not make the net amount.');
}

// What it is made up of.

interface Part {
  key: string | null;
  concept: Concept;
  words: string;
  /** It is taken off what is paid. */
  off?: boolean;
}
const CALL_PARTS: readonly Part[] = [
  { key: 'investments', concept: 'investments', words: 'for investments' },
  { key: 'management_fees', concept: 'management_fees', words: 'for management fees' },
  { key: 'partnership_expenses', concept: 'partnership_expenses', words: 'for expenses' },
  { key: null, concept: 'fees_and_expenses', words: 'for fees and expenses' },
  { key: 'other', concept: 'other', words: 'for other purposes' },
];
const PAYMENT_PARTS: readonly Part[] = [
  { key: 'return_of_capital', concept: 'return_of_capital', words: 'of capital returned' },
  { key: 'realized_gain', concept: 'realized_gain', words: 'of gain' },
  { key: 'income', concept: 'income', words: 'of income' },
  { key: 'other', concept: 'other', words: 'of other proceeds' },
  { key: 'withheld', concept: 'withheld', words: 'of tax withheld', off: true },
  { key: 'carried_interest', concept: 'carried_interest', words: 'of carried interest', off: true },
];

function readParts(
  stated: readonly Stated[],
  amount: Fact | null,
  draft: Draft,
  payment: boolean,
): void {
  const parts = payment ? PAYMENT_PARTS : CALL_PARTS;
  const all = stated.filter((one) => one.stage === null && !isToDate(one));
  const found = parts.map((part) => ({ part, facts: linesOf(part, all, amount) }));
  for (const { part, facts } of found) {
    if (part.key === null || facts.length === 0) continue;
    const adds = (fact: Fact): DecimalValue | undefined =>
      part.off === true ? wholeUnits(fact)?.abs() : (wholeUnits(fact) ?? undefined);
    const words = `amount ${part.words}`;
    draft.figures[part.key] = whole(facts, adds, words);
  }
  const together = found.find(({ part, facts }) => part.key === null && facts.length > 0);
  if (together !== undefined)
    for (const key of ['management_fees', 'partnership_expenses'])
      if (isUnread(draft, key))
        draft.figures[key] = gap(
          'The paper gives fees and expenses in one line and not apart.',
          together.facts[0]?.found,
        );
  if (amount !== null) checkParts(amount, found, all, draft, payment);
}

/** The lines of one purpose: those that stand with the amount, or else the best there are. */
function linesOf({ concept }: Part, all: readonly Stated[], amount: Fact | null): Fact[] {
  const named = all.filter(of(concept));
  const tabled = named.filter(({ written }) => !written);
  const some = tabled.length > 0 ? tabled : named;
  const beside = some.filter(({ fact }) => amount !== null && standsWith(fact, amount));
  if (beside.length > 0) return distinct(beside.map(({ fact }) => fact));
  const order = ranked(some, all);
  const best = Math.min(...order.map(({ rank }) => rank));
  if (best >= WHOLE) return [];
  return distinct(order.filter(({ rank }) => rank === best).map(({ fact }) => fact));
}

/** In the same column of the same table, or in the same list of sentences. */
const standsWith = (a: Fact, b: Fact): boolean =>
  a.table === b.table && (a.column === b.column || a.across !== b.across);

/** The same line printed twice, on a summary and on its detail, is one line. */
const distinct = (facts: readonly Fact[]): Fact[] =>
  facts.filter(
    (fact, index) =>
      facts.findIndex(
        (other) =>
          nameOn(other) === nameOn(fact) &&
          other.value === fact.value &&
          other.scale === fact.scale,
      ) === index,
  );

function checkParts(
  amount: Fact,
  found: readonly { part: Part; facts: readonly Fact[] }[],
  all: readonly Stated[],
  draft: Draft,
  payment: boolean,
): void {
  const lines = found.flatMap(({ part, facts }) => facts.map((fact) => ({ part, fact })));
  const total = wholeUnits(amount)?.abs();
  if (lines.length === 0 || total === undefined) return;
  const signed = ({ part, fact }: (typeof lines)[number]): DecimalValue => {
    const value = wholeUnits(fact) ?? ZERO;
    return part.off === true ? value.abs().neg() : value;
  };
  const facts = [amount, ...lines.map(({ fact }) => fact)];
  const sum = lines.reduce((made, line) => made.plus(signed(line)), ZERO);
  const others = all
    .filter((one) => !isKnown(one) && standsWith(one.fact, amount))
    .map(({ fact }) => fact);
  const rest = others.reduce((made, fact) => made.plus(wholeUnits(fact) ?? ZERO), ZERO);
  const meetsAlone = meets(sum.abs(), total, facts);
  const filled =
    !meetsAlone && others.length > 0 && meets(sum.plus(rest).abs(), total, [...facts, ...others]);
  // "Of which $50,000 for expenses" leaves the rest unsaid, and unsaid is no contradiction.
  const main = lines.some(
    ({ part }) => part.concept === (payment ? 'return_of_capital' : 'investments'),
  );
  const listed = lines.some(({ fact }) => fact.table >= 0 && standsWith(fact, amount));
  if (!meetsAlone && !filled && (lines.length < 2 || (!main && !listed))) return;
  if (lines.length + (filled ? others.length : 0) < 2) return;
  const [other] = others;
  if (filled && others.length === 1 && other !== undefined && isUnread(draft, 'other'))
    draft.figures.other = whole([other], (fact) => wholeUnits(fact) ?? undefined, 'other');
  const { show, unit } = shownFor([...facts, ...(filled ? others : [])]);
  const terms = [
    ...lines.map((line) => ({ value: signed(line), words: line.part.words })),
    ...(filled
      ? others.map((fact) => ({ value: wholeUnits(fact) ?? ZERO, words: `for "${nameOn(fact)}"` }))
      : []),
  ];
  const made = filled ? sum.plus(rest) : sum;
  const text = terms
    .map(({ value, words }, index) => {
      const sign = value.isNegative() ? '- ' : index === 0 ? '' : '+ ';
      return `${sign}${show(value.abs())} ${words}`;
    })
    .join(' ');
  const agrees = meetsAlone || filled;
  draft.checks.push({
    name: payment ? 'Parts of the payment' : 'Parts of the call',
    agrees,
    says: `${text} = ${show(made)}, ${agrees ? 'as the amount says' : `and the amount says ${show(total)}: ${show(made.abs().minus(total).abs())} apart`}${unit}.`,
  });
  if (!agrees)
    doubt(
      draft,
      [
        'amount',
        ...found.flatMap(({ part, facts: own }) => (own.length > 0 ? (part.key ?? []) : [])),
      ],
      'The parts do not add up to the amount.',
    );
}

// Where the commitment stands.

interface Stages {
  before: Answer | null;
  after: Answer | null;
  /** It does not say whether this notice is in it. */
  bare: Answer | null;
}

function readStanding(
  stated: readonly Stated[],
  amount: Fact | null,
  draft: Draft,
  payment: boolean,
): void {
  const stages = (able: readonly Stated[]): Stages => {
    const at = (stage: Stated['stage']): Answer | null => {
      const candidates = ranked(
        able.filter((one) => one.stage === stage),
        stated,
      );
      return choose(candidates.filter(({ rank }) => rank < WHOLE));
    };
    return { before: at('before'), after: at('after'), bare: at(null) };
  };
  const moved = payment ? 'distributions' : 'contributions';
  const open = stages(stated.filter(of('unfunded')));
  const sums = stages(
    stated.filter(
      (one) => (of(moved)(one) || of('amount')(one)) && (isToDate(one) || one.stage !== null),
    ),
  );
  const commitment = choose(ranked(stated.filter(of('commitment')), stated));
  const again = choose(
    ranked(
      stated.filter((one) => of('recallable')(one) && (!payment || !isToDate(one))),
      stated,
    ),
  );
  const word = payment ? 'payment' : 'call';
  if (commitment !== null)
    draft.figures.total_commitment = isWhole(commitment.fact, stated)
      ? gap(OF_THE_WHOLE, commitment.fact.found)
      : commitment.figure;
  if (again !== null && !isWhole(again.fact, stated)) draft.figures.recallable = again.figure;
  const own = commitment !== null && !isWhole(commitment.fact, stated) ? commitment.fact : null;
  const paid = payment ? null : sums;
  const known = { amount, commitment: own, again: again?.fact ?? null, payment };
  draft.figures.remaining_commitment = standing(open, provesOpen(open, paid, known), word);
  draft.figures[payment ? 'cumulative_distributed' : 'cumulative_called'] = standing(
    sums,
    provesSum(sums, paid === null ? null : open, known),
    word,
  );
  checkMoves(open, sums, known, draft);
  const contributed = (paid?.after ?? paid?.bare)?.fact;
  const unfunded = (open.after ?? open.bare)?.fact;
  if (own === null || contributed === undefined || unfunded === undefined) return;
  // Before this call and after it are not to be mixed: the two have to be of one moment.
  if ((paid?.after === null) !== (open.after === null) && !provesOpen(open, paid, known)) return;
  const agrees = holdUnfunded(
    { commitment: own, contributed, unfunded, again: again?.fact },
    draft,
  );
  if (agrees === false)
    doubt(
      draft,
      ['remaining_commitment'],
      'The commitment less the contributions is another figure.',
    );
}

const isWhole = (fact: Fact, stated: readonly Stated[]): boolean =>
  stated.find((one) => one.fact === fact)?.owner === 'whole';

interface Known {
  amount: Fact | null;
  commitment: Fact | null;
  again: Fact | null;
  payment: boolean;
}

/** What the paper gives after this notice, or without saying so, or only before it. */
function standing({ before, after, bare }: Stages, proven: boolean, word: string): ReadFigure {
  if (after !== null) return after.figure;
  if (bare !== null) {
    if (proven) return bare.figure;
    const why = `The paper does not say whether this ${word} is in it.`;
    const { figure } = bare;
    return { ...figure, sure: false, why: figure.why === null ? why : `${figure.why} ${why}` };
  }
  if (before === null) return gap();
  return gap(`The paper gives it before this ${word} and not after.`, before.fact.found);
}

const valueOf = (answer: Answer | null | undefined): DecimalValue | null =>
  answer ? (wholeUnits(answer.fact)?.abs() ?? null) : null;

/** Whether the sums say that an unqualified balance is the one after this notice. */
function provesOpen({ before, bare }: Stages, sums: Stages | null, known: Known): boolean {
  if (bare === null) return false;
  const now = valueOf(bare);
  const moved = known.payment ? wholeOf(known.again) : wholeOf(known.amount);
  const was = valueOf(before);
  const facts = [bare.fact, known.amount, known.commitment].filter((fact) => fact !== null);
  if (now === null) return false;
  if (was !== null && moved !== null)
    return meets(known.payment ? was.plus(moved) : was.minus(moved), now, facts);
  const all = wholeOf(known.commitment);
  const paid = valueOf(sums?.after);
  const earlier = valueOf(sums?.before);
  if (all !== null && paid !== null) return meets(all.minus(paid), now, facts);
  if (all !== null && earlier !== null && moved !== null)
    return meets(all.minus(earlier).minus(moved), now, facts);
  return false;
}
const wholeOf = (fact: Fact | null): DecimalValue | null =>
  fact === null ? null : (wholeUnits(fact)?.abs() ?? null);

function provesSum({ before, bare }: Stages, open: Stages | null, known: Known): boolean {
  if (bare === null) return false;
  const now = valueOf(bare);
  const was = valueOf(before);
  const moved = wholeOf(known.amount);
  const facts = [bare.fact, known.amount, known.commitment].filter((fact) => fact !== null);
  if (now === null) return false;
  if (was !== null && moved !== null) return meets(was.plus(moved), now, facts);
  const all = wholeOf(known.commitment);
  const left = valueOf(open?.after);
  return all !== null && left !== null && meets(all.minus(left), now, facts);
}

/** The commitment and the sums before this notice and after it have to differ by the notice. */
function checkMoves(open: Stages, sums: Stages, known: Known, draft: Draft): void {
  const { amount, again, payment } = known;
  const word = payment ? 'payment' : 'call';
  const compare = (
    { before, after }: Stages,
    moved: Fact | null,
    sign: '+' | '-',
    texts: { name: string; moved: string; key: string; explains: string },
  ): void => {
    const [was, now] = [valueOf(before), valueOf(after)];
    if (before === null || after === null || was === null || now === null) return;
    const by = moved === null ? ZERO : (wholeUnits(moved)?.abs() ?? null);
    if (by === null) return;
    const facts = [before.fact, after.fact, ...(moved === null ? [] : [moved])];
    const made = sign === '-' ? was.minus(by) : was.plus(by);
    const agrees = meets(made, now, facts);
    const { show, unit } = shownFor(facts);
    const step = moved === null ? '' : ` ${sign} ${show(by)} ${texts.moved} = ${show(made)}`;
    const same = moved === null && agrees;
    draft.checks.push({
      name: texts.name,
      agrees,
      says: same
        ? `${show(was)} before this ${word} and after it${unit}.`
        : `${show(was)} before this ${word}${step}, ${agrees ? 'as the paper says' : `and the paper says ${show(now)} after it: ${show(made.minus(now).abs())} apart`}${unit}.${agrees ? '' : ` ${texts.explains}`}`,
    });
    if (!agrees)
      doubt(draft, [texts.key], `It is not what it was before this ${word}, and the ${word}.`);
  };
  compare(open, payment ? again : amount, payment ? '+' : '-', {
    name: `Commitment before and after this ${word}`,
    moved: payment ? 'that may be called again' : 'called',
    key: 'remaining_commitment',
    explains: payment
      ? 'A part that may be called again can explain it.'
      : 'A part called outside the commitment can explain it.',
  });
  compare(sums, amount, '+', {
    name: `${payment ? 'Distributed' : 'Called'} before and after this ${word}`,
    moved: payment ? 'paid' : 'called',
    key: payment ? 'cumulative_distributed' : 'cumulative_called',
    explains: 'A part that is set off can explain it.',
  });
}
