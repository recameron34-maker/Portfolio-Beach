import { describe, expect, it } from 'vitest';
import { paperOfPdf } from './paper.js';
import { readPaper } from './read.js';
import type { ReadOptions } from './read.js';
import type { PaperReading } from './reading.js';
import { center, left, page, pdfOf, right, slipOf } from './test/papers.js';
import type { PaperPage } from './test/papers.js';
import { REPORTS } from './test/reports.js';
import { tell } from './test/telling.js';
import type { Told } from './test/telling.js';

const read = async (pages: readonly PaperPage[], options?: ReadOptions): Promise<PaperReading> =>
  readPaper(paperOfPdf(await pdfOf(...pages)), options);
const told = async (pages: readonly PaperPage[], options?: ReadOptions): Promise<Told> =>
  tell(await read(pages, options));

const HEAD = 'It stands at the head of the paper, and nothing says whose name it is.';
const DEBT = 'Debt less cash is another figure than the net debt.';

describe('a quarterly report on a company', () => {
  it('reads twelve months beside the quarter, and what stands in a list of its own', async () => {
    expect(await told(REPORTS.company())).toEqual({
      kind: 'company_report in USD: Quarterly Report to Investors | Revenue | Adjusted EBITDA | Capital expenditures',
      names: [
        'fund = Example Growth Partners III, L.P., p1 "Fund: Example Growth Partners III, L.P."',
        `company ?= Trial Cedar Holdings, Inc., p1 "Trial Cedar Holdings, Inc.". ${HEAD}`,
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "Quarter ended June 30, 2026"',
        'revenue_ltm = 187.4 USD_M, p1 "Revenue 48.2 42.6 187.4"',
        'ebitda_ltm = 36.8 USD_M, p1 "Adjusted EBITDA 9.6 8.1 36.8"',
        'revenue_ltm_prior_year = 165.3 USD_M, p1 "Revenue 48.2 42.6 187.4 165.3"',
        'ebitda_ltm_prior_year = 31.2 USD_M, p1 "Adjusted EBITDA 9.6 8.1 36.8 31.2"',
        'enterprise_value = 405.0 USD_M, p2 "Enterprise value 405.0"',
        'net_debt = 91.5 USD_M, p1 "Net debt 91.5"',
        'cash = 12.5 USD_M, p1 "Cash and cash equivalents 12.5"',
        'total_equity = 313.5 USD_M, p2 "Total equity value 313.5"',
        'gross_debt = 104.0 USD_M, p1 "Total debt 104.0"',
        'capex_ltm = 5.2 USD_M, p1 "Capital expenditures 1.4 1.1 5.2"',
        'sponsor_ownership_pct = 0.625 PCT, p2 "Fund ownership (fully diluted) 62.5%"',
        'fund_fair_value = 195.9 USD_M, p2 "Fair value of investment 195.9"',
        'fund_cost = 120.0 USD_M, p2 "Cost of investment 120.0"',
        'headcount = 1240 COUNT, p2 "Employees 1,240"',
      ],
      missing: '',
      checks: [
        'yes EBITDA margin: 36.8 of EBITDA over 187.4 of revenue (in millions) is 19.6%, as the paper says.',
        'yes Debt less cash: 104.0 of debt - 12.5 of cash = 91.5, as the net debt says (in millions).',
        'yes Enterprise value less net debt: 405.0 of enterprise value - 91.5 of net debt = 313.5, as the total equity says (in millions).',
      ],
      notes: [],
    });
  });

  it('reads a slide with cards, a chart and comments beside its tables', async () => {
    expect(await told(REPORTS.companyDeck())).toEqual({
      kind: 'company_report in USD: Q2 2026 Quarterly Report to Investors | LTM Revenue | LTM Adj. EBITDA | Employees',
      names: [`company ?= Trial Cedar Holdings, Inc., p1 "Trial Cedar Holdings, Inc.". ${HEAD}`],
      figures: [
        'period_end = 2026-06-30 DATE, p2 "As of June 30, 2026"',
        'revenue_ltm = 187.4 USD_M, p1 "Revenue 42.6 47.0 48.2 165.3 187.4"',
        'ebitda_ltm = 36.8 USD_M, p1 "Adj. EBITDA 8.1 9.3 9.6 31.2 36.8"',
        'revenue_ltm_prior_year = 165.3 USD_M, p1 "Revenue 42.6 47.0 48.2 165.3"',
        'ebitda_ltm_prior_year = 31.2 USD_M, p1 "Adj. EBITDA 8.1 9.3 9.6 31.2"',
        'enterprise_value = 404.8 USD_M, p2 "Enterprise value 388.3 404.8"',
        'net_debt = 91.5 USD_M, p1 "Net debt 96.3 94.0 91.5"',
        'cash = 12.5 USD_M, p1 "Cash and equivalents 9.7 11.0 12.5"',
        'total_equity = 313.3 USD_M, p2 "Equity value 295.4 313.3"',
        'gross_debt = 104.0 USD_M, p1 "Total debt 106.0 105.0 104.0"',
        'capex_ltm = 5.2 USD_M, p1 "Capital expenditures 1.1 1.3 1.4 4.4 5.2"',
        'sponsor_ownership_pct = 0.625 PCT, p2 "Fund ownership 62.5% 62.5%"',
        'fund_fair_value = 195.8 USD_M, p2 "Fund fair value 184.6 195.8"',
        'fund_cost = 120.0 USD_M, p2 "Fund cost 120.0 120.0"',
        'headcount = 1240 COUNT, p1 "1,240"',
      ],
      missing: '',
      checks: [
        'yes Debt less cash: 104.0 of debt - 12.5 of cash = 91.5, as the net debt says (in millions).',
        'yes Enterprise value less net debt: 404.8 of enterprise value - 91.5 of net debt = 313.3, as the total equity says (in millions).',
      ],
      notes: [],
    });
  });

  it('takes its day from the columns when nothing else says one, and never from a plan', async () => {
    const said = await told([
      page((p) => {
        p.text('Trial Birch Foods, LLC');
        p.text('Consolidated Statement of Operations (USD in thousands)');
        p.stops([left(54), center(280), center(440)]);
        p.row('', 'Three Months Ended September 30,', 'Twelve Months Ended September 30,');
        p.stops([left(54), right(270), right(340), right(430), right(500), right(560)]);
        p.row('', '2026', '2025', '2026', '2025', '2027B');
        p.row('Net sales', '47,100', '41,000', '184,200', '160,100', '199,000');
        p.row('EBITDA', '9,600', '7,900', '36,900', '30,200', '41,000');
      }),
    ]);
    expect(said.figures).toEqual([
      'period_end = 2026-09-30 DATE, p1 "Three Months Ended September 30,"',
      'revenue_ltm = 184200 USD_K, p1 "Net sales 47,100 41,000 184,200"',
      'ebitda_ltm = 36900 USD_K, p1 "EBITDA 9,600 7,900 36,900"',
      'revenue_ltm_prior_year = 160100 USD_K, p1 "Net sales 47,100 41,000 184,200 160,100"',
      'ebitda_ltm_prior_year = 30200 USD_K, p1 "EBITDA 9,600 7,900 36,900 30,200"',
    ]);
  });

  it('leaves twelve months a gap when the paper has the quarter only', async () => {
    expect(await told(REPORTS.companyQuarter())).toEqual({
      kind: 'company_report in USD: Q2 2026 Operating Review | Net sales | EBITDA | Capital expenditures',
      names: [`company ?= Sample Juniper Foods LLC, p1 "Sample Juniper Foods LLC". ${HEAD}`],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "Balance sheet items as of June 30, 2026"',
        'revenue_ltm: none, p1 "Net sales 24,310". The paper gives revenue for the quarter and not for twelve months.',
        'ebitda_ltm: none, p1 "EBITDA 3,180". The paper gives EBITDA for the quarter and not for twelve months.',
        'net_debt = 21400 USD_K, p1 "Net debt 21,400"',
        'cash = 5120 USD_K, p1 "Cash 5,120"',
        'capex_ltm: none, p1 "Capital expenditures 410". The paper gives capital expenditure for the quarter and not for twelve months.',
        'headcount = 312 COUNT, p1 "Number of employees 312"',
      ],
      missing:
        'revenue_ltm_prior_year ebitda_ltm_prior_year enterprise_value total_equity gross_debt sponsor_ownership_pct fund_fair_value fund_cost',
      checks: [],
      notes: [],
    });
  });

  it('reads neither the budget nor the change, and is not sure between two kinds of EBITDA', async () => {
    expect(await told(REPORTS.companyPlan())).toEqual({
      kind: 'company_report in USD: Portfolio Company Report | Net revenue | EBITDA | Adjusted EBITDA',
      names: [`company ?= Example Fern Clinics, p1 "Example Fern Clinics". ${HEAD}`],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "Period end: 30 June 2026"',
        'revenue_ltm = 96400 USD_K, p1 "Net revenue 96,400"',
        'ebitda_ltm ?= 13900 USD_K, p1 "EBITDA 13,900". The paper also has "Adjusted EBITDA 15,650".',
        'revenue_ltm_prior_year = 88150 USD_K, p1 "Net revenue 96,400 99,000 (2.6%) 88,150"',
        'ebitda_ltm_prior_year ?= 12400 USD_K, p1 "EBITDA 13,900 15,200 (8.6%) 12,400". The paper also has "Adjusted EBITDA 15,650 16,400 (4.6%) 13,700".',
        `net_debt ?= 51500 USD_K, p1 "Net debt 51,500". ${DEBT}`,
        `cash ?= 6800 USD_K, p1 "Cash balance 6,800". ${DEBT}`,
        `gross_debt ?= 58000 USD_K, p1 "Gross debt 58,000". ${DEBT}`,
        'capex_ltm = 4300 USD_K, p1 "Capex 4,300"',
        'sponsor_ownership_pct = 0.700 PCT, p1 "Fund ownership 70.0%"',
      ],
      missing: 'enterprise_value total_equity fund_fair_value fund_cost headcount',
      checks: [
        'NO Debt less cash: 58,000 of debt - 6,800 of cash = 51,200, and the net debt says 51,500: 300 apart (in thousands).',
      ],
      notes: [],
    });
  });

  it('reads a net debt in brackets as the debt it is', async () => {
    expect(await told(REPORTS.companyBridge())).toEqual({
      kind: 'company_report in EUR: Quarterly Valuation Report | LTM Adjusted EBITDA | Enterprise value | Less: net debt',
      names: [
        `fund ?= Example Growth Partners III, L.P., p1 "Example Growth Partners III, L.P.". ${HEAD}`,
        `company ?= Example Birch Labs Corp., p1 "Example Birch Labs Corp.". ${HEAD}`,
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "As of 30 June 2026"',
        'ebitda_ltm = 24.0 (24000000), p1 "LTM Adjusted EBITDA 24.0"',
        'enterprise_value = 252.0 (252000000), p1 "Enterprise value 252.0"',
        'net_debt = 61.0 (61000000), p1 "Less: net debt (61.0)"',
        'total_equity = 188.0 (188000000), p1 "Equity value (100%) 188.0"',
        'sponsor_ownership_pct = 0.550 PCT, p1 "Fund ownership 55.0%"',
        'fund_fair_value = 103.4 (103400000), p1 "Fair value of the Fund\u2019s investment 103.4"',
        'fund_cost = 70.0 (70000000), p1 "Cost of investment 70.0"',
      ],
      missing:
        'revenue_ltm revenue_ltm_prior_year ebitda_ltm_prior_year cash gross_debt capex_ltm headcount',
      checks: [
        'yes Enterprise value less net debt: 252.0 of enterprise value - 61.0 of net debt - 3.0 of "Less: minority interests" = 188.0, as the total equity says (in millions).',
      ],
      notes: ['The paper is in EUR: its amounts are in that currency and not converted.'],
    });
  });
});

describe('a quarterly report on a fund', () => {
  it('reads the account, the returns before and after costs, and every company', async () => {
    expect(await told(REPORTS.fund())).toEqual({
      kind: 'fund_report in USD: Quarterly Report | Total commitments | Capital called to date | Distributions to date',
      names: [
        'fund = EXAMPLE GROWTH PARTNERS III, L.P., p1 "EXAMPLE GROWTH PARTNERS III, L.P."',
        'manager = Example Growth Management LLC, p1 "General Partner: Example Growth Management LLC"',
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "June 30, 2026"',
        'net_asset_value = 401.0 USD_M, p1 "Net asset value 401.0"',
        'total_commitments = 500.0 USD_M, p1 "Total commitments $500.0"',
        'called_to_date = 390.0 USD_M, p1 "Capital called to date 390.0"',
        'distributed_to_date = 86.0 USD_M, p1 "Distributions to date 86.0"',
        'unfunded = 110.0 USD_M, p1 "Unfunded commitments 110.0"',
        'net_irr = 0.162 PCT, p1 "IRR 21.4% 16.2%"',
        'gross_irr = 0.214 PCT, p1 "IRR 21.4%"',
        'tvpi = 1.25, p1 "TVPI 1.42x 1.25x"',
        'dpi = 0.22, p1 "DPI 0.22x"',
        'rvpi = 1.03, p1 "RVPI 1.03x"',
        'Trial Cedar Holdings: cost = 120.0 USD_M, p2 "Trial Cedar Holdings Mar-21 62.5% 120.0"; value = 195.9 USD_M, p2 "Trial Cedar Holdings Mar-21 62.5% 120.0 10.0 195.9"',
        'Sample Juniper Foods: cost = 75.0 USD_M, p2 "Sample Juniper Foods Oct-21 48.0% 75.0"; value = 82.5 USD_M, p2 "Sample Juniper Foods Oct-21 48.0% 75.0 0.0 82.5"',
        'Trial Harbor Software: cost = 90.0 USD_M, p2 "Trial Harbor Software Jun-22 55.0% 90.0"; value = 64.1 USD_M, p2 "Trial Harbor Software Jun-22 55.0% 90.0 76.0 64.1"',
        'Example Fern Clinics: cost = 60.0 USD_M, p2 "Example Fern Clinics Feb-24 70.0% 60.0"; value = 66.0 USD_M, p2 "Example Fern Clinics Feb-24 70.0% 60.0 \u2014 66.0"',
      ],
      missing: '',
      checks: [
        'yes Commitment less contributions: 500.0 committed - 390.0 paid in = 110.0, as the unfunded commitment says (in millions).',
        'yes DPI and RVPI make TVPI: 0.22 + 1.03 = 1.25, as the paper says.',
        'yes Multiples from the amounts: 0.22 distributed for each 1 called, and the paper says DPI 0.22; 1.03 of value left for each 1 called, and the paper says RVPI 1.03; 1.25 distributed and left for each 1 called, and the paper says TVPI 1.25.',
        'yes Schedule of investments: The 4 rows add up to the totals it prints: 345.0 of cost and 408.5 of value (in millions).',
      ],
      notes: [],
    });
  });

  it('names the company over each of its securities', async () => {
    expect(await told(REPORTS.fundNested())).toEqual({
      kind: 'fund_report in USD: Quarterly Report to Limited Partners | Capital commitments | Unfunded capital commitments | Net IRR since inception',
      names: ['fund = SAMPLE OAK BUYOUT FUND IV, L.P., p1 "SAMPLE OAK BUYOUT FUND IV, L.P."'],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "June 30, 2026"',
        'net_asset_value = 439600000 USD, p1 "Partners\u2019 capital, June 30, 2026 439,600,000"',
        'total_commitments = 600000000 USD, p1 "Capital commitments $ 600,000,000"',
        'unfunded = 165000000 USD, p1 "Unfunded capital commitments 165,000,000"',
        'net_irr = 0.148 PCT, p1 "Net IRR since inception 14.8%"',
        'Trial Maple Logistics, LLC [Class A units]: cost = 40000000 USD, p2 "Class A units 12.5% $ 40,000,000"; value = 55000000 USD, p2 "Class A units 12.5% $ 40,000,000 $ 55,000,000"',
        'Trial Maple Logistics, LLC [Senior note, 9.0%, due 2029]: cost = 20000000 USD, p2 "Senior note, 9.0%, due 2029 4.6 20,000,000"; value = 20000000 USD, p2 "Senior note, 9.0%, due 2029 4.6 20,000,000 20,000,000"',
        'Example Fern Clinics, Inc. [Preferred stock]: cost = 80000000 USD, p2 "Preferred stock 25.0 80,000,000"; value = 110000000 USD, p2 "Preferred stock 25.0 80,000,000 110,000,000"',
      ],
      missing: 'called_to_date distributed_to_date gross_irr tvpi dpi rvpi',
      checks: [
        'yes Schedule of investments: The 3 rows add up to the totals it prints: 140,000,000 of cost and 185,000,000 of value.',
      ],
      notes: [],
    });
  });

  it('reads names set around the figures of their row, and a schedule over two pages', async () => {
    expect(await told(REPORTS.fundWrapped())).toEqual({
      kind: 'fund_report in USD: Quarterly Report, June 30, 2026 | Total commitments | Capital called to date | TVPI',
      names: ['fund = Example Meadow Growth Fund V, L.P., p1 "Example Meadow Growth Fund V, L.P."'],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "Quarterly Report, June 30, 2026"',
        'net_asset_value = 312.0 USD_M, p1 "Net asset value $312.0 million"',
        'total_commitments = 300.0 USD_M, p1 "Total commitments $300.0 million"',
        'called_to_date = 240.0 USD_M, p1 "Capital called to date $240.0 million"',
        'net_irr = 0.125 PCT, p1 "IRR 18.0% 12.5%"',
        'gross_irr = 0.180 PCT, p1 "IRR 18.0%"',
        'tvpi = 1.30, p1 "TVPI 1.44x 1.30x"',
        'Trial Cedar Holdings: cost = 66.0 USD_M, p1 "Trial Cedar Holdings Services 62.5% 66.0"; value = 99.0 USD_M, p1 "Trial Cedar Holdings Services 62.5% 66.0 99.0"',
        'Sample Quartz Logistics: cost = 44.0 USD_M, p1 "Sample Quartz Transport 55.0% 44.0"; value = 71.5 USD_M, p1 "Sample Quartz Transport 55.0% 44.0 71.5"',
        'Example Alder Tools: cost = 39.2 USD_M, p1 "Example Alder Tools Industrials 48.0% 39.2"; value = 43.1 USD_M, p1 "Example Alder Tools Industrials 48.0% 39.2 43.1"',
        'Example Compass Security: cost = 33.0 USD_M, p2 "Example Compass Software 40.0% 33.0"; value = 52.2 USD_M, p2 "Example Compass Software 40.0% 33.0 52.2"',
        'Trial Harbor Payments: cost = 28.3 USD_M, p2 "Trial Harbor Payments Software 35.0% 28.3"; value = 38.9 USD_M, p2 "Trial Harbor Payments Software 35.0% 28.3 38.9"',
      ],
      missing: 'distributed_to_date unfunded dpi rvpi',
      checks: [
        'yes Schedule of investments: The 5 rows add up to the totals it prints: 210.5 of cost and 304.7 of value (in millions).',
      ],
      notes: [],
    });
  });

  it('reads figures in one column of a page of text, with dates over two lines', async () => {
    expect(await told(REPORTS.fundInColumns())).toEqual({
      kind: 'fund_report in EUR: Quarterly report to investors, second quarter 2026 | Commitments | Drawn down | Undrawn commitments',
      names: ['fund = Trial Meridian Partners III SCSp, p1 "Trial Meridian Partners III SCSp"'],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "30 June 2026"',
        'net_asset_value = 566.4 (566400000), p1 "Net asset value 566.4"',
        'total_commitments = 750.0 (750000000), p1 "Commitments 750.0"',
        'called_to_date = 512.3 (512300000), p1 "Drawn down 512.3"',
        'distributed_to_date = 148.9 (148900000), p1 "Distributed 148.9"',
        'unfunded = 237.7 (237700000), p1 "Undrawn commitments 237.7"',
        'net_irr = 0.151 PCT, p1 "Net IRR 15.1%"',
        'gross_irr = 0.224 PCT, p1 "Gross IRR 22.4%"',
        'tvpi = 1.40, p1 "TVPI 1.40x"',
        'dpi = 0.29, p1 "DPI 0.29x"',
        'Trial Cedar Holdings B.V.: cost = 61.2 (61200000), p2 "Trial Cedar Holdings B.V. Netherlands 2021 61.2"; value = 94.8 (94800000), p2 "Trial Cedar Holdings B.V. Netherlands 2021 61.2 - 94.8"',
        'Example Fern Clinics: cost = 55.4 (55400000), p2 "Example Fern Clinics Spain 2022 55.4"; value = 71.9 (71900000), p2 "Example Fern Clinics Spain 2022 55.4 12.1 71.9"',
        'Trial Harbor Software: cost = 66.1 (66100000), p2 "Trial Harbor Software Ireland 2023 66.1"; value = 97.2 (97200000), p2 "Trial Harbor Software Ireland 2023 66.1 - 97.2"',
        'Example Quartz Payments: cost = 52.4 (52400000), p2 "Example Quartz Payments Austria 2021 52.4"; value: none, p2 "Example Quartz Payments Austria 2021 52.4 136.8 -". The paper prints a dash here.',
      ],
      missing: 'rvpi',
      checks: [
        'yes Commitment less contributions: 750.0 committed - 512.3 paid in = 237.7, as the unfunded commitment says (in millions).',
        'yes Multiples from the amounts: 0.29 distributed for each 1 called, and the paper says DPI 0.29; 1.40 distributed and left for each 1 called, and the paper says TVPI 1.40.',
        'yes Schedule of investments: The 4 rows add up to the totals it prints: 235.1 of cost and 263.9 of value (in millions).',
      ],
      notes: ['The paper is in EUR: its amounts are in that currency and not converted.'],
    });
  });

  it('reads this fund out of a table of all the manager has', async () => {
    expect(await told(REPORTS.fundFamily())).toEqual({
      kind: 'fund_report in USD: Q2 2026 Fund Performance Report | Commitments | Contributed | Distributed',
      names: [
        'fund = Sample Oak Buyout Fund IV, L.P., p1 "Sample Oak Buyout Fund IV, L.P."',
        `manager ?= Sample Oak Capital Management LLC, p1 "Sample Oak Capital Management LLC". ${HEAD}`,
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "As of June 30, 2026"',
        'net_asset_value = 439.6 USD_M, p1 "Fund IV 2022 600.0 435.0 62.0 439.6"',
        'total_commitments = 600.0 USD_M, p1 "Fund IV 2022 600.0"',
        'called_to_date = 435.0 USD_M, p1 "Fund IV 2022 600.0 435.0"',
        'distributed_to_date = 62.0 USD_M, p1 "Fund IV 2022 600.0 435.0 62.0"',
        'net_irr = 0.148 PCT, p1 "Fund IV 2022 600.0 435.0 62.0 439.6 14.8%"',
        'tvpi = 1.15, p1 "Fund IV 2022 600.0 435.0 62.0 439.6 14.8% 1.15x"',
        'Trial Maple Logistics: cost = 190.0 USD_M, p1 "Trial Maple Logistics Business services 15-Mar-22 190.0"; value = 241.5 USD_M, p1 "Trial Maple Logistics Business services 15-Mar-22 190.0 241.5"',
        'Example Fern Clinics: cost = 140.0 USD_M, p1 "Example Fern Clinics Healthcare 2-Feb-24 140.0"; value = 151.0 USD_M, p1 "Example Fern Clinics Healthcare 2-Feb-24 140.0 151.0"',
        'Sample Tide Energy: cost = 78.0 USD_M, p1 "Sample Tide Energy Energy 30-Sep-24 78.0"; value = 55.0 USD_M, p1 "Sample Tide Energy Energy 30-Sep-24 78.0 55.0"',
      ],
      missing: 'unfunded gross_irr dpi rvpi',
      checks: [
        'yes Multiples from the amounts: 1.15 distributed and left for each 1 called, and the paper says TVPI 1.15.',
        'yes Schedule of investments: The 3 rows add up to the totals it prints: 408.0 of cost and 447.5 of value (in millions).',
      ],
      notes: [],
    });
  });

  it.each([
    ['Example Growth Partners III', 'Fund', []],
    ['Example Growth Partners III, L.P.', 'Fund name', []],
    ['Growth Partners III', 'Fund', ['Sample Harbor Fund IV', '$250,000,000', '$290,504,812']],
    ['Example Growth Partners III, L.P.', '', ['Total', '$1,500,000,000', '$1,581,009,624']],
  ])('reads the row of %s in a list under "%s"', async (name, head, other) => {
    const { figures, names } = await told([
      page((p) => {
        p.text('Example Growth Partners III, L.P.');
        p.text('Quarterly Report');
        p.text('June 30, 2026 (amounts in USD)');
        p.skip(8);
        const stops = [left(72), right(330), right(490)];
        const from = head === '' ? 1 : 0;
        p.rowAt(stops.slice(from), [head, 'Fund size', 'NAV'].slice(from));
        p.rowAt(stops, [name, '$1,250,000,000', '$1,290,504,812']);
        if (other.length > 0) p.rowAt(stops, other);
        // Under the list of this fund alone a return is its own; under a list of several it is nobody's.
        p.rowAt(stops, ['Net IRR', '18.1%']);
      }),
    ]);
    expect(names).toEqual([
      'fund = Example Growth Partners III, L.P., p1 "Example Growth Partners III, L.P."',
    ]);
    expect(figures).toEqual([
      'period_end = 2026-06-30 DATE, p1 "June 30, 2026"',
      `net_asset_value = 1290504812 USD, p1 "${name} $1,250,000,000 $1,290,504,812"`,
      `total_commitments = 1250000000 USD, p1 "${name} $1,250,000,000"`,
      ...(other.length > 0 ? [] : ['net_irr = 0.181 PCT, p1 "Net IRR 18.1%"']),
    ]);
  });

  it('says by how much the rows of a schedule miss its total', async () => {
    const why =
      '"Total" on page 1 does not add up: the 3 rows over it come to 75,000 of cost, 3,000 less than the 78,000 it says, and to 91,500 of value, 4,000 less than the 95,500 it says (in thousands).';
    const row = (company: string, cost: string, value: string): string => {
      const [first, both] = [`${company} ${cost},000`, `${company} ${cost},000 ${value}`];
      return `${company}: cost ?= ${cost}000 USD_K, p1 "${first}". ${why}; value ?= ${value.replace(',', '')} USD_K, p1 "${both}". ${why}`;
    };
    expect(await told(REPORTS.fundOff())).toEqual({
      kind: 'fund_report in USD: Fund Report: Second Quarter 2026 | Committed capital | Paid-in capital | Cumulative distributions',
      names: [
        'fund = Trial Harbor Capital Partners II, L.P., p1 "Trial Harbor Capital Partners II, L.P."',
      ],
      figures: [
        'period_end ?= 2026-06-30 DATE, p1 "Fund Report: Second Quarter 2026". The paper names the time and not the day it ends: Jun 30, 2026 is its last.',
        'net_asset_value = 99000 USD_K, p1 "Net asset value 99,000"',
        'total_commitments = 120000 USD_K, p1 "Committed capital 120,000"',
        'called_to_date = 84000 USD_K, p1 "Paid-in capital 84,000"',
        'distributed_to_date = 12000 USD_K, p1 "Cumulative distributions 12,000"',
        'net_irr = 0.097 PCT, p1 "Net IRR 9.7%"',
        'tvpi = 1.32, p1 "Net TVPI 1.32x"',
        row('Example Birch Labs', '30', '41,000'),
        row('Sample Tide Energy', '25', '22,500'),
        row('Trial Quill Media', '20', '28,000'),
      ],
      missing: 'unfunded gross_irr dpi rvpi',
      checks: [
        'yes Multiples from the amounts: 1.32 distributed and left for each 1 called, and the paper says TVPI 1.32.',
        `NO Schedule of investments: ${why}`,
      ],
      notes: [],
    });
  });
});

describe('what a report is held against', () => {
  const company = (rows: readonly (readonly string[])[]): readonly PaperPage[] => [
    page((p) => {
      p.text('Example Birch Labs Corp.');
      p.text('Company Report, June 30, 2026 ($ in thousands)');
      p.stops([left(72), right(430), right(540)]);
      p.row('', 'LTM Jun-26', 'LTM Jun-25');
      for (const row of rows) p.row(...row);
    }),
  ];

  it('is not sure of sales and earnings that do not make the margin printed under them', async () => {
    const { figures, checks } = await told(
      company([
        ['Revenue', '50,000', '45,000'],
        ['EBITDA', '9,000', '8,000'],
        ['EBITDA margin', '20.0%', '17.8%'],
      ]),
    );
    const WHY = 'The margin the paper prints is not what its revenue and EBITDA make.';
    expect(figures.slice(1)).toEqual([
      `revenue_ltm ?= 50000 USD_K, p1 "Revenue 50,000". ${WHY}`,
      `ebitda_ltm ?= 9000 USD_K, p1 "EBITDA 9,000". ${WHY}`,
      'revenue_ltm_prior_year = 45000 USD_K, p1 "Revenue 50,000 45,000"',
      'ebitda_ltm_prior_year = 8000 USD_K, p1 "EBITDA 9,000 8,000"',
    ]);
    expect(checks).toEqual([
      'NO EBITDA margin: 9,000 of EBITDA over 50,000 of revenue (in thousands) is 18.0%, and the paper says 20.0%.',
    ]);
  });

  it('takes a figure without a remark before one with it, and says what the remark is', async () => {
    const { figures } = await told(
      company([
        ['EBITDA (pre-IFRS 16)', '9,000', '8,000'],
        ['Net debt (excluding leases)', '11,000', '9,000'],
        ['Net debt', '12,000', '10,000'],
      ]),
    );
    const WHY = 'Its label says more than is known here: "pre-IFRS 16".';
    expect(figures.slice(1)).toEqual([
      `ebitda_ltm ?= 9000 USD_K, p1 "EBITDA (pre-IFRS 16) 9,000". ${WHY}`,
      `ebitda_ltm_prior_year ?= 8000 USD_K, p1 "EBITDA (pre-IFRS 16) 9,000 8,000". ${WHY}`,
      'net_debt = 12000 USD_K, p1 "Net debt 12,000"',
    ]);
  });

  it('knows cash in hand from debt by the sum, whatever the brackets say', async () => {
    const { figures, checks } = await told(
      company([
        ['Enterprise value', '100,000', '90,000'],
        ['Net debt', '(12,000)', '4,000'],
        ['Equity value', '112,000', '86,000'],
      ]),
    );
    expect(figures.slice(1)).toEqual([
      'enterprise_value = 100000 USD_K, p1 "Enterprise value 100,000"',
      'net_debt = -12000 USD_K, p1 "Net debt (12,000)"',
      'total_equity = 112000 USD_K, p1 "Equity value 112,000"',
    ]);
    expect(checks).toEqual([
      'yes Enterprise value less net debt: 100,000 of enterprise value + 12,000 of net debt = 112,000, as the total equity says (in thousands).',
    ]);
  });

  it('turns a debt in brackets round when only that makes the sum', async () => {
    const { figures } = await told(
      company([
        ['Enterprise value', '100,000', '90,000'],
        ['Net debt', '(12,000)', '(4,000)'],
        ['Equity value', '88,000', '86,000'],
      ]),
    );
    expect(figures[2]).toBe('net_debt = 12000 USD_K, p1 "Net debt (12,000)"');
  });

  it('takes what was spent for an amount, though cash flows print it in brackets', async () => {
    const { figures } = await told(
      company([
        ['Cash from operations', '6,100', '5,400'],
        ['Capital expenditures', '(2,380)', '(2,010)'],
      ]),
    );
    expect(figures.slice(1)).toEqual(['capex_ltm = 2380 USD_K, p1 "Capital expenditures (2,380)"']);
  });

  it('joins a word that cannot stand alone with the line under it', async () => {
    const { figures } = await told(
      company([
        ['Revenue', '50,000', '45,000'],
        ['LTM adjusted', '9,000', '8,000'],
        ['EBITDA'],
        ['Total debt', '12,000', '10,000'],
      ]),
    );
    expect(figures.slice(3)).toEqual([
      'revenue_ltm_prior_year = 45000 USD_K, p1 "Revenue 50,000 45,000"',
      'ebitda_ltm_prior_year = 8000 USD_K, p1 "LTM adjusted 9,000 8,000"',
      'gross_debt = 12000 USD_K, p1 "Total debt 12,000"',
    ]);
    expect(figures[2]).toBe('ebitda_ltm = 9000 USD_K, p1 "LTM adjusted 9,000"');
  });

  it('knows the signs of debt and cash by what the two make', async () => {
    const debtOf = async (...rows: (readonly string[])[]): Promise<string[]> =>
      (await told(company(rows), { as: 'company_report' })).figures.slice(1);
    // Cash is taken off.
    expect(
      await debtOf(
        ['Total debt', '112,500', ''],
        ['Cash', '(12,000)', ''],
        ['Net debt', '100,500', ''],
      ),
    ).toEqual([
      'net_debt = 100500 USD_K, p1 "Net debt 100,500"',
      'cash = 12000 USD_K, p1 "Cash (12,000)"',
      'gross_debt = 112500 USD_K, p1 "Total debt 112,500"',
    ]);
    // What is owed is printed below nought.
    expect(
      await debtOf(
        ['Cash', '12,000', ''],
        ['Total debt', '(112,500)', ''],
        ['Net debt', '(100,500)', ''],
      ),
    ).toEqual([
      'net_debt = 100500 USD_K, p1 "Net debt (100,500)"',
      'cash = 12000 USD_K, p1 "Cash 12,000"',
      'gross_debt = 112500 USD_K, p1 "Total debt (112,500)"',
    ]);
    // There is more cash than debt.
    expect(
      await debtOf(
        ['Total debt', '45,000', ''],
        ['Cash', '57,400', ''],
        ['Net debt', '(12,400)', ''],
      ),
    ).toEqual([
      'net_debt = -12400 USD_K, p1 "Net debt (12,400)"',
      'cash = 57400 USD_K, p1 "Cash 57,400"',
      'gross_debt = 45000 USD_K, p1 "Total debt 45,000"',
    ]);
  });

  it('goes by the word in brackets where a line may be debt or cash, and is not sure without one', async () => {
    const netDebt = async (label: string, figure: string): Promise<string | undefined> =>
      (await told(company([[label, figure, '']]), { as: 'company_report' })).figures[1];
    const WHY = 'The paper prints it in brackets, which may mean cash in hand or a debt.';
    expect(await netDebt('Net debt / (net cash)', '(12,400)')).toBe(
      'net_debt = -12400 USD_K, p1 "Net debt / (net cash) (12,400)"',
    );
    expect(await netDebt('Net debt/(cash)', '12,400')).toBe(
      'net_debt = 12400 USD_K, p1 "Net debt/(cash) 12,400"',
    );
    expect(await netDebt('Net (debt) / cash', '(12,400)')).toBe(
      'net_debt = 12400 USD_K, p1 "Net (debt) / cash (12,400)"',
    );
    expect(await netDebt('Net cash / (debt)', '12,400')).toBe(
      'net_debt = -12400 USD_K, p1 "Net cash / (debt) 12,400"',
    );
    expect(await netDebt('Net debt', '(12,400)')).toBe(
      `net_debt ?= -12400 USD_K, p1 "Net debt (12,400)". ${WHY}`,
    );
  });
});

describe('a report that gives our own part as well', () => {
  const OURS = 'It is our own part, and the paper does not give the whole fund\u2019s.';
  const HALVES =
    'The report gives our own figures beside the fund\u2019s. Read it as a capital account statement for those.';
  const TITLE = 'Quarterly Report to Limited Partners';
  const report = (heads: readonly string[], rows: readonly (readonly string[])[]): PaperPage[] => [
    page((p) => {
      p.text('Example Growth Partners III, L.P.');
      p.text(TITLE);
      p.text('June 30, 2026');
      p.skip(8);
      p.stops([
        left(72),
        ...heads.map((_head, index) => right(540 - (heads.length - 1 - index) * 110)),
      ]);
      p.row('', ...heads);
      for (const row of rows) p.row(...row);
    }),
  ];
  const ROWS = [
    ['Commitments', '$200,000,000', '$5,000,000'],
    ['Contributions to date', '$120,000,000', '$3,000,000'],
    ['Distributions to date', '$20,000,000', '$500,000'],
    ['Unfunded commitment', '$80,000,000', '$2,000,000'],
    ['Net asset value', '$132,000,000', '$3,300,000'],
    ['Net IRR', '12.5%', '12.1%'],
    ['TVPI', '1.27x', '1.27x'],
  ] as const;

  it('answers the fund\u2019s and not ours, and says that ours are there', async () => {
    const { kind, figures, notes } = await told(report(['Total fund', 'Your share'], ROWS));
    expect(kind).toBe(
      `fund_report in USD: ${TITLE} | Commitments | Contributions to date | Distributions to date`,
    );
    expect(figures).toEqual([
      'period_end = 2026-06-30 DATE, p1 "June 30, 2026"',
      'net_asset_value = 132000000 USD, p1 "Net asset value $132,000,000"',
      'total_commitments = 200000000 USD, p1 "Commitments $200,000,000"',
      'called_to_date = 120000000 USD, p1 "Contributions to date $120,000,000"',
      'distributed_to_date = 20000000 USD, p1 "Distributions to date $20,000,000"',
      'unfunded = 80000000 USD, p1 "Unfunded commitment $80,000,000"',
      'net_irr = 0.125 PCT, p1 "Net IRR 12.5%"',
      'tvpi = 1.27, p1 "TVPI 1.27x"',
    ]);
    expect(notes).toEqual([HALVES]);
  });

  it('gives ours when it is read as a capital account statement, as the note says', async () => {
    const { kind, figures } = await told(report(['Total fund', 'Your share'], ROWS), {
      as: 'capital_account',
    });
    expect(kind).toBe(`capital_account in USD: ${TITLE}`);
    expect(figures).toEqual([
      'period_end = 2026-06-30 DATE, p1 "June 30, 2026"',
      'total_commitment = 5000000 USD, p1 "Commitments $200,000,000 $5,000,000"',
      'contributions_to_date = 3000000 USD, p1 "Contributions to date $120,000,000 $3,000,000"',
      'distributions_to_date = 500000 USD, p1 "Distributions to date $20,000,000 $500,000"',
      'unfunded_commitment = 2000000 USD, p1 "Unfunded commitment $80,000,000 $2,000,000"',
      'ending_capital_balance = 3300000 USD, p1 "Net asset value $132,000,000 $3,300,000"',
      'net_irr = 0.121 PCT, p1 "Net IRR 12.5% 12.1%"',
      'tvpi = 1.27, p1 "TVPI 1.27x 1.27x"',
    ]);
  });

  it('is our account when every figure in it is ours', async () => {
    const { kind, figures } = await told(
      report(
        ['Your share'],
        ROWS.map(([label, , own]) => [label, own]),
      ),
    );
    expect(kind).toBe(
      `capital_account in USD: ${TITLE} | Commitments | Contributions to date | Distributions to date`,
    );
    expect(figures).toEqual([
      'period_end = 2026-06-30 DATE, p1 "June 30, 2026"',
      'total_commitment = 5000000 USD, p1 "Commitments $5,000,000"',
      'contributions_to_date = 3000000 USD, p1 "Contributions to date $3,000,000"',
      'distributions_to_date = 500000 USD, p1 "Distributions to date $500,000"',
      'unfunded_commitment = 2000000 USD, p1 "Unfunded commitment $2,000,000"',
      'ending_capital_balance = 3300000 USD, p1 "Net asset value $3,300,000"',
      'net_irr = 0.121 PCT, p1 "Net IRR 12.1%"',
      'tvpi = 1.27, p1 "TVPI 1.27x"',
    ]);
  });

  it('tells the two apart in one column, and leaves a gap where only ours is given', async () => {
    const { kind, figures, notes } = await told([
      slipOf(
        ['Quarterly Report', 'June 30, 2026'],
        [
          ['Net asset value', '$132,000,000'],
          ['Total commitments', '$200,000,000'],
          ['Distributions to date', '$20,000,000'],
          ['Your commitment', '$5,000,000'],
          ['Your share of net asset value', '$3,300,000'],
          ['Your contributions to date', '$3,000,000'],
        ],
      ),
    ]);
    expect(kind).toBe(
      'fund_report in USD: Quarterly Report | Total commitments | Distributions to date | Your contributions to date',
    );
    expect(figures).toEqual([
      'period_end = 2026-06-30 DATE, p1 "June 30, 2026"',
      'net_asset_value = 132000000 USD, p1 "Net asset value $132,000,000"',
      'total_commitments = 200000000 USD, p1 "Total commitments $200,000,000"',
      `called_to_date: none, p1 "Your contributions to date $3,000,000". ${OURS}`,
      'distributed_to_date = 20000000 USD, p1 "Distributions to date $20,000,000"',
    ]);
    expect(notes).toEqual([HALVES]);
  });

  it('knows a fund\u2019s report by its value, its commitments and what it called', async () => {
    const { kind, figures } = await told([
      slipOf(
        ['Quarterly Report', 'June 30, 2026'],
        [
          ['Net asset value', '$132,000,000'],
          ['Total commitments', '$200,000,000'],
          ['Contributions to date', '$120,000,000'],
        ],
      ),
    ]);
    expect(kind).toBe(
      'fund_report in USD: Quarterly Report | Total commitments | Contributions to date | Net asset value',
    );
    expect(figures).toEqual([
      'period_end = 2026-06-30 DATE, p1 "June 30, 2026"',
      'net_asset_value = 132000000 USD, p1 "Net asset value $132,000,000"',
      'total_commitments = 200000000 USD, p1 "Total commitments $200,000,000"',
      'called_to_date = 120000000 USD, p1 "Contributions to date $120,000,000"',
    ]);
  });
});
