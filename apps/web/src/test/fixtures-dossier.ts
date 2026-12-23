import type {
  ClosingMonth,
  ComingBackList,
  Committee,
  ConflictCheck,
  ConflictMatch,
  DealDossier,
  DealPapers,
  DecisionList,
  DecisionRow,
  EarlierDeal,
  IcTallyAnswer,
  IcVote,
  OfferLog,
  OfferRow,
  PaperPart,
  PeopleList,
  SplitVersion,
} from '@pb/contracts';
import { ID, pooledFixture } from './fixtures.js';
import { OPP_ID, PIPE_ID } from './fixtures-pipeline.js';
import { USER_ID, vehicleListFixture } from './fixtures-valuations.js';

/*
 * What stands beside a deal, and what all the deals say together, as the API answers it (docs/04
 * M5, decision 0041 D33). Every name is made up.
 */

export const DEAL_PATHS = {
  dossier: (id: string): string => `/api/v1/opportunities/${id}/dossier`,
  followUps: (id: string): string => `/api/v1/opportunities/${id}/follow-ups`,
  conflictChecks: (id: string): string => `/api/v1/opportunities/${id}/conflict-checks`,
  votes: (id: string): string => `/api/v1/opportunities/${id}/votes`,
  splits: (id: string): string => `/api/v1/opportunities/${id}/splits`,
  splitCommands: (id: string, splitId: string): string =>
    `/api/v1/opportunities/${id}/splits/${splitId}/commands`,
  backgroundChecks: (id: string): string => `/api/v1/opportunities/${id}/background-checks`,
  backgroundCommands: (id: string, checkId: string): string =>
    `/api/v1/opportunities/${id}/background-checks/${checkId}/commands`,
  paperPart: (id: string, part: string): string =>
    `/api/v1/opportunities/${id}/paper-parts/${part}`,
  papers: (id: string): string => `/api/v1/opportunities/${id}/papers`,
  offers: '/api/v1/deals/offers',
  decisions: '/api/v1/deals/decisions',
  comingBack: '/api/v1/deals/coming-back',
  people: '/api/v1/people',
  committee: '/api/v1/committee',
  closings: '/api/v1/closings',
  confirm: (id: string): string => `/api/v1/closings/${id}/confirmations`,
} as const;

const id = (n: number): string => `00000000-0000-4000-8000-0000000009${String(n).padStart(2, '0')}`;

export const DOSSIER_ID = {
  followUp: id(1),
  check: id(2),
  vote: id(3),
  split: id(4),
  background: id(5),
  paper: id(6),
  earlier: id(7),
  decision: id(8),
  pass: id(9),
  fund: id(10),
  nextDeal: id(11),
  restricted: id(12),
} as const;

const LEAD = { id: USER_ID.deal, name: 'Blake Mbeki' };
const OPS = { id: USER_ID.ops, name: 'Rowan Castellanos' };
const HEAD = { id: USER_ID.approver, name: 'Harper Lindqvist' };
export const PEOPLE = { LEAD, OPS, HEAD } as const;

const SPONSOR = { id: ID.sponsor1, name: 'Kelpwood Capital Partners' };

export const peopleFixture = (): PeopleList => ({ items: [LEAD, HEAD, OPS] });

export function committeeFixture(overrides: Partial<Committee> = {}): Committee {
  return {
    members: [LEAD, HEAD, OPS],
    quorum: 2,
    setBy: HEAD,
    setAt: '2025-01-15T09:00:00Z',
    quorumAbove: '0.5',
    ...overrides,
  };
}

export const NO_COMMITTEE: Committee = {
  members: [],
  quorum: 0,
  setBy: null,
  setAt: null,
  quorumAbove: '0.5',
};

export function earlierDealFixture(overrides: Partial<EarlierDeal> = {}): EarlierDeal {
  return {
    id: OPP_ID.passed,
    name: 'Project Dusk',
    companyName: 'Dusk Foods',
    sponsor: SPONSOR,
    dealType: 'deal_type.co_invest_equity',
    sharedBy: ['sponsor'],
    receivedDate: '2024-10-01',
    stage: 'Passed',
    answer: 'passed',
    answeredOn: '2024-11-18',
    passReasonCode: 'pass_reason.valuation',
    passNote: 'Asked for more than we would pay',
    conditions: [],
    followUp: null,
    ...overrides,
  };
}

export function matchFixture(overrides: Partial<ConflictMatch> = {}): ConflictMatch {
  return {
    entity: 'investment',
    entityId: ID.inv1,
    name: 'Dune Logistics Holdings',
    where: 'Held by Beach Co-Invest Fund I',
    on: null,
    matched: 'company',
    by: 'record',
    recordId: ID.inv1,
    ...overrides,
  };
}

export function checkFixture(overrides: Partial<ConflictCheck> = {}): ConflictCheck {
  return {
    id: DOSSIER_ID.check,
    result: 'none',
    conditions: null,
    note: null,
    checkedBy: HEAD,
    checkedAt: '2025-06-02T10:00:00Z',
    matches: [],
    ...overrides,
  };
}

export function voteFixture(overrides: Partial<IcVote> = {}): IcVote {
  return {
    id: DOSSIER_ID.vote,
    member: HEAD,
    vote: 'for',
    comment: 'A fair price for the growth',
    votedAt: '2025-06-10T10:00:00Z',
    paperVersion: 1,
    counts: true,
    ...overrides,
  };
}

export function tallyFixture(overrides: Partial<IcTallyAnswer> = {}): IcTallyAnswer {
  return {
    quorum: 2,
    members: 3,
    for: 1,
    against: 0,
    abstain: 0,
    aside: 0,
    waiting: [LEAD, OPS],
    carries: null,
    says: '1 of 3 members voted and 2 are needed',
    ...overrides,
  };
}

export function splitVersionFixture(overrides: Partial<SplitVersion> = {}): SplitVersion {
  const [first, second] = vehicleListFixture().items;
  return {
    id: DOSSIER_ID.split,
    version: 1,
    state: 'Sent',
    amount: '20000000.00',
    basis: 'asked',
    followsPolicy: false,
    reason: 'The second vehicle is nearly invested',
    lines: [
      {
        vehicle: { id: first!.id, name: first!.name },
        asked: '15000000.00',
        capitalLeft: null,
        proposed: '15000000.00',
        amount: '16000000.00',
      },
      {
        vehicle: { id: second!.id, name: second!.name },
        asked: '5000000.00',
        capitalLeft: null,
        proposed: '5000000.00',
        amount: '4000000.00',
      },
    ],
    preparedBy: LEAD,
    preparedAt: '2025-06-11T10:00:00Z',
    decidedBy: null,
    decidedAt: null,
    decisionNote: null,
    ...overrides,
  };
}

export function paperPartFixture(overrides: Partial<PaperPart> = {}): PaperPart {
  return {
    part: 'recommendation',
    title: 'What we recommend',
    help: 'Say what the committee is asked to decide, and why.',
    papers: ['committee'],
    words: null,
    writtenBy: null,
    writtenAt: null,
    rowVersion: null,
    ...overrides,
  };
}

const papersFixture = (): DealPapers => ({
  parts: [
    paperPartFixture(),
    paperPartFixture({
      part: 'first_view',
      title: 'Our first view',
      help: 'Say in a few lines what we think of it so far.',
      papers: ['first_look'],
      words: 'A steady business at a fair price.',
      writtenBy: LEAD,
      writtenAt: '2025-06-01T09:00:00Z',
      rowVersion: 2,
    }),
  ],
  versions: [],
});

/** A live deal nothing has been said of yet: no committee, no look for a conflict, no split. */
export function dossierFixture(overrides: Partial<DealDossier> = {}): DealDossier {
  return {
    opportunityId: OPP_ID.diligence,
    dealName: 'Project Cove',
    asOf: '2025-06-30',
    offer: {
      strategy: null,
      roundSize: null,
      offeredAmount: null,
      offeredFee: null,
      offeredCarry: null,
      offeredCostShare: null,
      termsFrom: null,
      sources: [],
    },
    askedAmount: null,
    receivedAmount: null,
    followUps: [],
    memory: { deals: [], positions: [], metrics: pooledFixture({ count: 0 }) },
    earlierFunds: null,
    conflicts: { isRequired: true, matches: [], readsRestrictedNames: false, checks: [] },
    committee: NO_COMMITTEE,
    votes: { mayVote: false, votes: [], tally: null },
    split: {
      policy: { order: ['capital_left', 'asked'], roundTo: '1000.00' },
      amount: '15000000.00',
      amountFrom: 'target',
      vehicles: [],
      versions: [],
    },
    background: { isRequired: true, subjects: [], checks: [] },
    papers: papersFixture(),
    ...overrides,
  };
}

export function offerRowFixture(overrides: Partial<OfferRow> = {}): OfferRow {
  return {
    opportunityId: OPP_ID.passed,
    name: 'Project Dusk',
    companyName: 'Dusk Foods',
    sponsor: SPONSOR,
    dealType: 'deal_type.co_invest_equity',
    offeredOn: '2024-10-01',
    answer: 'passed',
    answeredOn: '2024-11-18',
    days: 48,
    passReasonCode: 'pass_reason.valuation',
    passNote: 'Asked for more than we would pay',
    currency: 'USD',
    offered: '12000000.00',
    asked: null,
    received: null,
    clients: [],
    hasOtherClients: false,
    followUp: {
      id: DOSSIER_ID.followUp,
      knownOn: '2025-04-01',
      what: 'Sold two years later at three times the cost',
      source: 'Trade press',
      recordedBy: LEAD,
    },
    ...overrides,
  };
}

export function offerLogFixture(): OfferLog {
  const summary = {
    offers: 3,
    open: 1,
    taken: 1,
    passed: 1,
    // One of the two answers has no day on record.
    medianDays: 48,
    daysKnown: 1,
    amounts: [{ currency: 'USD', asked: '20000000.00', received: '18000000.00' }],
    takenWithoutAmount: 0,
  };
  return {
    total: summary,
    sponsors: [{ sponsor: SPONSOR, summary }],
    items: [
      offerRowFixture({
        opportunityId: OPP_ID.diligence,
        name: 'Project Dune',
        companyName: 'Dune Logistics Holdings',
        offeredOn: '2025-03-10',
        answer: 'open',
        answeredOn: null,
        days: null,
        passReasonCode: null,
        passNote: null,
        offered: null,
        followUp: null,
      }),
      offerRowFixture(),
      offerRowFixture({
        opportunityId: OPP_ID.closed,
        name: 'Project Reef',
        companyName: 'Reef Software',
        offeredOn: '2024-02-01',
        answer: 'taken',
        answeredOn: null,
        days: null,
        passReasonCode: null,
        passNote: null,
        asked: '20000000.00',
        received: '18000000.00',
        clients: [{ id: ID.vehicle1, name: 'Example Pension Reserve' }],
        hasOtherClients: true,
        followUp: null,
      }),
    ],
  };
}

export function decisionRowFixture(overrides: Partial<DecisionRow> = {}): DecisionRow {
  return {
    id: DOSSIER_ID.decision,
    opportunityId: OPP_ID.closing,
    dealName: 'Project Cove',
    companyName: 'Cove Health Partners',
    sponsor: SPONSOR,
    dealType: 'deal_type.co_invest_equity',
    decision: 'approved',
    decidedOn: '2025-05-20',
    recordedOn: null,
    by: HEAD,
    amount: '20000000.00',
    currency: 'USD',
    conditions: ['Legal review finished before signing'],
    passReasonCode: null,
    note: null,
    votes: { for: 2, against: 1, abstain: 0, aside: 0 },
    ...overrides,
  };
}

export const passedDecisionFixture = (overrides: Partial<DecisionRow> = {}): DecisionRow =>
  decisionRowFixture({
    id: DOSSIER_ID.pass,
    opportunityId: OPP_ID.passed,
    dealName: 'Project Dusk',
    companyName: 'Dusk Foods',
    decision: 'passed',
    decidedOn: '2024-11-18',
    by: LEAD,
    amount: null,
    conditions: [],
    passReasonCode: 'pass_reason.valuation',
    note: 'Asked for more than we would pay',
    votes: null,
    ...overrides,
  });

export function decisionListFixture(
  items: DecisionRow[] = [decisionRowFixture(), passedDecisionFixture()],
  overrides: Partial<DecisionList> = {},
): DecisionList {
  return {
    items,
    nextCursor: null,
    found: items.length,
    total: 2,
    sponsors: [SPONSOR],
    passReasons: ['pass_reason.valuation'],
    ...overrides,
  };
}

export function comingBackFixture(overrides: Partial<ComingBackList> = {}): ComingBackList {
  return {
    asOf: '2025-06-30',
    soonMonths: 12,
    items: [
      {
        fund: { id: DOSSIER_ID.fund, name: 'Example Growth Partners III' },
        vintage: 2021,
        sponsor: SPONSOR,
        ourCommitment: '25000000.00',
        currency: 'USD',
        nextRaiseOn: '2025-10-01',
        investedShare: '0.72',
        investedAsOf: '2025-03-31',
        decidedBy: 'Harper Lindqvist',
        wantedToSee: 'A second exit before we commit again',
        when: 'soon',
        lastDecision: {
          opportunityId: OPP_ID.closed,
          dealName: 'Example Growth Partners III commitment',
          answer: 'taken',
          decidedOn: '2021-05-04',
          recordedBy: HEAD,
          conditions: ['A seat on the advisory committee'],
          passReasonCode: null,
        },
        nextDeal: { id: DOSSIER_ID.nextDeal, name: 'Example Growth Partners IV' },
      },
      {
        fund: { id: PIPE_ID.sponsorFund, name: 'Kelpwood Fund I' },
        vintage: null,
        sponsor: SPONSOR,
        ourCommitment: null,
        currency: 'USD',
        nextRaiseOn: null,
        investedShare: null,
        investedAsOf: null,
        decidedBy: null,
        wantedToSee: null,
        when: 'unknown',
        lastDecision: null,
        nextDeal: null,
      },
    ],
    ...overrides,
  };
}

export function closingMonthFixture(overrides: Partial<ClosingMonth> = {}): ClosingMonth {
  return {
    month: '2025-06',
    items: [
      {
        closingId: PIPE_ID.closing,
        opportunityId: OPP_ID.closing,
        dealName: 'Project Cove',
        companyName: 'Cove Health Partners',
        sponsor: SPONSOR,
        closeDate: '2025-06-20',
        commitmentAmount: '20000000.00',
        currency: 'USD',
        state: 'OpsConfirmed',
        vehicles: ['Beach Co-Invest Fund I'],
        confirmed: null,
      },
    ],
    months: [
      { month: '2025-06', closings: 1, open: 1 },
      { month: '2025-03', closings: 2, open: 0 },
    ],
    ...overrides,
  };
}
