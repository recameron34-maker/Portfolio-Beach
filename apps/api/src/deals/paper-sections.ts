import { D, dayIn } from '@pb/calc';
import { OFFER_TERMS, isPaperSection } from '@pb/contracts';
import type {
  ConflictCheck,
  DealMemory,
  DealOffer,
  DealSplit,
  DiligenceTask,
  EarlierDeal,
  EarlierFund,
  EarlierFunds,
  FitMeasure,
  IcDecision,
  OfferTerm,
  OpportunityFit,
  PaperSectionKey,
  PooledMetrics,
} from '@pb/contracts';
import type { schema } from '@pb/db';
import { ANSWER_WORDS, FIT_NAMES, OFFER_TERM_NAMES } from '@pb/report-engine';
import type { PaperBlock } from '@pb/report-engine';
import { FUND_COMMITMENT_DEAL_TYPE, roundingWords } from '@pb/workflows';
import { fmtDate } from '../common/dates.js';
import { fmtAmount, fmtMoic, fmtPct } from '../common/format.js';
import type { InvestmentFigures } from '../portfolio/loaders.js';
import { waitsForARate } from '../portfolio/metrics.js';
import { NOT_VISIBLE } from '../pipeline/rows.js';
import type { LoadedOpportunity } from '../pipeline/rows.js';

/*
 * What the record says in a paper (docs/04 M5, decision 0041 D33): each section as a few tables
 * and quiet lines. A figure that is not on record is said to be missing, in the place it would
 * stand; nothing here works a figure out.
 */

type PaperName = schema.PaperName;

/** A condition the committee set, as the task that sees to it stands. */
export interface ConditionLine {
  text: string;
  owner: string | null;
  dueDate: string | null;
  /** Null where no task was made of it. */
  status: DiligenceTask['status'] | null;
}

/** What the committee decided, and when. */
export type DecisionMade = Pick<IcDecision, 'decision' | 'decisionDate'>;

export interface PaperFacts {
  asOf: string;
  /** The time zone the days of the portal are counted in. */
  zone: string;
  deal: LoadedOpportunity;
  /** False when somebody who can open the deal may not read its sponsor: then nothing of it is said. */
  isSponsorShown: boolean;
  /** What covers more than this deal is in the currency of the book. */
  bookCurrency: string;
  offer: DealOffer;
  fit: OpportunityFit;
  split: DealSplit;
  /** What was said of a conflict last, since the deal was last reopened. */
  conflict: ConflictCheck | null;
  /** The decision in force; where there is none, the last one of the round before. */
  decision: DecisionMade | null;
  /** The conditions that decision set. */
  conditions: readonly ConditionLine[];
  /** A paper prints no return of a single position, so none is worked out. */
  memory: Omit<DealMemory, 'positions'> & { positions: readonly InvestmentFigures[] };
  earlierFunds: EarlierFunds | null;
  /** The label of a code of a list. */
  labels: ReadonlyMap<string, string>;
}

export const GAP = 'Not on record';
/** A figure that is on record in another currency, and in the book's only once its rate is. */
const NO_RATE = 'No exchange rate';
const SPONSOR_LEFT_OUT =
  'Some of the people who can open this deal may not read its sponsor, so nothing about the sponsor is said here.';

export const quiet = (text: string): PaperBlock => ({ kind: 'note', text });
export const dayOf = (iso: string | null): string => (iso === null ? GAP : fmtDate(iso));
export const amountOf = (value: string | null, currency: string): string =>
  value === null ? GAP : `${currency} ${fmtAmount(value)}`;
/** A rate with every digit it was given: a fee of 1.25% never reads 1.3%. */
export const rateOf = (value: string | null): string =>
  value === null ? GAP : `${D(value).times(100).toFixed()}%`;
export const labelOf = (labels: PaperFacts['labels'], code: string | null): string =>
  code === null ? GAP : (labels.get(code) ?? code);
export const isFund = (deal: { dealType: string }): boolean =>
  deal.dealType === FUND_COMMITMENT_DEAL_TYPE;
const sponsorOf = (deal: LoadedOpportunity): string => deal.sponsorName ?? NOT_VISIBLE;

function dealBlocks({ deal, offer, labels }: PaperFacts): PaperBlock[] {
  const fund = isFund(deal);
  return [
    {
      kind: 'fields',
      rows: [
        {
          label: fund ? 'Fund' : 'Company',
          value: fund ? (deal.sponsorFundName ?? deal.companyName) : deal.companyName,
        },
        { label: 'Sponsor', value: sponsorOf(deal) },
        { label: 'Deal type', value: labelOf(labels, deal.dealType) },
        { label: 'Strategy', value: labelOf(labels, offer.strategy) },
        { label: 'Sector', value: labelOf(labels, deal.sector) },
        { label: 'Geography', value: labelOf(labels, deal.geography) },
        { label: 'Received', value: dayOf(deal.receivedDate) },
        { label: 'Answer by', value: dayOf(deal.answerBy) },
        { label: 'Expected close', value: dayOf(deal.expectedClose) },
        { label: 'Deal lead', value: deal.ownerName ?? GAP },
        { label: 'Target commitment', value: amountOf(deal.targetCommitment, deal.currency) },
      ],
    },
  ];
}

/** The strategy stands with what the deal is. */
const TERMS: readonly OfferTerm[] = OFFER_TERMS.filter((term) => term !== 'strategy');
const IS_AMOUNT: readonly OfferTerm[] = ['roundSize', 'offeredAmount'];

function termBlocks({ deal, offer }: PaperFacts): PaperBlock[] {
  const readIn = (term: OfferTerm): string => {
    const source = offer.sources.find((s) => s.term === term);
    if (source === undefined) return '';
    const file = [source.fileName, source.sheet, source.row === null ? null : `row ${source.row}`]
      .filter((part) => part !== null)
      .join(', ');
    return source.from ?? (file === '' ? 'Typed in the portal' : file);
  };
  return [
    {
      kind: 'table',
      columns: [
        { label: 'Term', width: 3 },
        { label: 'What is offered', width: 3 },
        { label: 'Read in', width: 5 },
      ],
      rows: TERMS.map((term) => [
        OFFER_TERM_NAMES[term],
        IS_AMOUNT.includes(term) ? amountOf(offer[term], deal.currency) : rateOf(offer[term]),
        readIn(term),
      ]),
    },
  ];
}

/** The figure a measure was worked out from, in few words; the deal's page says it in full. */
function basisOf(
  { key, score }: FitMeasure,
  { fit, deal, labels, bookCurrency }: PaperFacts,
): string {
  const i = fit.inputs;
  const share = (of: string | null, value: string | null): string =>
    of === null
      ? GAP
      : value === null
        ? 'Nothing held has a value yet'
        : `${of}: ${fmtPct(value)} of NAV held`;
  switch (key) {
    case 'sponsor_relationship':
      return i.sponsorTier === null ? 'No tier on record' : labelOf(labels, i.sponsorTier);
    case 'track_record':
      if (i.sponsorPositions === 0) return 'We have no position with the sponsor';
      return i.sponsorMoic === null || score === null
        ? 'No multiple can be worked out yet'
        : `${fmtMoic(i.sponsorMoic)} gross over ${i.sponsorPositions} of our positions`;
    case 'fund_relationship':
      return {
        fund: "We are committed to the deal's own fund",
        otherFund: 'We are committed to another fund of the sponsor',
        none: 'We are in no fund of the sponsor',
      }[i.commitment];
    case 'sector_room':
      return share(i.sector === null ? null : labelOf(labels, i.sector), i.sectorShare);
    case 'sponsor_room':
      return share(sponsorOf(deal), i.sponsorShare);
    case 'geography_room':
      return share(i.geography === null ? null : labelOf(labels, i.geography), i.geographyShare);
    case 'size_fit':
      if (i.targetCommitment === null) return 'No target commitment on record';
      if (i.converted?.ratesMissing !== undefined)
        return `No exchange rate that puts the target into ${bookCurrency}`;
      return i.medianPosition === null || i.sizeRatio === null
        ? 'Nothing held to set the target against'
        : `Target ${fmtMoic(i.sizeRatio)} our median of ${amountOf(i.medianPosition, bookCurrency)}`;
  }
}

const OF_THE_SPONSOR: readonly FitMeasure['key'][] = [
  'sponsor_relationship',
  'track_record',
  'fund_relationship',
  'sponsor_room',
];

function fitBlocks(facts: PaperFacts): PaperBlock[] {
  const { isSponsorShown } = facts;
  return [
    {
      kind: 'table',
      columns: [
        { label: 'Measure', width: 4 },
        { label: 'Score', width: 1, align: 'right' },
        { label: 'What it rests on', width: 6 },
      ],
      rows: facts.fit.measures
        .filter(({ key }) => isSponsorShown || !OF_THE_SPONSOR.includes(key))
        .map((measure) => [
          FIT_NAMES[measure.key],
          measure.score === null ? 'None' : D(measure.score).toFixed(0),
          basisOf(measure, facts),
        ]),
    },
    ...(isSponsorShown ? [] : [quiet(SPONSOR_LEFT_OUT)]),
    quiet(
      `Each score runs from 0 to 100, and higher is a better fit with the portfolio on ${fmtDate(facts.asOf)}. A draft set of measures, not a recommendation.`,
    ),
  ];
}

/** What stands behind the shares of a split: the policy, or the reason for another one. */
function splitWords({ split, zone }: PaperFacts): string[] {
  const version = split.versions.find((v) => v.state === 'Approved' || v.state === 'Sent');
  if (version === undefined) return [];
  const { decidedBy, decidedAt, preparedBy, preparedAt } = version;
  const on = (moment: string): string => fmtDate(dayIn(moment, zone));
  const by =
    version.state === 'Sent'
      ? `Sent for approval by ${preparedBy.name} on ${on(preparedAt)}, and not approved yet.`
      : decidedBy === null
        ? `Set by ${preparedBy.name} on ${on(preparedAt)}, as the policy gives it.`
        : `Approved by ${decidedBy.name} on ${on(decidedAt ?? preparedAt)}.`;
  return [
    by,
    version.followsPolicy
      ? roundingWords(split.policy)
      : `Not what the policy gives: ${version.reason ?? GAP}.`,
  ];
}

function shareBlocks(facts: PaperFacts): PaperBlock[] {
  const { deal, split } = facts;
  const version = split.versions.find((v) => v.state === 'Approved' || v.state === 'Sent');
  if (version === undefined)
    return split.vehicles.length === 0
      ? [quiet('No vehicle is on the deal yet.')]
      : [
          {
            kind: 'table',
            columns: [
              { label: 'Vehicle', width: 6 },
              { label: 'Asked for', width: 3, align: 'right' },
            ],
            rows: split.vehicles.map((v) => [v.name, amountOf(v.asked, deal.currency)]),
          },
          quiet('The deal has not been shared out between them yet.'),
        ];
  return [
    {
      kind: 'table',
      columns: [
        { label: 'Vehicle', width: 5 },
        { label: 'Asked for', width: 3, align: 'right' },
        { label: 'The policy gives', width: 3, align: 'right' },
        { label: 'Share', width: 3, align: 'right' },
      ],
      rows: [
        ...version.lines.map((line) => [
          line.vehicle.name,
          amountOf(line.asked, deal.currency),
          amountOf(line.proposed, deal.currency),
          amountOf(line.amount, deal.currency),
        ]),
        ['Together', '', '', amountOf(version.amount, deal.currency)],
      ],
    },
    ...splitWords(facts).map(quiet),
  ];
}

function conflictBlocks({ conflict, zone }: PaperFacts): PaperBlock[] {
  if (conflict === null) return [quiet('Nobody has said yet whether there is a conflict.')];
  const by = `${conflict.checkedBy.name}, ${fmtDate(dayIn(conflict.checkedAt, zone))}`;
  const words = {
    none: 'No conflict.',
    cleared_with_conditions: `Cleared with conditions: ${conflict.conditions ?? GAP}`,
    not_cleared: `Not cleared: ${conflict.note ?? GAP}`,
  }[conflict.result];
  return [{ kind: 'text', text: words }, quiet(by)];
}

const STATUS: Record<DiligenceTask['status'], string> = {
  open: 'Open',
  done: 'Done',
  waived: 'Waived',
};

/** The conditions of a decision; which decision that is, where the paper is not about it alone. */
export function conditionBlocks(
  conditions: readonly ConditionLine[],
  made: DecisionMade | null = null,
): PaperBlock[] {
  const when =
    made === null
      ? null
      : `when the committee ${made.decision} the deal on ${fmtDate(made.decisionDate)}`;
  if (conditions.length === 0)
    return [
      quiet(
        when === null
          ? 'The committee has set no condition on this deal.'
          : `No condition was set ${when}.`,
      ),
    ];
  return [
    {
      kind: 'table',
      columns: [
        { label: 'Condition', width: 6 },
        { label: 'Who sees to it', width: 3 },
        { label: 'By', width: 2 },
        { label: 'Stands', width: 2 },
      ],
      rows: conditions.map((line) => [
        line.text,
        line.owner ?? 'Nobody named',
        line.dueDate === null ? 'No day set' : fmtDate(line.dueDate),
        line.status === null ? 'On record' : STATUS[line.status],
      ]),
    },
    ...(when === null ? [] : [quiet(`Set ${when}.`)]),
  ];
}

/** What our positions with a sponsor come to together, and over how many where some lack a figure. */
export function pooledWords({ grossMoic, coverage }: PooledMetrics): string {
  if (grossMoic !== null) return `Together they come to ${fmtMoic(grossMoic)} gross.`;
  const over = coverage?.multiplesOver ?? null;
  const moicOfThose = over?.grossMoic ?? null;
  const isConverted = (coverage?.withoutRate ?? 0) + (coverage?.withoutDay ?? 0) > 0;
  if (over === null || moicOfThose === null)
    return `What they come to together cannot be worked out yet: ${
      isConverted ? 'values, payments or exchange rates' : 'values or payments'
    } are missing.`;
  return `The ${over.count} with a value and every payment on record${
    isConverted ? ', and the exchange rates they need,' : ''
  } come to ${fmtMoic(moicOfThose)} gross.`;
}

function positionBlocks({ deal, memory, bookCurrency }: PaperFacts): PaperBlock[] {
  if (memory.positions.length === 0)
    return [quiet(`We hold and held nothing with ${sponsorOf(deal)}.`)];
  const figure = (
    p: InvestmentFigures,
    name: 'paid_in' | 'value',
    amount: string | null,
  ): string => (waitsForARate(p, name) ? NO_RATE : amountOf(amount, bookCurrency));
  return [
    {
      kind: 'table',
      columns: [
        { label: 'Company', width: 4 },
        { label: 'Vehicle', width: 4 },
        { label: 'Since', width: 2 },
        { label: 'Paid in', width: 3, align: 'right' },
        { label: 'Value', width: 3, align: 'right' },
        { label: 'Gross MOIC', width: 2, align: 'right' },
      ],
      rows: memory.positions.map((p) => [
        p.companyName,
        p.vehicleName,
        p.entryDateKnown ? fmtDate(p.entryDate) : GAP,
        figure(p, 'paid_in', p.invested),
        p.isActive
          ? figure(p, 'value', p.nav)
          : p.exitDate === null
            ? 'Sold'
            : `Sold ${fmtDate(p.exitDate)}`,
        p.grossMoic === null ? 'None yet' : fmtMoic(p.grossMoic),
      ]),
    },
    quiet(pooledWords(memory.metrics)),
    ...(memory.positions.some(({ converted }) => converted !== undefined)
      ? [
          quiet(
            `What is kept in another currency is put into ${bookCurrency} at the exchange rates on record.`,
          ),
        ]
      : []),
  ];
}

/** Why a deal was passed, or on what conditions it was taken. */
function whyOf(deal: EarlierDeal, labels: PaperFacts['labels']): string {
  if (deal.answer === 'open') return 'Still open';
  if (deal.answer === 'taken')
    return deal.conditions.length === 0 ? '' : `On conditions: ${deal.conditions.join('; ')}`;
  const reason = deal.passReasonCode === null ? GAP : labelOf(labels, deal.passReasonCode);
  return deal.passNote === null ? reason : `${reason}: ${deal.passNote}`;
}

function earlierDealBlocks({ deal, memory, labels }: PaperFacts): PaperBlock[] {
  if (memory.deals.length === 0)
    return [quiet(`No other deal of ${sponsorOf(deal)} or into the same name is on record.`)];
  return [
    {
      kind: 'table',
      columns: [
        { label: 'Deal', width: 4 },
        { label: 'Received', width: 2 },
        { label: 'Answer', width: 2 },
        { label: 'On', width: 2 },
        { label: 'Why, or on what conditions', width: 5 },
      ],
      rows: memory.deals.map((d) => [
        d.name,
        fmtDate(d.receivedDate),
        ANSWER_WORDS[d.answer],
        d.answer === 'open' ? '' : dayOf(d.answeredOn),
        whyOf(d, labels),
      ]),
    },
  ];
}

/** Who decided on the fund before, and what they asked to see, where somebody wrote it down. */
function lastTimeBlocks({ name, decidedBy, wantedToSee }: EarlierFund): PaperBlock[] {
  return [
    ...(decidedBy === null ? [] : [quiet(`${name} was decided by ${decidedBy}.`)]),
    ...(wantedToSee === null
      ? []
      : [quiet(`Before the next one we wanted to see: ${wantedToSee}`)]),
  ];
}

function earlierFundBlocks({ earlierFunds, deal }: PaperFacts): PaperBlock[] {
  if (earlierFunds === null || earlierFunds.funds.length === 0)
    return [quiet(`No earlier fund of ${sponsorOf(deal)} is on record.`)];
  const { funds } = earlierFunds;
  const previous = funds.find((f) => f.isPrevious);
  return [
    {
      kind: 'table',
      columns: [
        { label: 'Fund', width: 5 },
        { label: 'Vintage', width: 2, align: 'right' },
        { label: 'We committed', width: 3, align: 'right' },
        { label: 'We paid in', width: 3, align: 'right' },
        { label: 'TVPI', width: 2, align: 'right' },
      ],
      rows: funds.flatMap((fund) => {
        const vintage = fund.vintage === null ? GAP : String(fund.vintage);
        return fund.commitments.length === 0
          ? [[fund.name, vintage, 'Nothing', '', '']]
          : fund.commitments.map((c) => [
              `${fund.name}, ${c.vehicleName}`,
              vintage,
              amountOf(c.amount, c.currency),
              amountOf(c.called, c.currency),
              c.tvpi === null ? 'None yet' : fmtMoic(c.tvpi),
            ]);
      }),
    },
    ...(previous === undefined ? [] : lastTimeBlocks(previous)),
  ];
}

const SECTIONS: Record<
  PaperSectionKey,
  { heading: string; blocks: (facts: PaperFacts) => PaperBlock[] }
> = {
  deal: { heading: 'The deal', blocks: dealBlocks },
  terms: { heading: 'What we are offered', blocks: termBlocks },
  fit: { heading: 'How it fits the portfolio', blocks: fitBlocks },
  shares: { heading: 'Shares between our vehicles', blocks: shareBlocks },
  conflict: { heading: 'Is there a conflict?', blocks: conflictBlocks },
  conditions: {
    heading: 'Conditions of the committee',
    blocks: ({ conditions, decision }) => conditionBlocks(conditions, decision),
  },
  positions: { heading: 'What we hold with this sponsor', blocks: positionBlocks },
  earlier_deals: { heading: 'Earlier deals', blocks: earlierDealBlocks },
  earlier_funds: { heading: 'Earlier funds of this sponsor', blocks: earlierFundBlocks },
};

/** Our positions with the sponsor: the table of them, and what the fit counts of them. */
const heldWithSponsor = ({ memory }: PaperFacts): PaperName[] =>
  memory.positions.map(({ id }) => ({ entity: 'investment', id }));

/** The records a section names beside the deal itself and its sponsor. */
const NAMES: Partial<Record<PaperSectionKey, (facts: PaperFacts) => PaperName[]>> = {
  fit: heldWithSponsor,
  positions: heldWithSponsor,
  earlier_deals: ({ memory }) => memory.deals.map(({ id }) => ({ entity: 'opportunity', id })),
  earlier_funds: ({ earlierFunds }) =>
    (earlierFunds?.funds ?? [])
      .flatMap((fund) => fund.commitments)
      .flatMap(({ positionId }) =>
        positionId === null ? [] : [{ entity: 'investment', id: positionId }],
      ),
};

/** Everything a paper of these sections names beside its deal, each once. */
export function namedIn(sections: readonly string[], facts: PaperFacts): PaperName[] {
  const names: PaperName[] = facts.isSponsorShown
    ? [{ entity: 'sponsor', id: facts.deal.sponsorId }]
    : [];
  for (const key of sections) if (isPaperSection(key)) names.push(...(NAMES[key]?.(facts) ?? []));
  return [...new Map(names.map((name) => [`${name.entity}|${name.id}`, name])).values()];
}

/** One section of a paper from the record; null for the earlier funds of a deal into a company. */
export function recordSection(
  key: PaperSectionKey,
  facts: PaperFacts,
): { heading: string; blocks: PaperBlock[] } | null {
  if (key === 'earlier_funds' && facts.earlierFunds === null) return null;
  const { heading, blocks } = SECTIONS[key];
  const isLeftOut = !facts.isSponsorShown && (key === 'positions' || key === 'earlier_funds');
  return { heading, blocks: isLeftOut ? [quiet(SPONSOR_LEFT_OUT)] : blocks(facts) };
}
