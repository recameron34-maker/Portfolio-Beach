import type {
  BackgroundCheck,
  ClosingMonthRow,
  ComingBackRow,
  ConflictCheck,
  DealFollowUp,
  DecisionRow,
  EarlierDeal,
  EarlierFund,
  IcVote,
  OfferLog,
  OfferRow,
  OfferSummary,
  PaperVersion,
  SplitLine,
  SplitVersion,
} from '@pb/contracts';
import { ANSWER_WORDS, VOTE_WORDS } from '@pb/report-engine';
import { dayOf } from '../../lib/day.js';
import { labelOf } from '../../lib/format.js';
import { positionColumns } from '../../lib/position-file.js';
import type { PositionLine } from '../../lib/position-file.js';
import { humanizeState } from '../../lib/states.js';
import { as, columnsOf } from '../../lib/table-file.js';
import type { FileColumn, FileColumns } from '../../lib/table-file.js';
import { hashShort } from '../documents/documents.js';
import {
  checkWords,
  clientWords,
  CONFLICT_RESULT,
  DECISION,
  followUpWords,
  lastDecisionWords,
  lookedAtWords,
  paperWords,
  passWords,
  sentences,
  sharedWords,
  SUBJECT,
  undatedWords,
  voteCounts,
  wantedWords,
  whyDecided,
  whyWords,
} from './deal-words.js';

/*
 * The tables of a deal, and of what is learned from all of them, as columns (decision 0041, D31),
 * in the words of the pages. What a cell of a page says in two lines has two columns here.
 */

/* ---- Lists over every deal ---- */

export const DECISIONS: readonly FileColumn<DecisionRow>[] = [
  ['Decided on', 'day', (r) => r.decidedOn ?? as('text', undatedWords(r.recordedOn))],
  ['Deal', 'text', (r) => r.dealName],
  ['Company', 'text', (r) => r.companyName],
  ['Deal type', 'text', (r) => labelOf(r.dealType)],
  ['Sponsor', 'text', (r) => r.sponsor.name],
  ['Decision', 'text', (r) => DECISION[r.decision].text],
  ['Amount', 'money', (r) => r.amount],
  ['Currency', 'text', (r) => r.currency],
  ['Reason or conditions', 'text', whyDecided],
  ['Votes', 'text', (r) => r.votes && voteCounts(r.votes)],
  ['Recorded by', 'text', (r) => r.by?.name],
];

/** A sum in each currency that has one: a figure where there is one currency, and else each beside its own. */
function sumsOf(sums: readonly { currency: string; amount: string | null }[]): string | null {
  if (sums.length < 2) return sums[0]?.amount ?? null;
  return sums
    .flatMap(({ currency, amount }) => (amount === null ? [] : [`${currency} ${amount}`]))
    .join('; ');
}
const sumOf = (amounts: OfferSummary['amounts'], of: 'asked' | 'received'): string | null =>
  sumsOf(amounts.map((a) => ({ currency: a.currency, amount: a[of] })));
const currenciesOf = (sums: readonly { currency: string }[]): string =>
  sums.map(({ currency }) => currency).join('; ');

export const OFFERS_BY_SPONSOR: readonly FileColumn<OfferLog['sponsors'][number]>[] = [
  ['Sponsor', 'text', ({ sponsor }) => sponsor.name],
  ['Offers', 'count', ({ summary }) => summary.offers],
  ['Taken', 'count', ({ summary }) => summary.taken],
  ['Passed', 'count', ({ summary }) => summary.passed],
  ['Open', 'count', ({ summary }) => summary.open],
  ['Median days to answer', 'number', ({ summary }) => summary.medianDays],
  ['We asked for', 'money', ({ summary }) => sumOf(summary.amounts, 'asked')],
  ['We received', 'money', ({ summary }) => sumOf(summary.amounts, 'received')],
  ['Currency', 'text', ({ summary }) => currenciesOf(summary.amounts)],
  ['Taken without what we received', 'count', ({ summary }) => summary.takenWithoutAmount],
];

export const offerColumns = (withSponsor: boolean): readonly FileColumn<OfferRow>[] => [
  ['Offered on', 'day', (r) => r.offeredOn],
  ['Deal', 'text', (r) => r.name],
  ['Company', 'text', (r) => r.companyName],
  ['Deal type', 'text', (r) => labelOf(r.dealType)],
  ...(withSponsor ? [['Sponsor', 'text', (r: OfferRow) => r.sponsor.name] as const] : []),
  ['Answer', 'text', (r) => ANSWER_WORDS[r.answer]],
  ['Answered on', 'day', (r) => r.answeredOn],
  ['Days to answer', 'count', (r) => r.days],
  ['Why we passed', 'text', (r) => (r.answer === 'passed' ? passWords(r) : null)],
  ['What became of it', 'text', (r) => r.followUp && followUpWords(r.followUp)],
  ['We asked for', 'money', (r) => r.asked],
  ['We received', 'money', (r) => r.received],
  ['Currency', 'text', (r) => r.currency],
  ['Clients', 'text', clientWords],
];

export const comingBackColumns = (withSponsor: boolean): readonly FileColumn<ComingBackRow>[] => [
  ['Next fund expected', 'day', (r) => r.nextRaiseOn],
  ['Fund', 'text', (r) => r.fund.name],
  ['Vintage', 'year', (r) => r.vintage],
  ...(withSponsor ? [['Sponsor', 'text', (r: ComingBackRow) => r.sponsor.name] as const] : []),
  ['Share invested', 'percent', (r) => r.investedShare],
  ['Share as of', 'day', (r) => r.investedAsOf],
  ['Our commitment', 'money', (r) => sumsOf(r.ourCommitments)],
  ['Currency', 'text', (r) => currenciesOf(r.ourCommitments)],
  ['Decided last time', 'text', (r) => lastDecisionWords(r.lastDecision, r.decidedBy)],
  ['What they wanted to see', 'text', (r) => wantedWords(r.wantedToSee, r.lastDecision)],
  ['The next deal', 'text', (r) => r.nextDeal?.name],
];

export const CLOSINGS: readonly FileColumn<ClosingMonthRow>[] = [
  ['Close date', 'day', (r) => r.closeDate],
  ['Deal', 'text', (r) => r.dealName],
  ['Company', 'text', (r) => r.companyName],
  ['Sponsor', 'text', (r) => r.sponsor.name],
  ['Commitment', 'money', (r) => r.commitmentAmount],
  ['Currency', 'text', (r) => r.currency],
  ['Vehicles', 'text', (r) => r.vehicles.join('; ')],
  ['Closing', 'text', (r) => humanizeState(r.state)],
  ['Looked at', 'text', lookedAtWords],
  ['Looked at by', 'text', (r) => r.confirmed?.by.name],
  ['Looked at on', 'day', (r) => r.confirmed && dayOf(r.confirmed.at)],
  ['Close date then', 'day', (r) => r.confirmed?.closedOn],
  ['Commitment then', 'money', (r) => r.confirmed?.commitmentAmount],
];

/* ---- What we know from before ---- */

export const EARLIER_DEALS: readonly FileColumn<EarlierDeal>[] = [
  ['Deal', 'text', (d) => d.name],
  ['Company', 'text', (d) => d.companyName],
  ['Sponsor', 'text', (d) => d.sponsor.name],
  ['In common', 'text', (d) => sharedWords(d.sharedBy)],
  ['Received', 'day', (d) => d.receivedDate],
  ['Answer', 'text', (d) => ANSWER_WORDS[d.answer]],
  ['Answered on', 'day', (d) => d.answeredOn],
  ['Why, or on what conditions', 'text', whyWords],
  ['Since then', 'text', (d) => d.followUp && followUpWords(d.followUp)],
];

/** The columns every table of positions has, begun with the company, under which the total stands. */
export const SPONSOR_POSITIONS: FileColumns<PositionLine> = (...table) => [
  ['Company', 'text', ({ of }) => of?.companyName ?? 'Together'],
  ...columnsOf(positionColumns(['Vehicle'], { distributed: false }), ...table).filter(
    ([heading]) => heading !== 'Company' && heading !== 'Inv #',
  ),
  ['Inv #', 'text', ({ of }) => of?.investmentNumber],
];

/** What we have in a fund, commitment by commitment, each figure in full and in its own currency. */
const inFund = ({ commitments }: EarlierFund): string =>
  commitments
    .map(({ vehicleName, currency, amount, called, tvpi }) => {
      const said = (value: string | null): string =>
        value === null ? 'not on record' : `${currency} ${value}`;
      return `${vehicleName}: committed ${said(amount)}, paid in ${said(called)}, TVPI ${tvpi ?? 'not calculable'}`;
    })
    .join('; ');

export const EARLIER_FUNDS: readonly FileColumn<EarlierFund>[] = [
  ['Fund', 'text', (f) => f.name],
  ['The fund before this one', 'text', (f) => (f.isPrevious ? 'Yes' : 'No')],
  ['Vintage', 'year', (f) => f.vintage],
  ['Size', 'money', (f) => f.size],
  ['Currency', 'text', (f) => f.currency],
  ['Share invested', 'percent', (f) => f.investedShare],
  ['Share as of', 'day', (f) => f.investedAsOf],
  ['What was decided', 'text', (f) => lastDecisionWords(f.lastDecision, f.decidedBy)],
  ['What we wanted to see', 'text', (f) => wantedWords(f.wantedToSee, f.lastDecision)],
  ['Next one expected', 'day', (f) => f.nextRaiseOn],
  ['Our commitments', 'text', inFund],
];

/* ---- What stands beside a deal ---- */

export const FOLLOW_UPS: readonly FileColumn<DealFollowUp>[] = [
  ['Known on', 'day', (f) => f.knownOn],
  ['What became of it', 'text', (f) => f.what],
  ['Source', 'text', (f) => f.source],
  ['Recorded by', 'text', (f) => f.recordedBy.name],
];

export const CONFLICT_LOOKS: readonly FileColumn<ConflictCheck>[] = [
  ['When', 'moment', (c) => c.checkedAt],
  ['Answer', 'text', (c) => CONFLICT_RESULT[c.result].text],
  ['Conditions', 'text', (c) => sentences([c.conditions])],
  ['Note', 'text', (c) => sentences([c.note])],
  ['By', 'text', (c) => c.checkedBy.name],
];

export const VOTES: readonly FileColumn<IcVote>[] = [
  ['Member', 'text', (v) => v.member.name],
  ['Vote', 'text', (v) => VOTE_WORDS[v.vote]],
  ['Counted', 'text', (v) => (v.counts ? 'Yes' : 'No')],
  ['Why', 'text', (v) => v.comment],
  ['Paper', 'text', (v) => (v.paperVersion === null ? null : `Version ${v.paperVersion}`)],
  ['When', 'moment', (v) => v.votedAt],
];

/** A vehicle in a split, or what the shares come to together. */
type SplitFileLine = Pick<SplitLine, 'amount'> & { of: SplitLine | null };
export const splitLines = ({ lines, amount }: SplitVersion): readonly SplitFileLine[] => [
  ...lines.map((line) => ({ of: line, amount: line.amount })),
  { of: null, amount },
];
export const splitColumns = (currency: string): readonly FileColumn<SplitFileLine>[] => [
  ['Vehicle', 'text', ({ of }) => of?.vehicle.name ?? 'Together'],
  [`Asked for (${currency})`, 'money', ({ of }) => of?.asked],
  ['The policy gave', 'money', ({ of }) => of?.proposed],
  ['Share', 'money', ({ amount }) => amount],
];

export const BACKGROUND_CHECKS: readonly FileColumn<BackgroundCheck>[] = [
  ['On', 'text', (c) => c.name],
  ['Kind', 'text', (c) => SUBJECT[c.subject]],
  ['Outcome', 'text', checkWords],
  ['Made by', 'text', (c) => c.madeBy],
  ['Made on', 'day', (c) => c.madeOn],
  ['Asked for by', 'text', (c) => c.requestedBy.name],
  ['Recorded by', 'text', (c) => c.reviewedBy?.name],
];

export const PAPERS_SENT: readonly FileColumn<PaperVersion>[] = [
  ['Paper', 'text', paperWords],
  ['Sent', 'moment', (v) => v.sentAt],
  ['By', 'text', (v) => v.sentBy.name],
  ['SHA-256', 'text', (v) => hashShort(v.sha256)],
  ['SHA-256 in full', 'text', (v) => v.sha256],
  ['File name', 'text', (v) => v.fileName],
];
