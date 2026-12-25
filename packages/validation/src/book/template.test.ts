import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { gridOf, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import type { BookGrid } from './reading.js';

/*
 * The workbook the private area of the site gives out, filled in with made-up entries. Its sheets
 * and headings are built from the list the site itself builds them from, so a change there that
 * this reader does not follow fails here.
 */

interface Register {
  title: string;
  fields: [name: string, ...rest: unknown[]][];
}
const catalog = JSON.parse(
  readFileSync(new URL('../../../../ChatGPT/hosting/portal/catalog.json', import.meta.url), 'utf8'),
) as Record<string, Register>;

/** A heading as ChatGPT/hosting/portal/tables.mjs writes it. */
const headingOf = (field: string): string =>
  field
    .replaceAll('_', ' ')
    .replace(/\bid\b/g, 'ID')
    .replace(/^./, (letter) => letter.toUpperCase());

/** Every cell of that workbook is text, figures too. */
const textGrid = (name: string, rows: readonly (readonly string[])[]): BookGrid =>
  gridOf(
    name,
    rows.map((row) =>
      row.map((text) => (text === '' ? '' : { text, kind: 'text', percent: false })),
    ),
  );

const HOLDINGS = [
  'Investment ID|Investment name|Vehicle|Cost|Fair value|Currency|Reporting date|Strategy|Sponsor|Sector|Paid in|Distributions|Unfunded|Review note',
  'INV-1|Trial Cedar Holdings|Sample Beach Co-Invest I|12500000|18750000|USD|2026-09-30|Buyout|Example Growth Partners|Software|12500000|0|500000|',
  'INV-2|Trial Oak Group|Sample Beach Co-Invest I|8000000|9100000|USD|2026-09-30|Buyout|Example Growth Partners|Healthcare|8000000|250000|0|Second closing in review',
];
const CONTROL = [
  'Reporting date|Currency|Positions|Cost|Fair value',
  '2026-09-30|USD|2|20500000|27850000',
];
const lines = (rows: readonly string[]): string[][] => rows.map((row) => row.split('|'));

type Filled = Readonly<Record<string, readonly Readonly<Record<string, string>>[]>>;
const FILLED: Filled = {
  investment: [
    {
      investment_number: 'INV-1',
      vehicle_id: 'V1',
      portfolio_company_id: 'C1',
      sponsor_fund_id: 'F1',
      sponsor_id: 'S1',
      deal_type: 'co_invest_equity',
      entry_date: '2022-03-31',
      currency: 'USD',
    },
    {
      investment_number: 'INV-2',
      vehicle_id: 'V1',
      portfolio_company_id: 'C2',
      sponsor_id: 'S1',
      deal_type: 'deal_type.cv_single_asset',
      entry_date: '2023-01-15',
      currency: 'USD',
    },
  ],
  portfolioCompany: [
    {
      id: 'C1',
      name: 'Trial Cedar Holdings',
      canonical_name: 'trial cedar',
      sector: 'software',
      geography: 'geography.north_america',
      description: 'Makes payroll software',
    },
    {
      id: 'C2',
      name: 'Trial Oak Group',
      canonical_name: 'trial oak',
      sector: 'healthcare',
      geography: 'europe',
    },
  ],
  companyAlias: [{ id: 'A1', portfolio_company_id: 'C1', alias: 'Cedar' }],
  vehicle: [
    {
      id: 'V1',
      name: 'Sample Beach Co-Invest I',
      vehicle_type: 'co_invest',
      vintage: '2022',
      currency: 'USD',
      closing_count: '3',
      final_close_date: '2023-06-30',
    },
    {
      id: 'V2',
      name: 'Sample Beach Primary Program',
      vehicle_type: 'primary_program',
      vintage: '2021',
      currency: 'USD',
    },
  ],
  fundHolding: [{ id: 'FH1', sponsor_fund_id: 'F1', portfolio_company_id: 'C2' }],
  quarterlyPerformance: [
    {
      id: 'Q1',
      investment_id: 'INV-1',
      period_end: '2026-09-30',
      revenue_ltm: '158900000',
      ebitda_ltm: '33000000',
      ev: '363000000',
      net_debt: '112000000',
      cash: '9000000',
      total_equity: '251000000',
      currency: 'USD',
      commentary: 'Growth held',
      is_entry_snapshot: 'true',
    },
  ],
  opportunity: [
    {
      id: 'O1',
      name: 'Project Sample',
      company_name: 'Trial Elm Foods',
      sponsor_id: 'S1',
      sponsor_fund_id: 'F1',
      deal_type: 'co_invest_equity',
      sector: 'consumer',
      geography: 'north_america',
      stage: 'screening',
      received_date: '2026-11-02',
      target_commitment: '15000000',
      currency: 'USD',
      source: 'Sponsor',
    },
  ],
  sponsor: [
    {
      id: 'S1',
      name: 'Example Growth Partners',
      canonical_name: 'example growth',
      tier: 'core',
      hq_geography: 'north_america',
    },
  ],
  sponsorFund: [
    {
      id: 'F1',
      sponsor_id: 'S1',
      name: 'Example Growth Partners III',
      canonical_name: 'example growth iii',
      vintage: '2021',
      strategy: 'buyout',
      size_target: '4000000000',
      size_hard_cap: '5000000000',
      size_final: '4800000000',
      currency: 'USD',
    },
  ],
  fundAlias: [{ id: 'FA1', sponsor_fund_id: 'F1', alias: 'EGP III' }],
  contact: [{ id: 'P1', sponsor_id: 'S1', full_name: 'Jordan Sample', title: 'Partner' }],
  valuation: [
    {
      id: 'VAL1',
      investment_id: 'INV-1',
      period_end: '2026-09-30',
      version: '1',
      method: 'sponsor_mark',
      fair_value: '18750000',
      currency: 'USD',
    },
  ],
  commitment: [
    {
      id: 'CM1',
      vehicle_id: 'V2',
      sponsor_fund_id: 'F1',
      amount: '25000000',
      currency: 'USD',
      commitment_date: '2021-05-14',
    },
  ],
  lpCommitment: [
    {
      id: 'LP1',
      client_id: 'CL1',
      vehicle_id: 'V1',
      amount: '40000000',
      currency: 'USD',
      commitment_date: '2022-01-31',
      closing_number: '1',
      ownership_pct: '0.4',
    },
  ],
  cashFlow: [
    {
      id: 'CF1',
      investment_id: 'INV-1',
      flow_date: '2022-03-31',
      flow_type: 'contribution',
      amount: '-12500000',
      currency: 'USD',
    },
    {
      id: 'CF2',
      commitment_id: 'CM1',
      flow_date: '2022-06-30',
      flow_type: 'flow_type.contribution',
      amount: '-5000000',
      currency: 'USD',
    },
    {
      id: 'CF3',
      commitment_id: 'CM9',
      flow_date: '2022-09-30',
      flow_type: 'contribution',
      amount: '-1000000',
      currency: 'USD',
    },
  ],
  capitalNotice: [
    {
      id: 'N1',
      notice_type: 'capital_call',
      vehicle_id: 'V1',
      investment_id: 'INV-1',
      issue_date: '2026-11-01',
      due_date: '2026-11-15',
      amount: '500000',
      currency: 'USD',
    },
  ],
  client: [{ id: 'CL1', name: 'Example Pension Plan' }],
};

/** The whole workbook: the sheets that explain it and one for each register, in its own order. */
function template(
  filled: Filled = FILLED,
  holdings: readonly string[] = HOLDINGS,
  control: readonly string[] = CONTROL,
): BookGrid[] {
  return [
    textGrid('Holdings', lines(holdings)),
    textGrid('Control totals', lines(control)),
    textGrid('Instructions', [['How to fill this workbook'], ['1. Fill Holdings first.']]),
    textGrid('Input map', [
      ['Module', 'Purpose', 'Worksheets', 'Collection notes'],
      ['Portfolio', 'Positions', 'Holdings', 'Quarterly'],
    ]),
    textGrid('Field guide', [
      ['Area', 'Sheet', 'Column', 'Type'],
      ['Portfolio', 'Holdings', 'Cost', 'amount'],
    ]),
    ...Object.entries(catalog).map(([key, { title, fields }]) =>
      textGrid(title, [
        fields.map(([field]) => headingOf(field)),
        ...(filled[key] ?? []).map((row) => fields.map(([field]) => row[field] ?? '')),
      ]),
    ),
  ];
}

/** Each test reads a whole workbook, on a machine that may be busy with others. */
const WHOLE = { timeout: 60_000 };

describe('the workbook the private area gives out', WHOLE, () => {
  const reading = readSheets(template(), [], 'Portfolio workbook.xlsx');

  it('has a sheet on the list for each of its own, each read or left out with the reason', () => {
    expect(reading.sheets).toHaveLength(5 + Object.keys(catalog).length);
    expect(
      reading.sheets.flatMap(({ name, use, kind, confidence, needs }) =>
        use ? [`${name}: ${kind ?? 'none'}, ${confidence}, ${needs.length} asked`] : [],
      ),
    ).toEqual([
      'Holdings: holding, sure, 0 asked',
      'Investment details: holding, sure, 0 asked',
      'Companies: company, sure, 0 asked',
      'Company aliases: company, sure, 0 asked',
      'Vehicles: vehicle, sure, 0 asked',
      'Fund holdings: fund_holding, sure, 0 asked',
      'Quarterly financials: quarter, sure, 0 asked',
      'Opportunities: deal, sure, 0 asked',
      'Sponsors: sponsor, sure, 0 asked',
      'Sponsor funds: fund, sure, 0 asked',
      'Valuations: mark, sure, 0 asked',
      'Commitments: commitment, sure, 0 asked',
      'LP commitments: client_commitment, sure, 0 asked',
      'Cash flows: cash_flow, sure, 0 asked',
      'Capital notices: notice, sure, 0 asked',
      'Clients: client, sure, 0 asked',
    ]);
    const left = reading.sheets.filter(({ use }) => !use);
    expect(left.every(({ findings }) => findings.length > 0)).toBe(true);
    expect(left.every(({ confidence }) => confidence === 'sure')).toBe(true);
  });

  it('reads the holdings, with the facts the sheet of investment details has of them', () => {
    expect(rowLines(reading, 'Holdings')).toEqual([
      '2 holding: investmentNumber INV-1 A2, company Trial Cedar Holdings B2, vehicle Sample Beach Co-Invest I C2, cost 12500000.00 D2, value 18750000.00 E2, currency USD F2, asOf 2026-09-30 G2, sponsor Example Growth Partners I2, sector sector.software J2, paidIn 12500000.00 K2, distributions 0.00 L2, unfunded 500000.00 M2, note none, fund Example Growth Partners III Investment details!D2, dealType deal_type.co_invest_equity Investment details!F2, entryDate 2022-03-31 Investment details!G2',
      '3 holding: investmentNumber INV-2 A3, company Trial Oak Group B3, vehicle Sample Beach Co-Invest I C3, cost 8000000.00 D3, value 9100000.00 E3, currency USD F3, asOf 2026-09-30 G3, sponsor Example Growth Partners I3, sector sector.healthcare J3, paidIn 8000000.00 K3, distributions 250000.00 L3, unfunded 0.00 M3, note Second closing in review N3, dealType deal_type.cv_single_asset Investment details!F3, entryDate 2023-01-15 Investment details!G3',
    ]);
    expect(rowLines(reading, 'Investment details')).toEqual([]);
    expect(saidLines(sheetOf(reading, 'Investment details'))[0]).toBe(
      'note: It says more about the investments whose figures stand on another sheet. What it says fills the gaps of their rows.',
    );
  });

  it('reads every ID as the name the sheet that lists it gives', () => {
    const others = reading.rows.filter(({ sheet }) => sheet !== 'Holdings');
    expect(rowLines({ ...reading, rows: others })).toEqual([
      '2 company: company Trial Cedar Holdings B2, sector sector.software D2, geography geography.north_america E2, description Makes payroll software F2, headOfficeCity none, headOfficeCountry none',
      '3 company: company Trial Oak Group B3, sector sector.healthcare D3, geography geography.europe E3, description none, headOfficeCity none, headOfficeCountry none',
      '2 company: company Trial Cedar Holdings B2, alsoKnownAs Cedar C2',
      '2 vehicle: vehicle Sample Beach Co-Invest I B2, vehicleType vehicle_type.co_invest C2, vintage 2022 D2, currency USD E2, finalCloseDate 2023-06-30 G2',
      '3 vehicle: vehicle Sample Beach Primary Program B3, vehicleType vehicle_type.primary_program C3, vintage 2021 D3, currency USD E3, finalCloseDate none',
      '2 fund_holding: fund Example Growth Partners III B2, company Trial Oak Group C2',
      '2 quarter: investmentNumber INV-1 B2, periodEnd 2026-09-30 C2, revenueLtm 158900000.00 D2, ebitdaLtm 33000000.00 E2, ev 363000000.00 F2, netDebt 112000000.00 G2, cash 9000000.00 H2, totalEquity 251000000.00 I2, currency USD J2, commentary Growth held L2, atEntry true M2',
      '2 deal: name Project Sample B2, company Trial Elm Foods C2, sponsor Example Growth Partners E2, fund Example Growth Partners III F2, dealType deal_type.co_invest_equity G2, sector sector.consumer H2, geography geography.north_america I2, stage deal_stage.screening J2, receivedDate 2026-11-02 L2, targetCommitment 15000000.00 M2, currency USD N2, source Sponsor O2',
      '2 sponsor: sponsor Example Growth Partners B2, tier sponsor_tier.core D2, geography geography.north_america E2, description none',
      '2 fund: sponsor Example Growth Partners B2, fund Example Growth Partners III C2, vintage 2021 E2, strategy strategy.buyout F2, sizeTarget 4000000000.00 G2, sizeHardCap 5000000000.00 H2, sizeFinal 4800000000.00 I2, currency USD J2',
      '2 mark: investmentNumber INV-1 B2, asOf 2026-09-30 C2, method valuation_method.sponsor_mark E2, value 18750000.00 G2, currency USD H2',
      '2 commitment: vehicle Sample Beach Primary Program B2, fund Example Growth Partners III C2, committed 25000000.00 E2, currency USD F2, commitmentDate 2021-05-14 G2',
      '2 client_commitment: client Example Pension Plan B2, vehicle Sample Beach Co-Invest I C2, committed 40000000.00 D2, currency USD E2, commitmentDate 2022-01-31 F2, closingNumber 1 G2, ownership 0.4 H2',
      '2 cash_flow: investmentNumber INV-1 B2, fund none, date 2022-03-31 D2, flowType flow_type.contribution E2, amount -12500000.00 F2, currency USD G2, vehicle none',
      '3 cash_flow: investmentNumber none, fund Example Growth Partners III C3, date 2022-06-30 D3, flowType flow_type.contribution E3, amount -5000000.00 F3, currency USD G3, vehicle Sample Beach Primary Program C3',
      '4 cash_flow: investmentNumber none, fund none C4, date 2022-09-30 D4, flowType flow_type.contribution E4, amount -1000000.00 F4, currency USD G4, vehicle none C4',
      '2 notice: noticeType notice_type.capital_call B2, vehicle Sample Beach Co-Invest I C2, investmentNumber INV-1 D2, issueDate 2026-11-01 F2, dueDate 2026-11-15 G2, amount 500000.00 H2, currency USD I2',
      '2 client: client Example Pension Plan B2',
    ]);
  });

  it('says which ID no sheet of the file lists, and holds the row that needs it', () => {
    const row = reading.rows.find((one) => one.sheet === 'Cash flows' && one.row === 4);
    expect(row === undefined ? [] : saidLines(row)).toEqual([
      'warning C4: No sheet of this file says which sponsor fund the ID "CM9" is.',
      'warning C4: No sheet of this file says which vehicle the ID "CM9" is.',
      'error: Row 4 has values and does not say which company they are of.',
    ]);
    expect(
      reading.rows.filter((one) => one !== row && one.findings.some((f) => f.severity === 'error')),
    ).toEqual([]);
  });

  it('says what it has no place for, with how much that is', () => {
    const said = (sheet: string): string[] => saidLines(sheetOf(reading, sheet));
    expect(said('Contacts')).toEqual([
      'warning: A contact needs an email address, and this workbook has no column for one. Add people on the Contacts page, or in a sheet of their own with a column for the email. It holds 1 row.',
    ]);
    expect(said('Fund aliases')).toEqual([
      'warning: This portal keeps other names for companies, and not for sponsor funds, so nothing on this sheet is read. It holds 1 row.',
    ]);
    expect(said('Tasks')).toEqual(['note: It has headings and no rows under them.']);
    expect(said('Instructions')).toEqual(['note: It explains the workbook and holds no records.']);
    expect(said('Vehicles')).toEqual([
      'note A1: Column A, "ID", is not read: it is the ID the file knows the row by.',
      'warning F1: Column F, "Closing count", is not read: nothing this portal keeps of a vehicle goes by that name. Choose what it is if it belongs on record. It holds 1 cell.',
    ]);
  });

  it('compares its control totals with the rows of its holdings', () => {
    const said = (control: readonly string[]): string[] =>
      saidLines(sheetOf(readSheets(template(FILLED, HOLDINGS, control)), 'Control totals')).slice(
        1,
      );
    expect(said(CONTROL)).toEqual([
      'note: Row 2, for Sep 30, 2026 in USD, agrees with the rows of Holdings.',
    ]);
    expect(
      said([...CONTROL.slice(0, 1), '2026-09-30|USD|3|20500000|27850001', '|EUR|1|5|5']),
    ).toEqual([
      'warning: Row 2, for Sep 30, 2026 in USD, does not agree with the rows of Holdings: it counts 3 positions and there are 2 and its fair value is 27,850,001.00 and the rows add up to 27,850,000.00.',
    ]);
    expect(
      saidLines(sheetOf(readSheets(template(FILLED, HOLDINGS.slice(0, 1))), 'Control totals')),
    ).toEqual(['note: It checks the other sheets and holds no records of its own.']);
  });

  it('takes a sheet it would leave out, or reads one as something else, when the person says so', () => {
    const read = readSheets(
      template({ ...FILLED, lookthrough: [{ company_name: 'Trial Fir Labs', cost: '5' }] }),
      [{ sheet: 'Look-through', use: true, kind: 'company' }],
    );
    expect(sheetOf(read, 'Look-through')).toMatchObject({ use: true, kind: 'company' });
    expect(rowLines(read, 'Look-through')).toEqual([
      '2 company: company Trial Fir Labs D2, sector none, geography none',
    ]);
  });

  it('is read whole when it is empty: nothing to record, and a reason for every sheet', () => {
    const empty = readSheets(template({}, HOLDINGS.slice(0, 1), CONTROL.slice(0, 1)));
    expect(empty.rows).toEqual([]);
    expect(empty.sheets.filter(({ use }) => use)).toEqual([]);
    expect(
      new Set(empty.sheets.flatMap(({ findings }) => findings.map(({ code }) => code))),
    ).toEqual(new Set(['no_rows', 'no_records']));
  });
});
