import { describe, expect, it } from 'vitest';
import { canonicalJson } from './lock.js';
import { API_PREFIX } from './route.js';
import { ROUTES } from './routes.js';
import {
  PIPELINE_READ_ROLES,
  dealStage,
  readsPipeline,
  weeklyIssueContent,
  weeklyIssueDetail,
  weeklyReport,
} from './schemas.js';

/*
 * The content of a weekly issue (decision 0031, As built: S38). An issue of content version 1
 * is read exactly as it was kept, so its hash and its files stay what they were; version 2 adds
 * the pipeline section and the schedule of investments to the report, and lists every
 * opportunity the pipeline names. Fictional names throughout.
 */

const OPPORTUNITY = 'b0000000-0000-4000-8000-000000000001';
const SPONSOR = 'e0000000-0000-4000-8000-000000000001';
const VEHICLE = '30000000-0000-4000-8000-000000000001';
const INVESTMENT = '40000000-0000-4000-8000-000000000001';

const v1Report = {
  asOf: '2025-08-08',
  periodEnd: '2025-06-30',
  preparedFor: 'Operations One',
  summary: {
    count: 1,
    invested: '100.00',
    distributions: null,
    nav: '120.00',
    dpi: null,
    rvpi: null,
    tvpi: null,
    grossMoic: '1.2',
    grossIrr: null,
    irrFlag: 'short_period' as const,
    activeInvestments: 1,
  },
  // One row of every kind a report holds, with the fields they were kept with: a field added to a
  // row the live page shares with an issue would be read into every issue already kept.
  byVehicle: [
    {
      vehicleId: VEHICLE,
      vehicleName: 'Fund I',
      vehicleType: 'vehicle_type.coinvest_fund',
      count: 1,
      invested: '100.00',
      distributions: '0.00',
      nav: '120.00',
      grossMoic: '1.2',
    },
  ],
  movers: [
    {
      investmentId: INVESTMENT,
      investmentNumber: 'INV-0101',
      companyName: 'Harbor Analytics',
      periodEnd: '2025-06-30',
      priorFairValue: '110.00',
      fairValue: '120.00',
      changePct: '0.0909090909',
    },
  ],
  staleValuations: [
    {
      investmentId: INVESTMENT,
      investmentNumber: 'INV-0101',
      companyName: 'Harbor Analytics',
      latestLockedPeriodEnd: '2024-12-31',
      footnote: 'Valued at December 31, 2024.',
    },
  ],
  capitalActivity: [
    {
      id: 'c0000000-0000-4000-8000-000000000001',
      noticeType: 'notice_type.capital_call',
      state: 'Received' as const,
      vehicleId: VEHICLE,
      vehicleName: 'Fund I',
      investmentId: INVESTMENT,
      investmentNumber: 'INV-0101',
      companyName: 'Harbor Analytics',
      commitmentId: null,
      sponsorFundName: null,
      issueDate: '2025-08-01',
      dueDate: '2025-08-15',
      amount: '5.00',
      currency: 'USD',
      split: { investment: '5.00' },
      scenarioTag: null,
      settledAmount: null,
      daysToDue: 7,
      rowVersion: 1,
    },
  ],
  commentary: { paragraphs: ['A test paragraph.'], source: 'template' as const, aiDraft: false },
  footnotes: ['Figures are gross, before fees and carry.'],
  calcVersion: '0.1.0',
};

const v1 = {
  contentVersion: 1 as const,
  lines: [{ ref: 'INV-0101', companyName: 'Harbor Analytics', vehicleName: 'Fund I', held: true }],
  commitments: [],
  notes: [{ code: 'classification' as const, text: 'Internal report of the investment team.' }],
  words: { irrNotMeaningful: 'NM' },
  report: v1Report,
};

const pipeline = {
  activityDays: 7,
  stages: [
    { stage: 'Sourced', count: 2, totals: [{ currency: 'USD', total: '25000000' }], unrecorded: 1 },
  ],
  opportunities: [
    {
      opportunityId: OPPORTUNITY,
      name: 'Project Heron',
      companyName: 'Heron Labs',
      sponsorName: 'Skerry Partners',
      sponsorId: SPONSOR,
      dealTypeLabel: 'Co-investment (equity)',
      stage: 'Sourced',
      targetCommitment: null,
      currency: 'USD',
      stageEnteredOn: '2025-07-01',
      daysInStage: 38,
      agingDays: 30,
      aging: true,
    },
  ],
  moves: [],
};

const schedule = [
  {
    vehicleId: VEHICLE,
    vehicleName: 'Fund I',
    lines: [
      {
        investmentId: INVESTMENT,
        investmentNumber: 'INV-0101',
        companyName: 'Harbor Analytics',
        invested: '100.00',
        distributions: null,
        nav: null,
        grossMoic: null,
        grossIrr: null,
        irrFlag: 'no_valuation' as const,
      },
    ],
  },
];

const v2 = {
  ...v1,
  contentVersion: 2 as const,
  opportunities: [OPPORTUNITY],
  sponsors: [SPONSOR],
  report: { ...v1Report, pipeline, schedule },
};

describe('the content of a weekly issue: read by version', () => {
  it('reads a content of version 1 exactly as it was kept, so its hash is what it was', () => {
    const read = weeklyIssueContent.parse(v1);
    expect(read).toEqual(v1);
    expect(canonicalJson(read)).toBe(canonicalJson(v1));
    // The detail of an issue of version 1 shows its report with neither new section.
    const detail = weeklyIssueDetail.shape.report.parse({ ...v1Report, positions: v1.lines });
    expect(detail).not.toHaveProperty('pipeline');
    expect(detail).not.toHaveProperty('schedule');
  });

  it('reads a content of version 2: the pipeline, the schedule and the opportunities and sponsors they name', () => {
    const read = weeklyIssueContent.parse(v2);
    expect(read).toEqual(v2);
    expect(canonicalJson(read)).toBe(canonicalJson(v2));
    // A deal whose sponsor its reader may not read names no sponsor, and its name says so.
    const hidden = { ...pipeline.opportunities[0], sponsorName: 'Not visible', sponsorId: null };
    const unnamed = {
      ...v2,
      sponsors: [],
      report: { ...v2.report, pipeline: { ...pipeline, opportunities: [hidden] } },
    };
    expect(weeklyIssueContent.parse(unnamed)).toEqual(unnamed);
  });

  it('refuses a version 2 without its opportunities, its sponsors or its two sections, and a version it does not know', () => {
    const { opportunities: _opportunities, ...unlisted } = v2;
    const { sponsors: _sponsors, ...noSponsors } = v2;
    const { sponsorId: _sponsorId, ...noSponsorId } = pipeline.opportunities[0]!;
    for (const bad of [
      unlisted,
      noSponsors,
      { ...v2, report: { ...v2.report, pipeline: { ...pipeline, opportunities: [noSponsorId] } } },
      { ...v2, report: v1Report },
      { ...v2, report: { ...v1Report, pipeline } },
      // An issue is made by operations, who read the pipeline: its section is always there.
      { ...v2, report: { ...v2.report, pipeline: null } },
      { ...v2, contentVersion: 3 },
      { ...v1, contentVersion: undefined },
    ])
      expect(weeklyIssueContent.safeParse(bad).success).toBe(false);
  });
});

describe('the weekly report: its pipeline section and its schedule of investments', () => {
  it('carries both sections on the live page', () => {
    expect(weeklyReport.safeParse({ ...v1Report, positions: [] }).success).toBe(false);
    expect(weeklyReport.parse({ ...v1Report, positions: [], pipeline, schedule })).toEqual({
      ...v1Report,
      positions: [],
      pipeline,
      schedule,
    });
  });

  it('leaves the pipeline out for a reader whose role does not read it, and keeps the schedule', () => {
    const report = { ...v1Report, positions: [], pipeline: null, schedule };
    expect(weeklyReport.parse(report)).toEqual(report);
  });

  it('gives the pipeline section to the roles that read the pipeline routes, and to no other (SEC-5.4)', () => {
    const rolesOf = (path: string): string[] => [
      ...(ROUTES.find((r) => r.method === 'GET' && r.path === `${API_PREFIX}${path}`)?.roles ?? []),
    ];
    for (const path of ['/opportunities', '/opportunities/{id}'])
      expect(rolesOf(path).sort(), path).toEqual([...PIPELINE_READ_ROLES].sort());
    expect(PIPELINE_READ_ROLES).not.toContain('platform_admin');
    expect(readsPipeline(['platform_admin'])).toBe(false);
    expect(readsPipeline([])).toBe(false);
    for (const role of PIPELINE_READ_ROLES)
      expect(readsPipeline(['platform_admin', role])).toBe(true);
  });

  it('names the stages of a deal in pipeline order, the settled two last', () => {
    expect(dealStage.options).toEqual([
      'Sourced',
      'Screening',
      'Prescreen',
      'Diligence',
      'IC',
      'Approved',
      'Closing',
      'Closed',
      'Passed',
    ]);
  });
});
