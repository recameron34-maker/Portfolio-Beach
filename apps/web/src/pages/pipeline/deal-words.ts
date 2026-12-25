import { D } from '@pb/calc';
import type {
  BackgroundCheck,
  BackgroundOutcome,
  BackgroundSubject,
  ClosingMonthRow,
  ComingBackRow,
  ConflictEntity,
  ConflictMatch,
  ConflictResult,
  DealDueAnswer,
  DealFollowUp,
  DealOffer,
  DecisionRow,
  DecisionWord,
  EarlierDeal,
  FundLastDecision,
  IcTallyAnswer,
  OfferRow,
  OfferSource,
  OfferSummary,
  OfferTerm,
  DealPaperKind,
  PaperPart,
  PaperVersion,
  SharedBy,
  SplitAmountFrom,
  SplitState,
} from '@pb/contracts';
import { OFFER_TERMS } from '@pb/contracts';
import { ANSWER_WORDS, OFFER_TERM_NAMES } from '@pb/report-engine';
import type { Tone } from '../../components/ui.js';
import {
  formatDate,
  formatMoneyMIn,
  formatMonthYear,
  joinList,
  labelOf,
  lowerFirst,
  MISSING,
  plural,
} from '../../lib/format.js';

/*
 * What the pages of a deal, the log of offers and the list of decisions say (docs/04 M5): the
 * words for what the API answered, with nothing worked out here that it did not say.
 */

export interface Said {
  text: string;
  tone: Tone;
}

const upperFirst = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Several sayings as sentences after one another, whether or not each ends with its full stop. */
export const sentences = (parts: readonly (string | null)[]): string =>
  parts.flatMap((part) => (part === null ? [] : [part.replace(/\.$/, '')])).join('. ');

/** What a deal is due first. A deal set aside asks for nobody until its day. */
export function dueWords(due: DealDueAnswer): Said {
  const day = formatDate(due.on);
  const isLate = due.state === 'overdue';
  const tone: Tone = due.isParked || due.state === 'later' ? 'neutral' : 'watch';
  switch (due.what) {
    case 'answer':
      return { text: isLate ? `Answer was due ${day}` : `Answer by ${day}`, tone };
    case 'close':
      return {
        text: isLate ? `Expected to close ${day}, not closed` : `Expected to close ${day}`,
        tone,
      };
    case 'look_again':
      return {
        text: due.isParked ? `Parked until ${day}` : `Look again: parked until ${day}`,
        tone,
      };
  }
}

/** A rate or a share with every digit it was given: a fee of 1.25% never reads 1.3%. */
export function rateWords(value: string | null): string {
  return value === null ? MISSING : `${D(value).times(100).toFixed()}%`;
}

/** What was typed as a percentage, as the API keeps it: "1.25" is 0.0125. Null for anything else. */
export function rateOfText(text: string): string | null {
  const plain = text.trim().replace(/%$/, '').trim();
  if (!/^\d{1,3}(?:\.\d{1,6})?$/.test(plain)) return null;
  const rate = D(plain).div(100);
  return rate.gt(1) ? null : rate.toFixed();
}

const AMOUNTS: readonly OfferTerm[] = ['roundSize', 'offeredAmount'];

/** Where a term was read and how it got here, in one sentence. */
export function sourceWords({ from, fileName, sheet, row, on }: OfferSource): string {
  const file = [
    fileName,
    sheet === null ? null : `sheet ${sheet}`,
    row === null ? null : `row ${row}`,
  ].filter((part) => part !== null);
  // A file keeps the name it has: only our own words start with a capital.
  if (file.length > 0) {
    const put = `${file.join(', ')}, taken in on ${formatDate(on)}`;
    return from === null ? put : `${from} (${put})`;
  }
  const put = `typed in on ${formatDate(on)}`;
  return from === null ? upperFirst(put) : `${from} (${put})`;
}

export interface OfferLine {
  term: OfferTerm;
  name: string;
  value: string;
  from: string | null;
}

/** The terms of an offer in the order the papers print them, each with where it was read. */
export function offerLines(offer: DealOffer, currency: string): OfferLine[] {
  return OFFER_TERMS.map((term) => {
    const value = offer[term];
    const source = offer.sources.find((s) => s.term === term);
    return {
      term,
      name: OFFER_TERM_NAMES[term],
      value:
        term === 'strategy'
          ? labelOf(value)
          : AMOUNTS.includes(term)
            ? formatMoneyMIn(value, currency)
            : rateWords(value),
      from: value === null || source === undefined ? null : sourceWords(source),
    };
  });
}

/** Whether a person wrote this part of a paper; one that was emptied again is not written. */
export const isWritten = ({ words }: Pick<PaperPart, 'words'>): boolean =>
  words !== null && words !== '';

export const isOffered = (offer: DealOffer): boolean =>
  OFFER_TERMS.some((term) => offer[term] !== null);

/** "Taken 5 of 14, 2 still open, median answer in 11 days". */
export function answerSentence({ offers, open, taken, medianDays }: OfferSummary): string {
  if (offers === 0) return 'No offer on record yet';
  return [
    `Taken ${taken} of ${offers}`,
    ...(open === 0 ? [] : [`${open} still open`]),
    ...(medianDays === null ? [] : [`median answer in ${plural(medianDays, 'day')}`]),
  ].join(', ');
}

/** Said beside the median where some of the answers carry no day. */
export function daysNote({ taken, passed, daysKnown }: OfferSummary): string | null {
  const answered = taken + passed;
  return answered === 0 || daysKnown === answered
    ? null
    : daysKnown === 0
      ? 'No answer has its day on record, so no time to answer is worked out.'
      : `The median is over the ${daysKnown} of ${plural(answered, 'answer')} with a day on record.`;
}

export function followUpWords({ what, source, knownOn }: DealFollowUp): string {
  return `${what} (${source}, ${formatDate(knownOn)})`;
}

/** Why a deal was passed: its reason, and what was noted beside it. */
export const passWords = ({
  passReasonCode,
  passNote,
}: Pick<EarlierDeal, 'passReasonCode' | 'passNote'>): string =>
  sentences([passReasonCode === null ? 'No reason on record' : labelOf(passReasonCode), passNote]);

/** Why a deal was passed, or on what conditions it was taken; nothing where it was taken without. */
export function whyWords(
  deal: Pick<EarlierDeal, 'answer' | 'passReasonCode' | 'passNote' | 'conditions'>,
): string {
  if (deal.answer === 'open') return 'Still open';
  if (deal.answer === 'passed') return passWords(deal);
  return deal.conditions.length === 0 ? '' : `On conditions: ${deal.conditions.join('; ')}`;
}

/** Which clients took part, as far as the reader may read them. */
export function clientWords({ clients, hasOtherClients, answer }: OfferRow): string {
  if (clients.length === 0)
    return hasOtherClients ? 'Clients you do not read' : answer === 'taken' ? 'None on record' : '';
  return `${joinList(clients.map((c) => c.name))}${hasOtherClients ? ', and others you do not read' : ''}`;
}

export const answerTone: Readonly<Record<EarlierDeal['answer'], Tone>> = {
  open: 'neutral',
  taken: 'good',
  passed: 'neutral',
};

/** "Passed on Jan 5, 2026", or the answer alone with what is missing. */
export function answerWords(answer: EarlierDeal['answer'], on: string | null): string {
  if (answer === 'open') return ANSWER_WORDS.open;
  return on === null
    ? `${ANSWER_WORDS[answer]}, decision date not given`
    : `${ANSWER_WORDS[answer]} on ${formatDate(on)}`;
}

const SHARED: Readonly<Record<SharedBy, string>> = {
  sponsor: 'same sponsor',
  company: 'same company',
  company_name: 'same company name',
  company_other_name: 'another name of the company',
};
export const sharedWords = (by: readonly SharedBy[]): string =>
  upperFirst(joinList(by.map((one) => SHARED[one])));

/* ---- Conflicts ---- */

export const CONFLICT_ENTITY: Readonly<Record<ConflictEntity, string>> = {
  investment: 'Our position',
  opportunity: 'Another deal',
  fund_holding: 'Held by a fund we follow',
  restricted_name: 'Restricted name',
};
const COMPARED = { company: 'company', sponsor: 'sponsor', fund: 'fund' } as const;
const COMPARED_BY = {
  record: 'the same record',
  name: 'the same name',
  other_name: 'another name it goes by',
} as const;
export const matchedWords = ({ matched, by }: Pick<ConflictMatch, 'matched' | 'by'>): string =>
  `The deal's ${COMPARED[matched]}: ${COMPARED_BY[by]}`;

/** Whether it is held now, or the day it was sold or came in; nothing for a record without one. */
export function matchedOn({ entity, on }: Pick<ConflictMatch, 'entity' | 'on'>): string {
  if (entity === 'investment') return on === null ? 'Held now' : `Sold ${formatDate(on)}`;
  return on === null ? '' : `Received ${formatDate(on)}`;
}

export const CONFLICT_RESULT: Readonly<Record<ConflictResult, Said>> = {
  none: { text: 'No conflict', tone: 'good' },
  cleared_with_conditions: { text: 'Cleared with conditions', tone: 'good' },
  not_cleared: { text: 'Not cleared', tone: 'bad' },
};

/* ---- The committee ---- */

/** "2 for, 1 against, 1 abstained, 1 stood aside": what nobody voted is left out. */
export function voteCounts(
  counts: Pick<IcTallyAnswer, 'for' | 'against' | 'abstain' | 'aside'>,
): string {
  const said = [
    [counts.for, 'for'],
    [counts.against, 'against'],
    [counts.abstain, 'abstained'],
    [counts.aside, 'stood aside'],
  ] as const;
  const given = said.filter(([n]) => n > 0).map(([n, word]) => `${n} ${word}`);
  return given.length === 0 ? 'No votes' : given.join(', ');
}

/** Which members have still to vote, and which of those cannot, because they do not open the deal. */
export function waitingWords(waiting: IcTallyAnswer['waiting']): string[] {
  const names = (gone: boolean): string[] =>
    waiting.filter((one) => (one.gone === true) === gone).map(({ name }) => name);
  const [asked, shut] = [names(false), names(true)];
  return [
    ...(asked.length === 0 ? [] : [`No vote yet from ${joinList(asked)}.`]),
    ...(shut.length === 0
      ? []
      : [
          `${joinList(shut)} cannot open this deal, so ${shut.length === 1 ? 'that vote is' : 'those votes are'} not waited for.`,
        ]),
  ];
}

export const DECISION: Readonly<Record<DecisionWord, Said>> = {
  approved: { text: 'Approved', tone: 'good' },
  declined: { text: 'Declined', tone: 'bad' },
  deferred: { text: 'Deferred', tone: 'watch' },
  passed: { text: 'Passed', tone: 'neutral' },
  taken: { text: 'Taken', tone: 'good' },
};

/** The reason of a pass with its note, the conditions of an approval, or what was noted. */
export function whyDecided({
  decision,
  passReasonCode,
  note,
  conditions,
}: DecisionRow): string | null {
  if (decision === 'passed') return passWords({ passReasonCode, passNote: note });
  return conditions.length === 0 ? note : conditions.join('; ');
}

/** Of a decision whose day nobody gave: by when it had been made, or that nothing says it. */
export const undatedWords = (recordedOn: string | null): string =>
  recordedOn === null ? 'Date not given' : `By ${formatDate(recordedOn)}`;

/* ---- Shares between our vehicles ---- */

export const AMOUNT_FROM: Readonly<Record<SplitAmountFrom, string>> = {
  closing: 'our commitment on the closing',
  approved: 'what the committee approved',
  offered: 'what we were offered',
  target: 'our target commitment',
};
export const SPLIT_STATE: Readonly<Record<SplitState, Said>> = {
  Sent: { text: 'Waiting for an approver', tone: 'watch' },
  Approved: { text: 'In force', tone: 'good' },
  Returned: { text: 'Sent back', tone: 'bad' },
  Withdrawn: { text: 'Withdrawn', tone: 'neutral' },
};

/* ---- Background checks ---- */

export const SUBJECT: Readonly<Record<BackgroundSubject, string>> = {
  contact: 'Person',
  sponsor: 'Sponsor',
  company: 'Company',
};
export const BACKGROUND_OUTCOME: Readonly<Record<BackgroundOutcome, Said>> = {
  clear: { text: 'Clear', tone: 'good' },
  accepted_with_conditions: { text: 'Accepted with conditions', tone: 'watch' },
  not_accepted: { text: 'Not accepted', tone: 'bad' },
};
/** What came of a background check, or that nothing has. */
export const checkWords = ({
  outcome,
  state,
}: Pick<BackgroundCheck, 'outcome' | 'state'>): string =>
  outcome !== null
    ? BACKGROUND_OUTCOME[outcome].text
    : state === 'Open'
      ? 'Not back yet'
      : 'Cancelled';

/* ---- Papers ---- */

export const PAPER: Readonly<Record<DealPaperKind, { name: string; file: string }>> = {
  committee: { name: 'Committee paper', file: 'Word' },
  first_look: { name: 'First look', file: 'PowerPoint' },
};
export const paperWords = ({ kind, version }: Pick<PaperVersion, 'kind' | 'version'>): string =>
  `${PAPER[kind].name}, version ${version}`;

/* ---- The closings of a month ---- */

/** What the look at a closing says now: still right, changed since, or not looked at. */
export const lookedAtWords = ({ confirmed }: Pick<ClosingMonthRow, 'confirmed'>): string =>
  confirmed === null ? 'To confirm' : confirmed.isCurrent ? 'Confirmed' : 'Changed since';

/* ---- A fund that comes back to the market ---- */

export function whenWords({
  when,
  nextRaiseOn,
}: Pick<ComingBackRow, 'when' | 'nextRaiseOn'>): Said {
  const month = formatMonthYear(nextRaiseOn);
  switch (when) {
    case 'due':
      return { text: `${month}, now past`, tone: 'watch' };
    case 'soon':
      return { text: month, tone: 'watch' };
    case 'later':
      return { text: month, tone: 'neutral' };
    case 'unknown':
      return { text: MISSING, tone: 'neutral' };
  }
}

/** What was decided on a fund the last time, as its deal is on record, and by whom, as was stated. */
export function lastDecisionWords(
  decision: FundLastDecision | null,
  statedBy: string | null,
): string | null {
  const stated = statedBy === null ? [] : [`Decided by ${statedBy}`];
  if (decision === null) return stated[0] ?? null;
  const said = answerWords(decision.answer, decision.decidedOn);
  // Who typed a decision in is not who took it, so the two are never put in each other's place.
  const by = decision.recordedBy === null ? '' : `, recorded by ${decision.recordedBy.name}`;
  return [`${said}${by}`, ...stated].join('. ');
}

/** What the committee asked for or a person wanted to see before the next fund. */
export function wantedWords(
  wantedToSee: string | null,
  decision: FundLastDecision | null,
): string | null {
  const conditions = decision?.conditions ?? [];
  const stated = wantedToSee === null ? [] : [wantedToSee];
  const asked = conditions.length === 0 ? [] : [`Conditions then: ${conditions.join('; ')}`];
  const why =
    decision?.answer === 'passed' && decision.passReasonCode !== null
      ? [`Passed on ${lowerFirst(labelOf(decision.passReasonCode))}`]
      : [];
  const all = [...stated, ...asked, ...why];
  return all.length === 0 ? null : sentences(all);
}
