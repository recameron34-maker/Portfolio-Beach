import type { DecimalValue } from '@pb/calc';
import type { Candidate } from './answers.js';
import { bankLines } from './bank.js';
import { isStock, wholeUnits } from './facts.js';
import type { Fact } from './facts.js';
import { groupedBy } from './groups.js';
import { NOTHING_CALLED } from './labels.js';
import type { Called, Label } from './labels.js';
import type { Paper } from './paper.js';
import { paragraphsOf, proseFacts } from './prose.js';
import { sheetOf } from './sheet.js';
import type { Sheet } from './sheet.js';
import { stripsOf } from './strips.js';
import type { Owner } from './strips.js';
import { CALL_WORDS, PAYMENT_WORDS } from './vocabulary.js';
import type { Concept, Name } from './vocabulary.js';
import { withOurAccount } from './whose.js';

/*
 * What a notice states, in its tables and in its sentences alike: each figure with whose it is
 * and whether this notice is in it. The whole fund's amounts often stand beside ours, and are
 * kept only to say that they are not ours. Another investor's say nothing of ours and are left out.
 */

const TOTAL: Name = { concept: 'amount', loss: false, bare: false };
const IMPACT: Name = { concept: 'impact', loss: false, bare: false };
/** A line the list of names does not know: one more purpose, if the sum of the parts says so. */
const UNKNOWN: Name = { concept: 'other', loss: false, bare: true };

export function noticeSheet(
  paper: Paper,
  payment: boolean,
  called: Called = NOTHING_CALLED,
): Sheet {
  const sheet = sheetOf(paper, payment ? PAYMENT_WORDS : CALL_WORDS, {
    called,
    timeless: true,
    unnamed: (label) => (label.total ? TOTAL : /[a-z]{3}/i.test(label.text) ? UNKNOWN : null),
  });
  return { ...sheet, facts: withNamed(sheet) };
}

/**
 * "- Sample Beach Co-Invest I, L.P.: $470,000" and the next vehicle under it: a list without a
 * heading, in which each amount is what its account pays or gets. A list of what the money is
 * for looks the same, so words that say so leave it one.
 */
function withNamed({ facts, lines }: Sheet): Fact[] {
  const inRow = groupedBy(facts, ({ table, row }) => `${String(table)} ${String(row)}`);
  const accountOf = (fact: Fact): string | null => {
    const { name, across, kind, value, table, row, at, label } = fact;
    if (name !== UNKNOWN || across || kind !== 'plain' || value === null) return null;
    if (inRow.get(`${String(table)} ${String(row)}`)?.length !== 1) return null;
    const text = label.text.replace(MARK, '').replace(/ ?:$/, '');
    if (!VEHICLE.test(text)) return null;
    const lead = lines.findLast((line) => line.at < at && !line.figures)?.line.text ?? '';
    return PURPOSES.test(lead) || USED.test(lead) ? null : text;
  };
  const named = new Map(facts.map((fact) => [fact, accountOf(fact)]));
  const names = new Set([...named.values()].filter((name) => name !== null));
  if (names.size < 2) return [...facts];
  return facts.map((fact) => {
    const account = named.get(fact) ?? null;
    return account === null ? fact : { ...fact, name: TOTAL, across: true, account };
  });
}
/** The mark in front of a line of a list. */
const MARK = /^[-\u2022\u00b7*] ?/;
/** What a vehicle that invests is called at its end; a company the money goes to is seldom called so. */
const VEHICLE =
  /^\p{Lu}.{3,90}(?:\bl\.? ?p\b\.?|\b(?:funds?|trust|partners|co-invest(?:ment)?|scsp|foundation|vehicle)(?: [ivx\d]{1,5})?)$/iu;
const USED = /\b(?:used? (?:for|to)|to fund|proceeds (?:from|of)|acquisitions?|purchase)\b/i;

export interface Stated {
  fact: Fact;
  owner: Exclude<Owner, 'other'>;
  /** As it stood before this notice, or as it stands after it. */
  stage: 'before' | 'after' | null;
  /** It stands in a sentence. */
  written: boolean;
  /** Why it may not be ours, or not the amount. */
  doubt?: string;
}

/** Over a list of names: what the money is for, where a list of investors has "Investor". */
const PURPOSES =
  /\b(?:investments?|compan(?:y|ies)|purposes?|descriptions?|transactions?|holdings?|uses?|items?)\b/i;
/** A line named after a company under "Amount due" is a part of the amount, and no investor's. */
function asPart(fact: Fact): Fact {
  const { across, name, account, total, section } = fact;
  const isPart =
    across &&
    name.concept === 'amount' &&
    account !== null &&
    !total &&
    section.texts.some((text) => PURPOSES.test(text));
  return isPart ? { ...fact, name: UNKNOWN, across: false, account: null } : fact;
}

/** "Prior contributions" and "Capital previously called" are what was called before this notice. */
const callIn = ({ call, when }: Pick<Label, 'call' | 'when'>): Label['call'] =>
  call ?? (when === 'opening' ? 'before' : null);

/** Which notices a column is of: "Prior calls", "This call", "Total". */
function noticesOf({ heading }: Fact): 'before' | 'this' | 'after' | 'all' | null {
  const { call, name, text, total, when } = heading;
  if (call === 'this' || (name?.concept === 'amount' && /\b(?:this|current)\b/i.test(text)))
    return 'this';
  return callIn(heading) ?? (total || when === 'to_date' ? 'all' : null);
}

/**
 * Where a line gives this notice beside the ones before it, what stands under this one moves now:
 * "Total called" is its amount, and what it takes off the commitment is no balance. The column of
 * all of them has this one in it.
 */
function besideOthers(stated: readonly Stated[], payment: boolean): Stated[] {
  const called = payment ? 'distributions' : 'contributions';
  // "Called with this notice" is its amount, whatever stands beside it.
  const own = stated.map((one): Stated => {
    const { name, label } = one.fact;
    const isNow = name.concept === called && label.call === 'this';
    return isNow ? { ...one, fact: { ...one.fact, name: TOTAL } } : one;
  });
  const lines = groupedBy(own, ({ fact }) => `${String(fact.table)} ${String(fact.row)}`);
  return [...lines.values()].flatMap((line) => {
    const filled = line
      .filter(({ fact }) => fact.value !== null)
      .map(({ fact }) => noticesOf(fact));
    const isBeside = filled.some((one) => one !== null && one !== 'this');
    if (!isBeside || !line.some(({ fact }) => noticesOf(fact) === 'this')) return line;
    return line.flatMap((one): Stated[] => {
      const { fact } = one;
      const { concept } = fact.name;
      const its = noticesOf(fact);
      if (its === 'all' && filled.includes('before')) return [{ ...one, stage: 'after' }];
      if (its !== 'this') return [one];
      if (concept === called) return [{ ...one, fact: { ...fact, name: TOTAL } }];
      if (concept === 'unfunded') return [{ ...one, fact: { ...fact, name: IMPACT } }];
      return concept === 'commitment' ? [] : [one];
    });
  });
}

/** "Amount due by July 15, 2026" is this payment, and "Capital call, April 15, 2026" is one of a list. */
const isDue = ({ name, label }: Fact): boolean =>
  name.concept === 'amount' && /\b(?:due|payable)\b/i.test(label.text);

/** "Commitment status after this distribution": a title that says it of every balance under it. */
const AFTER =
  /(?<!\bnot )\b(?:after(?: giving effect to)?|following|including|inclusive of|reflecting|as a result of|post)[- ](?:this|the|current|the current|present)[- ](?:capital |cash )?(?:call|drawdown|distribution|notice|transaction|contribution|payment)\b/i;
const BEFORE =
  /\b(?:before(?: giving effect to)?|prior to|excluding|exclusive of|not (?:including|reflecting)|pre)[- ](?:this|the|current|the current|present)[- ](?:capital |cash )?(?:call|drawdown|distribution|notice|transaction|contribution|payment)\b/i;
function stageOver(texts: readonly string[]): Stated['stage'] {
  const [after, before] = [AFTER, BEFORE].map((words) => texts.some((text) => words.test(text)));
  return after === before ? null : after === true ? 'after' : 'before';
}

/** How many lines of headings may stand between a table and the sentence that leads into it. */
const LEAD_LINES = 3;

/** The sentence that leads into each table: "After this call your commitment stands as follows:". */
function leadsOf({ lines, tables }: Sheet): (string | null)[] {
  const paragraphs = paragraphsOf(lines.filter(({ prose }) => prose));
  return tables.map(({ page, rows: [first] }) => {
    const top = first?.at ?? 0;
    const lead = paragraphs.findLast(({ last }) => last < top);
    const near = lead?.page === page && top - lead.last <= LEAD_LINES + 1;
    return near && lead.text.endsWith(':') ? (lead.text.split(/(?<=[.;]) /).at(-1) ?? null) : null;
  });
}

export const UNSAID = 'The sentence does not say whose amount it is.';

export function statedIn(
  sheet: Sheet,
  payment: boolean,
  /** The investor the notice names, whose row or column of a list is ours. */
  investor: string | null = null,
): Stated[] {
  const { label } = sheet;
  const leads = leadsOf(sheet);
  const stageOf = (
    { label: own, heading, section, name, span }: Fact,
    lead: string | null = null,
  ): Stated['stage'] => {
    const call = callIn(own) ?? callIn(heading);
    if (call !== null) return call === 'this' ? null : call;
    if (!isStock(name.concept) && span !== 'to_date') return null;
    return stageOver(section.texts) ?? stageOver([lead ?? '']);
  };
  const tabled = besideOthers(
    withOurAccount(stripsOf(sheet), investor).flatMap(({ owner, facts }) =>
      owner === 'other'
        ? []
        : facts.map((fact): Stated => ({
            fact: asPart(fact),
            owner,
            stage: stageOf(fact, leads[fact.table]),
            written: false,
          })),
    ),
    payment,
  );
  const written = proseFacts(sheet.lines, sheet.manner, { label, payment, investor }).map(
    (fact): Stated => {
      const own: Stated = { fact, owner: 'ours', stage: stageOf(fact), written: true };
      if (fact.scope !== null) return { ...own, owner: fact.scope === 'ours' ? 'ours' : 'whole' };
      return { ...own, owner: 'unknown', ...(isDue(fact) ? {} : { doubt: UNSAID }) };
    },
  );
  // A number under "Wire instructions" that no name calls an amount is an account or a bank.
  const bank = bankLines(sheet.lines);
  return [...tabled, ...written].filter(
    ({ fact }) =>
      fact.kind === 'plain' &&
      (!fact.single || isDue(fact)) &&
      !(fact.name === UNKNOWN && bank.has(fact.at)),
  );
}

export const isKnown = ({ fact }: Stated): boolean =>
  fact.label.name !== null || fact.name !== UNKNOWN;
export const isToDate = ({ fact }: Stated): boolean => fact.span === 'to_date';
/** It is of this notice alone, and no balance before it or after it. */
export const isCurrent = (one: Stated): boolean => one.stage === null && !isToDate(one);
export const of =
  (...concepts: readonly Concept[]) =>
  (one: Stated): boolean =>
    concepts.includes(one.fact.name.concept) && isKnown(one);

/** One half of a notice that sets a payment off against a call: what it comes to, and from where. */
export interface Half {
  value: DecimalValue;
  facts: Fact[];
}

/** From this rank on a candidate is the whole fund's. */
export const WHOLE = 6;

/** Ours before one that does not say whose it is, and the whole fund's last. */
export function ranked(
  stated: readonly Stated[],
  all: readonly Stated[],
  more: (one: Stated) => number = () => 0,
): Candidate[] {
  const owned = all.some(({ owner }) => owner === 'ours');
  // A dash on our own line is no reason to give what the whole fund has.
  const isOurs = stated.some(({ owner }) => owner === 'ours');
  return stated
    .filter(({ owner }) => !(isOurs && owner === 'whole'))
    .map((one) => ({
      fact: one.fact,
      rank: (one.owner === 'whole' ? WHOLE : one.owner === 'unknown' && owned ? 2 : 0) + more(one),
      // What says that it is ours is quoted before what only stands beside it.
      order: (one.written ? 2 : 0) + (owned && one.fact.scope !== 'ours' ? 1 : 0),
      adds: wholeUnits(one.fact)?.abs(),
      doubt: one.doubt ?? null,
    }));
}

export const bestRank = (candidates: readonly Candidate[]): number =>
  Math.min(...candidates.map(({ rank }) => rank));
