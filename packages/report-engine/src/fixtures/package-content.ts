import type { KeptLock } from '../bind.js';
import type { PackageContent, PackageNoteCode } from '../content.js';
import type { LineRealization, QaLine } from '../qa.js';

/*
 * Two hand-built contents of version 3 for the file tests (decision 0031, D8), with fictional
 * names, the two as version 4 stores them, each line with its realization (S24) and the files
 * the default client spec gave a gross package on version 4 (S25), and the first as version 5
 * stores it, citing an approved statistic (S29). Every figure is a decimal string as a package
 * stores it, and each line rolls forward: begin NAV plus contributions, less distributions, plus
 * the gain or loss, is the end NAV.
 */

/**
 * A content of version 3: what version 5 stores, but no line carries its realization and it
 * records no files and no statistics (and, as every version before 6, no calculation version and no totals).
 */
export type StoredContentV3 = Omit<
  PackageContent,
  'contentVersion' | 'calcVersion' | 'totals' | 'sinceInception' | 'lines' | 'files' | 'statistics'
> & {
  contentVersion: 3;
  lines: QaLine[];
};

/** A content of version 4: what version 5 stores, but with no statistics. */
export type StoredContentV4 = Omit<
  PackageContent,
  'contentVersion' | 'calcVersion' | 'totals' | 'sinceInception' | 'statistics'
> & {
  contentVersion: 4;
};

/** A content of version 5: what version 6 stores, but with no calculation version (S15) and no totals (S17). */
export type StoredContentV5 = Omit<
  PackageContent,
  'contentVersion' | 'calcVersion' | 'totals' | 'sinceInception'
> & {
  contentVersion: 5;
};

const NOTES: Readonly<Record<PackageNoteCode, string>> = {
  classification:
    'Highly Confidential: client data, prepared for the client named in this package.',
  basis_gross: 'These figures are gross of fees and carry.',
  stale_valuation: 'Carried at the mark of {markDate}, rolled forward for cash flows since.',
  entered_in_period:
    'New this quarter: the position was entered in the quarter, so it has no begin NAV.',
  no_mark: 'Not calculable: no locked mark on or before the end of the quarter.',
};
const notes = (...codes: PackageNoteCode[]): PackageContent['notes'] =>
  codes.map((code) => ({ code, version: 1, text: NOTES[code] }));

const FUND_ONE = 'Harbor Co-Invest Fund I';
const FUND_TWO = 'Harbor Continuation Fund II';

/**
 * The fixed fixture: a held line marked at the quarter end, a line carried at an earlier mark,
 * a line entered in the quarter and a line with no mark to report.
 */
export const FIXED_CONTENT: StoredContentV3 = {
  periodEnd: '2025-06-30',
  asOf: '2025-08-09',
  status: 'final',
  basis: 'gross',
  lines: [
    {
      ref: 'INV-0101',
      enteredInPeriod: false,
      beginNav: '12450950.25',
      contributions: '250000.00',
      distributions: '0',
      gainLoss: '1310499.75',
      endNav: '14011450.00',
      endNavPeriodEnd: '2025-06-30',
      endNavMarkDate: '2025-06-30',
      recordedQuarterStartNav: '12450950.25',
      latestFigureDate: '2025-06-30',
    },
    {
      ref: 'INV-0102',
      enteredInPeriod: false,
      beginNav: '8300000.00',
      contributions: '0',
      distributions: '125000.50',
      gainLoss: '0',
      endNav: '8174999.50',
      endNavPeriodEnd: '2025-03-31',
      endNavMarkDate: '2025-03-28',
      recordedQuarterStartNav: '8300000.00',
      latestFigureDate: '2025-05-14',
    },
    {
      ref: 'INV-0103',
      enteredInPeriod: true,
      beginNav: null,
      contributions: '5000000.00',
      distributions: '0',
      gainLoss: '150000.00',
      endNav: '5150000.00',
      endNavPeriodEnd: '2025-06-30',
      endNavMarkDate: '2025-06-30',
      recordedQuarterStartNav: null,
      latestFigureDate: '2025-06-30',
    },
    {
      ref: 'INV-0104',
      enteredInPeriod: false,
      beginNav: '2750000.00',
      contributions: '0',
      distributions: '0',
      gainLoss: null,
      endNav: null,
      endNavPeriodEnd: null,
      endNavMarkDate: null,
      recordedQuarterStartNav: '2750000.00',
      latestFigureDate: '2025-03-31',
    },
  ],
  movers: ['INV-0101', 'INV-0103'],
  commentary: [],
  footnotes: [{ ref: 'INV-0102', code: 'stale_valuation' }],
  clientLines: [
    { clientRef: 'CLIENT-HL', ref: 'INV-0101', ownershipPct: '0.25', nav: '3502862.5' },
    { clientRef: 'CLIENT-HL', ref: 'INV-0102', ownershipPct: '0.25', nav: '2043749.88' },
    { clientRef: 'CLIENT-HL', ref: 'INV-0103', ownershipPct: '0.1', nav: '515000' },
  ],
  priorRelease: null,
  contentVersion: 3,
  names: {
    client: 'Harbor Light Pension Plan',
    lines: {
      'INV-0101': {
        company: 'Cobalt Reef Holdings',
        vehicle: FUND_ONE,
        sponsor: 'Tidewater Capital',
      },
      'INV-0102': {
        company: 'Juniper Vale Group',
        vehicle: FUND_ONE,
        sponsor: 'Longshore Partners',
      },
      'INV-0103': {
        company: 'Saltmarsh Logistics',
        vehicle: FUND_TWO,
        sponsor: 'Tidewater Capital',
      },
      'INV-0104': {
        company: 'Pinecrest Diagnostics',
        vehicle: FUND_TWO,
        sponsor: 'Longshore Partners',
      },
    },
  },
  notes: notes('classification', 'basis_gross', 'stale_valuation', 'entered_in_period', 'no_mark'),
  template: { code: 'client_quarterly_workbook', version: 1 },
};

/** The lock of the fixed fixture's kept file: the package's version, its content hash and the day it was approved. */
export const FIXED_LOCK: KeptLock = {
  version: 1,
  contentHash: '5b1f0c6e9a4d27f3880e1c5a7d92b64f0e3a1c8d7b6f5e4d3c2b1a0f9e8d7c6b',
  approvedOn: '2025-08-12',
};

/**
 * The fixed fixture a quarter on, as a corrected version: every figure changed, the line entered
 * last quarter gone, a new line added, and no line carried at an earlier mark.
 */
export const CHANGED_CONTENT: StoredContentV3 = {
  ...FIXED_CONTENT,
  periodEnd: '2025-09-30',
  asOf: '2025-11-07',
  status: 'preliminary',
  lines: [
    {
      ref: 'INV-0101',
      enteredInPeriod: false,
      beginNav: '14011450.00',
      contributions: '0',
      distributions: '1200000.00',
      gainLoss: '-402115.40',
      endNav: '12409334.60',
      endNavPeriodEnd: '2025-09-30',
      endNavMarkDate: '2025-09-30',
      recordedQuarterStartNav: '14011450.00',
      latestFigureDate: '2025-09-30',
    },
    {
      ref: 'INV-0102',
      enteredInPeriod: false,
      beginNav: '8174999.50',
      contributions: '75000.00',
      distributions: '0',
      gainLoss: '912000.25',
      endNav: '9161999.75',
      endNavPeriodEnd: '2025-09-30',
      endNavMarkDate: '2025-10-02',
      recordedQuarterStartNav: '8174999.50',
      latestFigureDate: '2025-10-02',
    },
    {
      ref: 'INV-0104',
      enteredInPeriod: false,
      beginNav: null,
      contributions: '0',
      distributions: '0',
      gainLoss: null,
      endNav: '2810000.00',
      endNavPeriodEnd: '2025-09-30',
      endNavMarkDate: '2025-09-30',
      recordedQuarterStartNav: null,
      latestFigureDate: '2025-09-30',
    },
    {
      ref: 'INV-0105',
      enteredInPeriod: true,
      beginNav: null,
      contributions: '3300000.00',
      distributions: '0',
      gainLoss: '0',
      endNav: '3300000.00',
      endNavPeriodEnd: '2025-09-30',
      endNavMarkDate: '2025-09-30',
      recordedQuarterStartNav: null,
      latestFigureDate: '2025-09-18',
    },
  ],
  movers: ['INV-0102', 'INV-0101'],
  footnotes: [],
  clientLines: [
    { clientRef: 'CLIENT-HL', ref: 'INV-0101', ownershipPct: '0.25', nav: '3102333.65' },
    { clientRef: 'CLIENT-HL', ref: 'INV-0102', ownershipPct: '0.25', nav: '2290499.94' },
    { clientRef: 'CLIENT-HL', ref: 'INV-0104', ownershipPct: '0.1', nav: '281000' },
    { clientRef: 'CLIENT-HL', ref: 'INV-0105', ownershipPct: '0.1', nav: '330000' },
  ],
  names: {
    client: 'Harbor Light Pension Plan',
    lines: {
      'INV-0101': {
        company: 'Cobalt Reef Holdings',
        vehicle: FUND_ONE,
        sponsor: 'Tidewater Capital',
      },
      'INV-0102': {
        company: 'Juniper Vale Group',
        vehicle: FUND_ONE,
        sponsor: 'Longshore Partners',
      },
      'INV-0104': {
        company: 'Pinecrest Diagnostics',
        vehicle: FUND_TWO,
        sponsor: 'Longshore Partners',
      },
      'INV-0105': {
        company: 'Marlow Street Foods',
        vehicle: FUND_TWO,
        sponsor: 'Greyfriars Equity',
      },
    },
  },
  notes: notes('classification', 'basis_gross', 'entered_in_period'),
};

export const CHANGED_LOCK: KeptLock = {
  version: 2,
  contentHash: 'c04e7a2196d35f8b0a1e4d7c9b2f6a3e8d5c1b0f7e4a9d6c3b2f1e0a8d7c5b4e',
  approvedOn: '2025-11-14',
};

/**
 * The fixed fixture as version 4 stores it: a realization on record, one an override set, an
 * outlook of none on record, and a line with none on record at all, which a file prints as missing.
 */
/** The files of the default spec for a gross package, as generation recorded them on version 4 (S25). */
const DEFAULT_FILES: PackageContent['files'] = [
  { code: 'client_quarterly_workbook', version: 1 },
  { code: 'vehicle_quarterly_document', version: 1 },
  { code: 'client_summary_deck', version: 2 },
];
const REALIZATIONS: readonly (LineRealization | null)[] = [
  { value: 'partial', source: 'record' },
  { value: 'full', source: 'override' },
  { value: 'none', source: 'record' },
  null,
];
export const REALIZED_CONTENT: StoredContentV4 = {
  ...FIXED_CONTENT,
  contentVersion: 4,
  files: DEFAULT_FILES,
  lines: FIXED_CONTENT.lines.map((line, index) => ({
    ...line,
    realization: REALIZATIONS[index] ?? null,
  })),
};

/** The changed fixture as version 4 stores it: no realization on record but one override. */
export const REALIZED_CHANGED: StoredContentV4 = {
  ...CHANGED_CONTENT,
  contentVersion: 4,
  files: DEFAULT_FILES,
  lines: CHANGED_CONTENT.lines.map((line) => ({
    ...line,
    realization: line.ref === 'INV-0105' ? { value: 'partial', source: 'override' } : null,
  })),
};

/**
 * The fixed fixture as version 5 stores it: everything version 4 records, the files the default
 * spec gives a gross package now (the document of version 2, which cites the statistic), and the
 * approved statistic its documents cite, a count as of the quarter end before its period end.
 */
export const CITED_CONTENT: StoredContentV5 = {
  ...REALIZED_CONTENT,
  contentVersion: 5,
  files: [
    { code: 'client_quarterly_workbook', version: 1 },
    { code: 'vehicle_quarterly_document', version: 2 },
    { code: 'client_summary_deck', version: 2 },
  ],
  statistics: [
    {
      id: '5a000000-0000-4000-8000-000000000001',
      name: 'co_investments_completed',
      value: '14',
      unit: 'count',
      asOf: '2025-03-31',
      expiresAt: '2030-06-30',
    },
  ],
};
