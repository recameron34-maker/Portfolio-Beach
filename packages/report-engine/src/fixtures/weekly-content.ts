import type { WeeklyIssueContent } from '../weekly.js';
import type { IssueLock, WeeklyFileReport } from '../weekly-file.js';

/*
 * Two hand-built contents of a weekly issue for the file tests (decision 0031, D8 and D29),
 * with fictional names. Every figure is a decimal string as an issue stores it. The report
 * carries the name of the person it was prepared for, which no template prints: the tests look
 * for it in every part of the file.
 */

/** A marker no part of a file may hold: the person the live page was prepared for. */
export const PREPARED_FOR = 'Marker Person Quillfeather';

type Report = WeeklyFileReport & { preparedFor: string };
export type FixtureContent = WeeklyIssueContent<Report>;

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
export const FIXED_ISSUE: FixtureContent = {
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
  issuedOn: '2025-07-11',
  positionsOnRecord: 4,
};

/**
 * The changed fixture: other figures everywhere, a row added to and a row removed from each
 * table, a table with no row at all, a pooled IRR that is flagged and so never printed, and a
 * notice for a fund commitment, which names no position.
 */
export const CHANGED_ISSUE: FixtureContent = {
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
        'The pooled gross IRR is not shown: the positions were held under one year.',
        'The largest move of the quarter is Eastgate Packaging (INV-0105), up 57.8%.',
      ],
    },
    footnotes: [],
  },
};

export const CHANGED_ISSUE_LOCK: IssueLock = {
  version: 2,
  contentHash: '9c8b7a6f5e4d3c2b1a0f9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d9c8b',
  issuedOn: '2025-10-10',
  positionsOnRecord: 6,
};
