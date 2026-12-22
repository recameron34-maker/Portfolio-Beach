import type { WeeklyIssueContentV1, WeeklyIssueContentV2 } from '../weekly.js';
import { weeklyIrrFootnotes } from '../weekly-file.js';
import type { IssueLock, WeeklyFileReport, WeeklyFileReportV2 } from '../weekly-file.js';

/*
 * Hand-built contents of a weekly issue for the file tests (decision 0031, D8 and D29), with
 * fictional names: two of content version 1, and the same two at version 2 with the pipeline
 * section and the schedule of investments. Every figure is a decimal string as an issue stores
 * it. The report carries the name of the person it was prepared for, which no template prints:
 * the tests look for it in every part of the file.
 */

/** A marker no part of a file may hold: the person the live page was prepared for. */
export const PREPARED_FOR = 'Marker Person Quillfeather';

type Report = WeeklyFileReport & { preparedFor: string };
type ReportV2 = WeeklyFileReportV2 & { preparedFor: string };
export type FixtureContentV1 = WeeklyIssueContentV1<Report>;
export type FixtureContentV2 = WeeklyIssueContentV2<ReportV2>;
export type FixtureContent = FixtureContentV1 | FixtureContentV2;

const FUND_ONE = 'Harbor Co-Invest Fund I';
const FUND_TWO = 'Harbor Continuation Fund II';
/** The commitment the changed fixture's fund notice is read through. */
const FUND_COMMITMENT = '50000000-0000-4000-8000-0000000000c4';
const CLASSIFICATION = {
  code: 'classification' as const,
  text: 'Highly Confidential: internal report, prepared for the investment team.',
};

/**
 * The fixed fixture: three positions held and one a notice names, a mover with no prior mark, a
 * mark carried from the quarter before, and a notice not yet settled.
 */
export const FIXED_ISSUE: FixtureContentV1 = {
  contentVersion: 1,
  lines: [
    { ref: 'INV-0101', companyName: 'Alder Lane Foods', vehicleName: FUND_ONE, held: true },
    { ref: 'INV-0102', companyName: 'Brightwater Logistics', vehicleName: FUND_ONE, held: true },
    { ref: 'INV-0103', companyName: 'Cinder Peak Software', vehicleName: FUND_TWO, held: true },
    { ref: 'INV-0104', companyName: 'Dunmore Health', vehicleName: FUND_TWO, held: false },
  ],
  commitments: [],
  notes: [CLASSIFICATION],
  words: { irrNotMeaningful: 'NM' },
  report: {
    asOf: '2025-07-11',
    periodEnd: '2025-06-30',
    preparedFor: PREPARED_FOR,
    calcVersion: 'calc-fixture-1',
    summary: {
      activeInvestments: 3,
      invested: '30000000.00',
      distributions: '4500000.00',
      nav: '36750000.00',
      dpi: '0.15',
      rvpi: '1.225',
      tvpi: '1.375',
      grossMoic: '1.375',
      grossIrr: '0.1423000001',
      irrFlag: null,
    },
    byVehicle: [
      {
        vehicleName: FUND_ONE,
        count: 2,
        invested: '18000000.00',
        distributions: '4500000.00',
        nav: '21250000.00',
        grossMoic: '1.4305555556',
      },
      {
        vehicleName: FUND_TWO,
        count: 1,
        invested: '12000000.00',
        distributions: null,
        nav: '15500000.00',
        grossMoic: '1.2916666667',
      },
    ],
    movers: [
      {
        investmentNumber: 'INV-0101',
        companyName: 'Alder Lane Foods',
        periodEnd: '2025-06-30',
        priorFairValue: '9000000.00',
        fairValue: '10350000.00',
        changePct: '0.15',
      },
      {
        investmentNumber: 'INV-0102',
        companyName: 'Brightwater Logistics',
        periodEnd: '2025-03-31',
        priorFairValue: '12000000.00',
        fairValue: '10900000.00',
        changePct: '-0.0916666667',
      },
      {
        investmentNumber: 'INV-0103',
        companyName: 'Cinder Peak Software',
        periodEnd: '2025-06-30',
        priorFairValue: null,
        fairValue: '15500000.00',
        changePct: null,
      },
    ],
    staleValuations: [
      {
        investmentNumber: 'INV-0102',
        companyName: 'Brightwater Logistics',
        latestLockedPeriodEnd: '2025-03-31',
        footnote:
          'Carried at the latest Locked valuation of 2025-03-31; no Locked mark for 2025-06-30.',
      },
    ],
    capitalActivity: [
      {
        noticeType: 'capital_call',
        state: 'Reviewed',
        vehicleName: FUND_ONE,
        investmentNumber: 'INV-0101',
        companyName: 'Alder Lane Foods',
        commitmentId: null,
        sponsorFundName: null,
        issueDate: '2025-07-01',
        dueDate: '2025-07-15',
        amount: '750000.00',
        currency: 'USD',
        settledAmount: null,
      },
      {
        noticeType: 'distribution',
        state: 'Reconciled',
        vehicleName: FUND_TWO,
        investmentNumber: 'INV-0104',
        companyName: 'Dunmore Health',
        commitmentId: null,
        sponsorFundName: null,
        issueDate: '2025-06-20',
        dueDate: '2025-06-27',
        amount: '1250000.00',
        currency: 'USD',
        settledAmount: '1250000.00',
      },
    ],
    commentary: {
      paragraphs: [
        'The portfolio holds 3 active investments with $30.0M invested and a NAV of $36.8M.',
        'The largest move of the quarter is Alder Lane Foods (INV-0101), up 15.0%.',
      ],
    },
    footnotes: ['Brightwater Logistics is carried at its mark of the quarter before.'],
  },
};

export const FIXED_ISSUE_LOCK: IssueLock = {
  version: 1,
  contentHash: '3b1f6c0a9d2e4f5a7b8c9d0e1f2a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c',
  // Versions 1 to 3 print the day alone, so their bytes are the ones made from the day before
  // the lock held the time; version 4 prints the time, to the second.
  issuedAt: '2025-07-11T14:05:09.000Z',
  positionsOnRecord: 4,
};

/**
 * The changed fixture: other figures everywhere, a row added to and a row removed from each
 * table, a table with no row at all, a pooled IRR that is flagged and so never printed, and a
 * notice for a fund commitment, which names no position.
 */
export const CHANGED_ISSUE: FixtureContentV1 = {
  contentVersion: 1,
  lines: [
    { ref: 'INV-0101', companyName: 'Alder Lane Foods', vehicleName: FUND_ONE, held: true },
    { ref: 'INV-0103', companyName: 'Cinder Peak Software', vehicleName: FUND_TWO, held: true },
    { ref: 'INV-0105', companyName: 'Eastgate Packaging', vehicleName: FUND_TWO, held: true },
    { ref: 'INV-0106', companyName: 'Fernhill Education', vehicleName: FUND_ONE, held: true },
    { ref: 'INV-0107', companyName: 'Greyfriars Marine', vehicleName: FUND_ONE, held: false },
  ],
  commitments: [FUND_COMMITMENT],
  notes: [CLASSIFICATION],
  words: { irrNotMeaningful: 'NM' },
  report: {
    asOf: '2025-10-10',
    periodEnd: '2025-09-30',
    preparedFor: PREPARED_FOR,
    calcVersion: 'calc-fixture-1',
    summary: {
      activeInvestments: 4,
      invested: '41250000.50',
      distributions: null,
      nav: '50125000.25',
      dpi: null,
      rvpi: '1.2151515206',
      tvpi: null,
      grossMoic: null,
      grossIrr: '0.91',
      irrFlag: 'short_period',
    },
    byVehicle: [
      {
        vehicleName: FUND_TWO,
        count: 2,
        invested: '23250000.50',
        distributions: '100.01',
        nav: '28125000.25',
        grossMoic: '1.2096817419',
      },
      {
        vehicleName: 'Harbor Primary Fund III',
        count: 0,
        invested: null,
        distributions: null,
        nav: null,
        grossMoic: null,
      },
      {
        vehicleName: FUND_ONE,
        count: 2,
        invested: '18000000.00',
        distributions: '0.00',
        nav: '22000000.00',
        grossMoic: '1.2222222222',
      },
    ],
    movers: [
      {
        investmentNumber: 'INV-0105',
        companyName: 'Eastgate Packaging',
        periodEnd: '2025-09-30',
        priorFairValue: '8000000.00',
        fairValue: '12625000.25',
        changePct: '0.5781250313',
      },
      {
        investmentNumber: 'INV-0101',
        companyName: 'Alder Lane Foods',
        periodEnd: '2025-09-30',
        priorFairValue: '10350000.00',
        fairValue: '10000000.00',
        changePct: '-0.0338164251',
      },
    ],
    staleValuations: [
      {
        investmentNumber: 'INV-0106',
        companyName: 'Fernhill Education',
        latestLockedPeriodEnd: null,
        footnote: 'No Locked valuation on record; NAV is not calculable this quarter.',
      },
      {
        investmentNumber: 'INV-0103',
        companyName: 'Cinder Peak Software',
        latestLockedPeriodEnd: '2025-06-30',
        footnote:
          'Carried at the latest Locked valuation of 2025-06-30; no Locked mark for 2025-09-30.',
      },
    ],
    capitalActivity: [
      {
        noticeType: 'distribution',
        state: 'Received',
        vehicleName: FUND_ONE,
        investmentNumber: 'INV-0107',
        companyName: 'Greyfriars Marine',
        commitmentId: null,
        sponsorFundName: null,
        issueDate: '2025-10-02',
        dueDate: '2025-10-16',
        amount: '310000.75',
        currency: 'USD',
        settledAmount: '10000.75',
      },
      {
        noticeType: 'capital_call',
        state: 'Reviewed',
        vehicleName: 'Harbor Primary Fund III',
        investmentNumber: null,
        companyName: null,
        commitmentId: FUND_COMMITMENT,
        sponsorFundName: 'Juniper Growth Partners IV',
        issueDate: '2025-10-06',
        dueDate: '2025-10-20',
        amount: '2000000.00',
        currency: 'USD',
        settledAmount: null,
      },
      {
        noticeType: 'capital_call',
        state: 'Reconciled',
        vehicleName: FUND_TWO,
        investmentNumber: 'INV-0105',
        companyName: 'Eastgate Packaging',
        commitmentId: null,
        sponsorFundName: null,
        issueDate: '2025-09-18',
        dueDate: '2025-09-30',
        amount: '500000.00',
        currency: 'USD',
        settledAmount: '500000.00',
      },
    ],
    commentary: {
      paragraphs: [
        'The portfolio holds 4 active investments with $41.3M invested and a NAV of $50.1M.',
        'The pooled gross IRR is not shown: the cash flows cover less than one year.',
        'The largest move of the quarter is Eastgate Packaging (INV-0105), up 57.8%.',
      ],
    },
    footnotes: [],
  },
};

export const CHANGED_ISSUE_LOCK: IssueLock = {
  version: 2,
  contentHash: '9c8b7a6f5e4d3c2b1a0f9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d9c8b',
  issuedAt: '2025-10-10T08:31:42.000Z',
  positionsOnRecord: 6,
};

/* ---- Content version 2: the pipeline section and the schedule of investments ---- */

type Pipeline = ReportV2['pipeline'];
type Schedule = ReportV2['schedule'];

const CO_INVEST = 'Co-investment (equity)';
const SINGLE_ASSET = 'Continuation vehicle (single asset)';
const FUND = 'Fund commitment';

const dealId = (n: number): string => `b0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** The name a deal carries for a sponsor its reader may not read. */
const NOT_VISIBLE = 'Not visible';
const sponsorIds = new Map<string, string>();
/** A fixture sponsor's id, the same for the same name; none for a sponsor not visible. */
function sponsorIdOf(name: string): string | null {
  if (name === NOT_VISIBLE) return null;
  let id = sponsorIds.get(name);
  if (id === undefined) {
    id = `e0000000-0000-4000-8000-${String(sponsorIds.size + 1).padStart(12, '0')}`;
    sponsorIds.set(name, id);
  }
  return id;
}

const stage = (
  name: string,
  count: number,
  totals: readonly (readonly [string, string])[],
  unrecorded: number,
): Pipeline['stages'][number] => ({
  stage: name,
  count,
  totals: totals.map(([currency, total]) => ({ currency, total })),
  unrecorded,
});

/** A live deal: its names, and where it stood on the as-of date against its stage's guide. */
function live(
  n: number,
  [name, companyName, sponsorName, dealTypeLabel]: readonly [string, string, string, string],
  at: { stage: string; target: string | null; currency: string; on: string; days: number },
  guide: number,
): Pipeline['opportunities'][number] {
  return {
    opportunityId: dealId(n),
    name,
    companyName,
    sponsorName,
    sponsorId: sponsorIdOf(sponsorName),
    dealTypeLabel,
    stage: at.stage,
    targetCommitment: at.target,
    currency: at.currency,
    stageEnteredOn: at.on,
    daysInStage: at.days,
    agingDays: guide,
    aging: at.days > guide,
  };
}

/** A deal closed or passed in the days to the as-of date. */
function settled(
  n: number,
  [name, companyName, sponsorName]: readonly [string, string, string],
  move: { from: string | null; to: string; on: string; reason: string | null },
): Pipeline['moves'][number] {
  return {
    opportunityId: dealId(n),
    name,
    companyName,
    sponsorName,
    sponsorId: sponsorIdOf(sponsorName),
    fromStage: move.from,
    toStage: move.to,
    movedOn: move.on,
    passReason: move.reason,
  };
}

/** A position's line: invested, distributions, NAV and gross MOIC, then the gross IRR and its flag. */
const held = (
  investmentNumber: string,
  companyName: string,
  [invested, distributions, nav, grossMoic]: readonly (string | null)[],
  [grossIrr, irrFlag]: readonly [string | null, string | null],
): Schedule[number]['lines'][number] => ({
  investmentNumber,
  companyName,
  invested: invested ?? null,
  distributions: distributions ?? null,
  nav: nav ?? null,
  grossMoic: grossMoic ?? null,
  grossIrr,
  irrFlag,
});

const opportunitiesOf = (pipeline: Pipeline): string[] =>
  [...pipeline.opportunities, ...pipeline.moves].map((d) => d.opportunityId).sort();

const sponsorsOf = (pipeline: Pipeline): string[] =>
  [
    ...new Set(
      [...pipeline.opportunities, ...pipeline.moves].flatMap((d) =>
        d.sponsorId === null ? [] : [d.sponsorId],
      ),
    ),
  ].sort();

/**
 * The fixed pipeline: a stage whose targets are in two currencies, targets not recorded, a stage
 * with no deal, two deals past their stage's guide, a close and a pass with its reason.
 */
const FIXED_PIPELINE: Pipeline = {
  activityDays: 7,
  stages: [
    stage('Sourced', 2, [['USD', '40000000']], 1),
    stage(
      'Screening',
      2,
      [
        ['EUR', '15000000'],
        ['USD', '25000000'],
      ],
      0,
    ),
    stage('Prescreen', 0, [], 0),
    stage('Diligence', 1, [['USD', '30000000']], 0),
    stage('IC', 0, [], 0),
    stage('Approved', 0, [], 0),
    stage('Closing', 1, [], 1),
  ],
  opportunities: [
    live(
      1,
      ['Project Kestrel', 'Kestrel Robotics', 'Harrowgate Capital', CO_INVEST],
      { stage: 'Sourced', target: '40000000.00', currency: 'USD', on: '2025-06-20', days: 21 },
      30,
    ),
    live(
      2,
      ['Project Larkspur', 'Larkspur Dental', 'Silverbirch Partners', SINGLE_ASSET],
      { stage: 'Sourced', target: null, currency: 'USD', on: '2025-07-01', days: 10 },
      30,
    ),
    live(
      3,
      ['Project Moorland', 'Moorland Freight', 'Tidewater Equity', CO_INVEST],
      { stage: 'Screening', target: '15000000.00', currency: 'EUR', on: '2025-06-02', days: 39 },
      30,
    ),
    live(
      4,
      ['Project Nettle', 'Nettle Analytics', 'Harrowgate Capital', FUND],
      { stage: 'Screening', target: '25000000.00', currency: 'USD', on: '2025-07-07', days: 4 },
      30,
    ),
    live(
      5,
      ['Project Oakmere', 'Oakmere Pharma', 'Silverbirch Partners', CO_INVEST],
      { stage: 'Diligence', target: '30000000.00', currency: 'USD', on: '2025-03-13', days: 120 },
      90,
    ),
    live(
      6,
      ['Project Pinecrest', 'Pinecrest Software', 'Tidewater Equity', SINGLE_ASSET],
      { stage: 'Closing', target: null, currency: 'USD', on: '2025-07-01', days: 10 },
      45,
    ),
  ],
  moves: [
    settled(7, ['Project Quarry', 'Quarry Hill Brands', 'Harrowgate Capital'], {
      from: 'Closing',
      to: 'Closed',
      on: '2025-07-08',
      reason: null,
    }),
    settled(8, ['Project Rowan', 'Rowan Clinics', 'Not visible'], {
      from: 'Screening',
      to: 'Passed',
      on: '2025-07-10',
      reason: 'Valuation above our range',
    }),
  ],
};

/** The fixed schedule: it ties to byVehicle, with no distributions on record and two IRR flags. */
const FIXED_SCHEDULE: Schedule = [
  {
    vehicleName: FUND_ONE,
    lines: [
      held(
        'INV-0101',
        'Alder Lane Foods',
        ['10000000.00', '3000000.00', '10350000.00', '1.335'],
        ['0.1834', null],
      ),
      held(
        'INV-0102',
        'Brightwater Logistics',
        ['8000000.00', '1500000.00', '10900000.00', '1.55'],
        ['0.91', 'short_period'],
      ),
    ],
  },
  {
    vehicleName: FUND_TWO,
    lines: [
      held(
        'INV-0103',
        'Cinder Peak Software',
        ['12000000.00', null, '15500000.00', '1.2916666667'],
        [null, 'no_root'],
      ),
    ],
  },
];

/** The fixed fixture at content version 2. */
export const FIXED_ISSUE_V2: FixtureContentV2 = {
  ...FIXED_ISSUE,
  contentVersion: 2,
  opportunities: opportunitiesOf(FIXED_PIPELINE),
  sponsors: sponsorsOf(FIXED_PIPELINE),
  report: { ...FIXED_ISSUE.report, pipeline: FIXED_PIPELINE, schedule: FIXED_SCHEDULE },
};

/**
 * The changed pipeline: other figures, deals added to and removed from both tables, another stage
 * in two currencies, a deal recorded straight as passed, and a pass whose reason is not on record.
 */
const CHANGED_PIPELINE: Pipeline = {
  activityDays: 7,
  stages: [
    stage('Sourced', 1, [['GBP', '12500000.5']], 0),
    stage('Screening', 0, [], 0),
    stage(
      'Prescreen',
      2,
      [
        ['GBP', '35000000'],
        ['USD', '25000000'],
      ],
      0,
    ),
    stage(
      'Diligence',
      2,
      [
        ['EUR', '20000000'],
        ['USD', '35000000'],
      ],
      0,
    ),
    stage('IC', 1, [], 1),
    stage('Approved', 1, [['USD', '18000000']], 0),
    stage('Closing', 0, [], 0),
  ],
  opportunities: [
    live(
      9,
      ['Project Sable', 'Sable Instruments', 'Wrenfield Partners', CO_INVEST],
      { stage: 'Sourced', target: '12500000.50', currency: 'GBP', on: '2025-09-26', days: 14 },
      30,
    ),
    live(
      4,
      ['Project Nettle', 'Nettle Analytics', 'Harrowgate Capital', FUND],
      { stage: 'Prescreen', target: '25000000.00', currency: 'USD', on: '2025-08-01', days: 70 },
      45,
    ),
    live(
      10,
      ['Project Teasel', 'Teasel Water', 'Tidewater Equity', CO_INVEST],
      { stage: 'Prescreen', target: '35000000.00', currency: 'GBP', on: '2025-09-30', days: 10 },
      45,
    ),
    live(
      1,
      ['Project Kestrel', 'Kestrel Robotics', 'Harrowgate Capital', CO_INVEST],
      { stage: 'Diligence', target: '35000000.00', currency: 'USD', on: '2025-09-01', days: 39 },
      90,
    ),
    live(
      3,
      ['Project Moorland', 'Moorland Freight', 'Tidewater Equity', CO_INVEST],
      { stage: 'Diligence', target: '20000000.00', currency: 'EUR', on: '2025-07-20', days: 82 },
      90,
    ),
    live(
      2,
      ['Project Larkspur', 'Larkspur Dental', 'Silverbirch Partners', SINGLE_ASSET],
      { stage: 'IC', target: null, currency: 'USD', on: '2025-09-15', days: 25 },
      14,
    ),
    live(
      11,
      ['Project Umber', 'Umber Textiles', 'Wrenfield Partners', SINGLE_ASSET],
      { stage: 'Approved', target: '18000000.00', currency: 'USD', on: '2025-10-03', days: 7 },
      30,
    ),
  ],
  moves: [
    settled(6, ['Project Pinecrest', 'Pinecrest Software', 'Tidewater Equity'], {
      from: 'Closing',
      to: 'Closed',
      on: '2025-10-06',
      reason: null,
    }),
    settled(12, ['Project Vetch', 'Vetch Holdings', 'Not visible'], {
      from: null,
      to: 'Passed',
      on: '2025-10-08',
      reason: 'Outside the mandate',
    }),
    settled(5, ['Project Oakmere', 'Oakmere Pharma', 'Silverbirch Partners'], {
      from: 'Diligence',
      to: 'Passed',
      on: '2025-10-09',
      reason: null,
    }),
  ],
};

/** The changed schedule: a line added and one removed, a NAV not calculable and an IRR flagged. */
const CHANGED_SCHEDULE: Schedule = [
  {
    vehicleName: FUND_TWO,
    lines: [
      held(
        'INV-0103',
        'Cinder Peak Software',
        ['12000000.00', '0.00', '15125000.25', '1.2604166875'],
        ['0.0812', null],
      ),
      held(
        'INV-0105',
        'Eastgate Packaging',
        ['11250000.50', '100.01', '13000000.00', '1.1555643'],
        ['0.91', 'multiple_irr'],
      ),
    ],
  },
  {
    vehicleName: FUND_ONE,
    lines: [
      held(
        'INV-0101',
        'Alder Lane Foods',
        ['10000000.00', '0.00', '10000000.00', '1'],
        ['-0.0042', null],
      ),
      held(
        'INV-0106',
        'Fernhill Education',
        ['8000000.00', '0.00', null, null],
        [null, 'no_valuation'],
      ),
    ],
  },
];

/**
 * The changed fixture at content version 2. Its vehicles are those its schedule holds a line
 * under, and Fernhill Education's NAV, which is not calculable, leaves its vehicle's not either.
 */
export const CHANGED_ISSUE_V2: FixtureContentV2 = {
  ...CHANGED_ISSUE,
  contentVersion: 2,
  opportunities: opportunitiesOf(CHANGED_PIPELINE),
  sponsors: sponsorsOf(CHANGED_PIPELINE),
  report: {
    ...CHANGED_ISSUE.report,
    byVehicle: CHANGED_ISSUE.report.byVehicle
      .filter((v) => v.count > 0)
      .map((v) => (v.vehicleName === FUND_ONE ? { ...v, nav: null, grossMoic: null } : v)),
    pipeline: CHANGED_PIPELINE,
    schedule: CHANGED_SCHEDULE,
  },
};

/** A content of version 2 with no row in any table but the live stages, each at nothing. */
export function emptyIssueV2(): FixtureContentV2 {
  return {
    ...FIXED_ISSUE_V2,
    lines: [],
    opportunities: [],
    sponsors: [],
    report: {
      ...FIXED_ISSUE_V2.report,
      byVehicle: [],
      movers: [],
      staleValuations: [],
      capitalActivity: [],
      commentary: { paragraphs: [] },
      footnotes: [],
      pipeline: {
        activityDays: 7,
        stages: FIXED_PIPELINE.stages.map((s) => stage(s.stage, 0, [], 0)),
        opportunities: [],
        moves: [],
      },
      schedule: [],
    },
  };
}

/**
 * Every flag a gross IRR can carry (the calc rule's), and a content whose first schedule line
 * and whose portfolio carry one, with the footnotes the report gives them (weeklyIrrFootnotes).
 */
export const IRR_FLAGS = [
  'short_period',
  'multiple_irr',
  'no_root',
  'same_sign',
  'insufficient_flows',
  'no_convergence',
  'no_valuation',
] as const;
/** The reason a test gives every flag. */
export const IRR_REASON = 'a test reason';

export function flaggedIssueV2(flag: string): { content: FixtureContentV2; ref: string } {
  const [vehicle, ...others] = FIXED_ISSUE_V2.report.schedule;
  const [line, ...rest] = vehicle?.lines ?? [];
  if (vehicle === undefined || line === undefined) throw new Error('the fixture holds no line');
  const ref = line.investmentNumber;
  return {
    ref,
    content: {
      ...FIXED_ISSUE_V2,
      report: {
        ...FIXED_ISSUE_V2.report,
        summary: { ...FIXED_ISSUE_V2.report.summary, grossIrr: null, irrFlag: flag },
        schedule: [
          { ...vehicle, lines: [{ ...line, grossIrr: null, irrFlag: flag }, ...rest] },
          ...others,
        ],
        footnotes: weeklyIrrFootnotes({
          positions: [{ ref, irrFlag: flag, reason: IRR_REASON }],
          portfolio: { irrFlag: flag, reason: IRR_REASON },
          word: FIXED_ISSUE_V2.words.irrNotMeaningful,
        }),
      },
    },
  };
}
