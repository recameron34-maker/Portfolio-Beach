import { describe, expect, it } from 'vitest';
import { paperOfPdf } from './paper.js';
import { readPaper } from './read.js';
import type { ReadOptions } from './read.js';
import type { PaperReading } from './reading.js';
import { center, left, page, pdfOf, right, slipOf } from './test/papers.js';
import type { Page, PaperPage } from './test/papers.js';
import { STATEMENTS } from './test/statements.js';
import { tell } from './test/telling.js';
import type { Told } from './test/telling.js';

const read = async (pages: readonly PaperPage[], options?: ReadOptions): Promise<PaperReading> =>
  readPaper(paperOfPdf(await pdfOf(...pages)), options);
const told = async (pages: readonly PaperPage[], options?: ReadOptions): Promise<Told> =>
  tell(await read(pages, options));

const HEAD = 'It stands at the head of the paper, and nothing says whose name it is.';
const NO_FIRST_DAY = 'The paper names the time ended Jun 30, 2026 and not its first day.';
const AFTER_COSTS = 'The paper gives it after fees and costs.';
const FEES_IN_PARTS = 'The paper gives fees and expenses on lines of their own and no total.';
const TWO_ACCOUNTS =
  'The statement lists 2 accounts, Sample Beach Co-Invest I, L.P. and Sample Beach Co-Invest II, L.P., and does not say which is ours.';
const PLURAL =
  'The title is the one of a whole vehicle\u2019s account, and nothing on the paper says which investor it is for.';
const UNTITLED =
  'No title says that this is the account of one investor, and the paper names none.';
const WHOLE_ONLY =
  'The balances are those of the whole vehicle, and the paper gives neither our share nor our own account.';
const NO_SUM = 'The lines between the two balances do not add up.';
const NO_CURRENCY = 'The paper does not name its currency.';
const TWO_COLUMNS =
  'Two columns could both be ours, and nothing over them says which: "Beginning balance 1,000,000" in one, "Beginning balance 1,000,000 800,000" in the other.';

describe('a capital account statement', () => {
  it('reads headings whose letters are set apart, and quotes them as the page has them', async () => {
    const reading = await told([
      page(
        (p) => {
          const looks = { size: 9, apart: 2 };
          p.text('CAPITAL ACCOUNT', { size: 14, apart: 4 });
          p.text('EXAMPLE JUNIPER GROWTH FUND IV, L.P.', looks);
          p.text('INVESTOR', looks);
          p.text('Sample Beach Co-Invest I, L.P.');
          p.text('QUARTER ENDED SEPTEMBER 30, 2026', looks);
          p.rowAt(
            [left(72), right(400), right(520)],
            ['U.S. DOLLARS', 'THIS QUARTER', 'YEAR TO DATE'],
            looks,
          );
          p.row('Opening balance', '8,000,000', '7,100,000');
          p.row('Contributions', '250,000', '900,000');
          p.row('Net gain', '80,000', '330,000');
          p.row('Closing balance', '8,330,000', '8,330,000');
        },
        { stops: [left(72), right(400), right(520)] },
      ),
    ]);
    expect(reading.names).toEqual([
      'fund = EXAMPLE JUNIPER GROWTH FUND IV, L.P., p1 "E X A M P L E J U N I P E R G R O W T H F U N D I V , L . P ."',
      'investor = Sample Beach Co-Invest I, L.P., p1 "I N V E S T O R Sample Beach Co-Invest I, L.P."',
    ]);
    expect(reading.figures.slice(0, 5)).toEqual([
      'period_end = 2026-09-30 DATE, p1 "Q U A R T E R E N D E D S E P T E M B E R 3 0 , 2 0 2 6"',
      'beginning_capital_balance = 8000000 USD, p1 "Opening balance 8,000,000"',
      'contributions_in_period = 250000 USD, p1 "Contributions 250,000"',
      'net_gain_loss = 80000 USD, p1 "Net gain 80,000"',
      'ending_capital_balance = 8330000 USD, p1 "Closing balance 8,330,000"',
    ]);
  });

  it('reads one column, with the commitment under it', async () => {
    expect(await told(STATEMENTS.oneColumn())).toEqual({
      kind: 'capital_account in USD: Capital Account Statement',
      names: [
        'fund = Example Growth Partners III, L.P., p1 "Example Growth Partners III, L.P."',
        'investor = Sample Beach Co-Invest I, L.P., p1 "Investor: Sample Beach Co-Invest I, L.P."',
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "For the quarter ended June 30, 2026"',
        'total_commitment = 25000000 USD, p1 "Total commitment $25,000,000"',
        'contributions_to_date = 19500000 USD, p1 "Contributions since inception 19,500,000"',
        'distributions_to_date = 4300000 USD, p1 "Distributions since inception 4,300,000"',
        'unfunded_commitment = 5500000 USD, p1 "Unfunded commitment $5,500,000"',
        'beginning_capital_balance = 18250000 USD, p1 "Beginning capital account balance, April 1, 2026 $18,250,000"',
        'contributions_in_period = 1750000 USD, p1 "Capital contributions 1,750,000"',
        'distributions_in_period = 800000 USD, p1 "Distributions (800,000)"',
        'net_gain_loss: none. The paper gives the gain in parts and no total: Management fees -75,000, Partnership expenses -12,500, Net realized gain 310,000 and Net change in unrealized appreciation 627,500, together 850,000.',
        'ending_capital_balance = 20050000 USD, p1 "Ending capital account balance, June 30, 2026 $20,050,000"',
        'period_start = 2026-04-01 DATE, p1 "Beginning capital account balance, April 1, 2026 $18,250,000"',
        `fees_in_period: none. ${FEES_IN_PARTS}`,
        'management_fees = 75000 USD, p1 "Management fees (75,000)"',
        'partnership_expenses = 12500 USD, p1 "Partnership expenses (12,500)"',
        'realized_gain = 310000 USD, p1 "Net realized gain 310,000"',
        'unrealized_gain = 627500 USD, p1 "Net change in unrealized appreciation 627,500"',
      ],
      missing:
        'investor_share_pct investment_income carried_interest recallable_to_date net_irr tvpi dpi rvpi',
      checks: [
        'yes Opening to closing balance: 18,250,000 at the start + 1,750,000 contributed - 800,000 distributed + 850,000 of gains, income and costs = 20,050,000, as the paper says.',
        'yes Commitment less contributions: 25,000,000 committed - 19,500,000 paid in = 5,500,000, as the unfunded commitment says.',
      ],
      notes: [],
    });
  });

  it('reads the quarter beside the year and the time since inception', async () => {
    expect(await told(STATEMENTS.threePeriods())).toEqual({
      kind: 'capital_account in USD: Statement of Changes in Partner\u2019s Capital',
      names: [
        'fund = EXAMPLE GROWTH PARTNERS III, L.P., p1 "EXAMPLE GROWTH PARTNERS III, L.P."',
        'investor = Sample Beach Co-Invest I, L.P., p1 "Limited Partner: Sample Beach Co-Invest I, L.P."',
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "As of June 30, 2026"',
        'total_commitment = 25000000 USD, p1 "Commitment $25,000,000"',
        'contributions_to_date = 19500000 USD, p1 "Contributions 1,750,000 3,000,000 19,500,000"',
        'distributions_to_date = 4300000 USD, p1 "Distributions (800,000) (1,250,000) (4,300,000)"',
        'unfunded_commitment = 5500000 USD, p1 "Remaining commitment $5,500,000"',
        'beginning_capital_balance = 18250000 USD, p1 "Net asset value, beginning of period 18,250,000"',
        'contributions_in_period = 1750000 USD, p1 "Contributions 1,750,000"',
        'distributions_in_period = 800000 USD, p1 "Distributions (800,000)"',
        'net_gain_loss: none. The paper gives the gain in parts and no total: Net investment loss -87,500, Net realized gain (loss) 310,000 and Net unrealized gain (loss) 627,500, together 850,000.',
        'ending_capital_balance = 20050000 USD, p1 "Net asset value, end of period $20,050,000"',
        `investment_income ?= -87500 USD, p1 "Net investment loss (87,500)". ${AFTER_COSTS}`,
        'realized_gain = 310000 USD, p1 "Net realized gain (loss) 310,000"',
        'unrealized_gain = 627500 USD, p1 "Net unrealized gain (loss) 627,500"',
      ],
      missing:
        'investor_share_pct period_start fees_in_period management_fees partnership_expenses carried_interest recallable_to_date net_irr tvpi dpi rvpi',
      checks: [
        'yes Opening to closing balance: 18,250,000 at the start + 1,750,000 contributed - 800,000 distributed + 850,000 of gains, income and costs = 20,050,000, as the paper says.',
        'yes One closing balance in every column: The 3 columns that end on this day all close on 20,050,000.',
        'yes Commitment less contributions: 25,000,000 committed - 19,500,000 paid in = 5,500,000, as the unfunded commitment says.',
      ],
      notes: [],
    });
  });

  it('reads our own column beside the whole fund', async () => {
    expect(await told(STATEMENTS.besideTheFund())).toEqual({
      kind: 'capital_account in USD: Partner Capital Statement',
      names: [
        'fund = Sample Oak Buyout Fund IV, L.P., p1 "Sample Oak Buyout Fund IV, L.P."',
        'investor = Sample Beach Co-Invest I, L.P., p1 "Co-Invest I, L.P."',
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "For the period April 1, 2026 through June 30, 2026"',
        'total_commitment = 15000000 USD, p1 "Capital commitments $ 600,000,000 $ 15,000,000"',
        'unfunded_commitment = 4125000 USD, p1 "Unfunded capital commitments $ 165,000,000 $ 4,125,000"',
        'beginning_capital_balance = 10300000 USD, p1 "Capital balance at April 1, 2026 $ 412,000,000 $ 10,300,000"',
        'contributions_in_period = 750000 USD, p1 "Capital contributions 30,000,000 750,000"',
        'distributions_in_period = 300000 USD, p1 "Capital distributions (12,000,000) (300,000)"',
        'net_gain_loss = 240000 USD, p1 "Net increase in partners\u2019 capital from operations 9,600,000 240,000"',
        'ending_capital_balance = 10990000 USD, p1 "Capital balance at June 30, 2026 $ 439,600,000 $ 10,990,000"',
        'investor_share_pct: none. The paper prints a share, "Ownership percentage 2.50%", beside balances that are taken as our own.',
        'period_start = 2026-04-01 DATE, p1 "For the period April 1, 2026"',
      ],
      missing:
        'contributions_to_date distributions_to_date fees_in_period management_fees partnership_expenses investment_income realized_gain unrealized_gain carried_interest recallable_to_date net_irr tvpi dpi rvpi',
      checks: [
        'yes Opening to closing balance: 10,300,000 at the start + 750,000 contributed - 300,000 distributed + 240,000 of net gain = 10,990,000, as the paper says.',
      ],
      notes: [
        'The paper prints a share, "Ownership percentage 2.50%", beside balances that are taken as our own.',
      ],
    });
  });

  it('reads two owners with three times each', async () => {
    expect(await told(STATEMENTS.ownersAndPeriods())).toEqual({
      kind: 'capital_account in USD: Capital Account Statement for the period ended 30 June 2026',
      names: [
        'fund = Trial Harbor Capital Partners II, L.P., p1 "Trial Harbor Capital Partners II, L.P."',
        'investor = Sample Beach Co-Invest I, p1 "Investor name: Sample Beach Co-Invest I"',
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "Capital Account Statement for the period ended 30 June 2026"',
        'total_commitment = 6000000 USD, p1 "Commitment 6,000,000"',
        'contributions_to_date = 4200000 USD, p1 "Capital called 500,000 900,000 4,200,000"',
        'distributions_to_date = 600000 USD, p1 "Distributions (100,000) (200,000) (600,000)"',
        'unfunded_commitment = 1800000 USD, p1 "Undrawn commitment 1,800,000"',
        'beginning_capital_balance = 4000000 USD, p1 "Opening NAV 4,000,000"',
        'contributions_in_period = 500000 USD, p1 "Capital called 500,000"',
        'distributions_in_period = 100000 USD, p1 "Distributions (100,000)"',
        'net_gain_loss = 150000 USD, p1 "Net gain 150,000"',
        'ending_capital_balance = 4550000 USD, p1 "Closing NAV 4,550,000"',
      ],
      missing:
        'investor_share_pct period_start fees_in_period management_fees partnership_expenses investment_income realized_gain unrealized_gain carried_interest recallable_to_date net_irr tvpi dpi rvpi',
      checks: [
        'yes Opening to closing balance: 4,000,000 at the start + 500,000 contributed - 100,000 distributed + 150,000 of net gain = 4,550,000, as the paper says.',
        'yes One closing balance in every column: The 3 columns that end on this day all close on 4,550,000.',
        'yes Commitment less contributions: 6,000,000 committed - 4,200,000 paid in = 1,800,000, as the unfunded commitment says.',
      ],
      notes: [],
    });
  });

  const OURS = 'Sample Beach Co-Invest I, L.P.';
  it.each([
    ['All Investors', OURS, 1],
    [OURS, 'All Investors', 0],
    ['Total Fund', OURS, 1],
    ['General Partner', OURS, 1],
    ['Prior Year', 'Current Year', 1],
    ['Current Year', 'Prior Year', 0],
    ['2025', '2026', 1],
    ['June 30, 2025', 'June 30, 2026', 1],
  ])('reads the quarter and the year under "%s" and "%s"', async (one, other, ours) => {
    // The other side's figures are all of another size, so that none of them passes for ours.
    const rows: [string, string[], string[]][] = [
      ['Beginning balance', ['368,400', '340,000'], ['18,420,000', '17,000,000']],
      ['Contributions', ['40,000', '60,000'], ['2,000,000', '3,000,000']],
      ['Distributions', ['(7,000)', '(10,000)'], ['(350,000)', '(500,000)']],
      ['Net gain', ['17,400', '28,800'], ['870,000', '1,440,000']],
      ['Ending balance', ['418,800', '418,800'], ['20,940,000', '20,940,000']],
    ];
    const { figures } = await told([
      page(
        (p) => {
          p.text('Example Granite Fund II, L.P.');
          p.text('Capital Account Statement');
          p.text(`Investor: ${OURS}`);
          p.text('For the quarter ended June 30, 2026 (in U.S. dollars)');
          p.skip(8);
          p.rowAt([center(305), center(465)], [one, other]);
          p.row('', 'Quarter', 'Year', 'Quarter', 'Year');
          for (const [name, theirs, own] of rows)
            p.row(name, ...(ours === 0 ? [...own, ...theirs] : [...theirs, ...own]));
        },
        { stops: [left(72), right(290), right(370), right(450), right(530)] },
      ),
    ]);
    expect(figures.map((figure) => figure.replace(/,.*| p1.*/, ''))).toEqual([
      'period_end = 2026-06-30 DATE',
      'beginning_capital_balance = 18420000 USD',
      'contributions_in_period = 2000000 USD',
      'distributions_in_period = 350000 USD',
      'net_gain_loss = 870000 USD',
      'ending_capital_balance = 20940000 USD',
      'period_start: none. The paper names the time ended Jun 30',
    ]);
  });

  it('reads this quarter and not the one before, and money out without a sign', async () => {
    expect(await told(STATEMENTS.twoQuarters())).toEqual({
      kind: 'capital_account in USD: Quarterly Investor Statement',
      names: [
        'fund = Example Lantern Secondaries Fund, L.P., p1 "Example Lantern Secondaries Fund, L.P."',
        'investor = Sample Beach Co-Invest I, L.P., p1 "Account: Sample Beach Co-Invest I, L.P."',
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "Quarter ended June 30, 2026"',
        'total_commitment = 10000000 USD, p1 "Total commitment 10,000,000"',
        'contributions_to_date = 8600000 USD, p1 "Cumulative contributions 8,600,000"',
        'distributions_to_date = 2050000 USD, p1 "Cumulative distributions 2,050,000"',
        'unfunded_commitment = 1400000 USD, p1 "Unfunded commitment 1,400,000"',
        'beginning_capital_balance = 7400000 USD, p1 "Opening balance 7,400,000"',
        'contributions_in_period = 200000 USD, p1 "Contributions 200,000"',
        'distributions_in_period = 350000 USD, p1 "Distributions 350,000"',
        'net_gain_loss = 180000 USD, p1 "Net income (loss) 180,000"',
        'ending_capital_balance = 7430000 USD, p1 "Closing balance 7,430,000"',
        `period_start: none. ${NO_FIRST_DAY}`,
      ],
      missing:
        'investor_share_pct fees_in_period management_fees partnership_expenses investment_income realized_gain unrealized_gain carried_interest recallable_to_date net_irr tvpi dpi rvpi',
      checks: [
        'yes Opening to closing balance: 7,400,000 at the start + 200,000 contributed - 350,000 distributed + 180,000 of net gain = 7,430,000, as the paper says.',
        'yes Commitment less contributions: 10,000,000 committed - 8,600,000 paid in = 1,400,000, as the unfunded commitment says.',
      ],
      notes: [],
    });
  });

  it('reads thousands, a sign in a cell of its own, dots and footnotes', async () => {
    expect(await told(STATEMENTS.inThousands())).toEqual({
      kind: 'capital_account in USD: Statement of Partner\u2019s Capital Account',
      names: [
        'fund = Sample Quarry Credit Fund II, L.P., p1 "Sample Quarry Credit Fund II, L.P."',
        'investor = Sample Beach Co-Invest I, L.P., p1 "Partner: Sample Beach Co-Invest I, L.P."',
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "June 30, 2026"',
        'total_commitment = 9000 USD_K, p1 "Total capital commitment $ 9,000"',
        'unfunded_commitment = 2150 USD_K, p1 "Uncalled capital commitment (3) $ 2,150"',
        'beginning_capital_balance = 6120 USD_K, p1 "Partner\u2019s capital, beginning of quarter . . . . . . . . . . . . . $ 6,120"',
        'contributions_in_period = 480 USD_K, p1 "Contributions (1) . . . . . . . . . . . . . . . . . . . . . . . . . . . 480"',
        'distributions_in_period = 225 USD_K, p1 "Distributions (2) . . . . . . . . . . . . . . . . . . . . . . . . . . . (225)"',
        'net_gain_loss: none. The paper gives the gain in parts and no total: Management fee -23, Interest income 141 and Unrealized loss on investments -58, together 60 (in thousands).',
        'ending_capital_balance = 6435 USD_K, p1 "Partner\u2019s capital, end of quarter . . . . . . . . . . . . . . . . . $ 6,435"',
        'management_fees = 23 USD_K, p1 "Management fee . . . . . . . . . . . . . . . . . . . . . . . . . . . . (23)"',
        'investment_income = 141 USD_K, p1 "Interest income . . . . . . . . . . . . . . . . . . . . . . . . . . . . 141"',
        'unrealized_gain = -58 USD_K, p1 "Unrealized loss on investments . . . . . . . . . . . . . . . (58)"',
      ],
      missing:
        'contributions_to_date distributions_to_date investor_share_pct period_start fees_in_period partnership_expenses realized_gain carried_interest recallable_to_date net_irr tvpi dpi rvpi',
      checks: [
        'yes Opening to closing balance: 6,120 at the start + 480 contributed - 225 distributed + 60 of gains, income and costs = 6,435, as the paper says (in thousands).',
      ],
      notes: [],
    });
  });

  it('reads euros written the European way, and does not call them dollars', async () => {
    expect(await told(STATEMENTS.inEuros())).toEqual({
      kind: 'capital_account in EUR: Capital Account Statement',
      names: [
        'fund = Example Nordic Fund II SCSp, p1 "Example Nordic Fund II SCSp"',
        'investor = Sample Beach Co-Invest I, p1 "Investor: Sample Beach Co-Invest I"',
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "Reporting period: 01.04.2026 - 30.06.2026"',
        'total_commitment = 20000000.00 (20000000), p1 "Commitment 20.000.000,00"',
        'contributions_to_date = 11800000.00 (11800000), p1 "Total drawdowns since inception 11.800.000,00"',
        'distributions_to_date = 2450250.00 (2450250), p1 "Total distributions since inception 2.450.250,00"',
        'unfunded_commitment = 8200000.00 (8200000), p1 "Undrawn commitment 8.200.000,00"',
        'beginning_capital_balance = 9400250.00 (9400250), p1 "Net asset value at the beginning of the period 9.400.250,00"',
        'contributions_in_period = 1300000.00 (1300000), p1 "Drawdowns 1.300.000,00"',
        'distributions_in_period = 450250.00 (450250), p1 "Distributions -450.250,00"',
        'net_gain_loss = 212000.00 (212000), p1 "Net result for the period 212.000,00"',
        'ending_capital_balance = 10462000.00 (10462000), p1 "Net asset value at the end of the period 10.462.000,00"',
        'period_start = 2026-04-01 DATE, p1 "Reporting period: 01.04.2026"',
      ],
      missing:
        'investor_share_pct fees_in_period management_fees partnership_expenses investment_income realized_gain unrealized_gain carried_interest recallable_to_date net_irr tvpi dpi rvpi',
      checks: [
        'yes Opening to closing balance: 9,400,250.00 at the start + 1,300,000.00 contributed - 450,250.00 distributed + 212,000.00 of net gain = 10,462,000.00, as the paper says.',
        'yes Commitment less contributions: 20,000,000.00 committed - 11,800,000.00 paid in = 8,200,000.00, as the unfunded commitment says.',
      ],
      notes: ['The paper is in EUR: its amounts are in that currency and not converted.'],
    });
  });

  it('reads pounds and the words of a London administrator', async () => {
    expect(await told(STATEMENTS.british())).toEqual({
      kind: 'capital_account in GBP: Partner\u2019s Capital Account',
      names: [
        'fund = Trial Heather Infrastructure Fund LP, p1 "Trial Heather Infrastructure Fund LP"',
        'investor = Sample Beach Co-Invest I, p1 "Name of Limited Partner: Sample Beach Co-Invest I"',
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "For the quarter ended 30 June 2026"',
        'total_commitment = 8000000 (8000000), p1 "Commitment 8,000,000"',
        'contributions_to_date = 5900000 (5900000), p1 "Drawdowns 640,000 5,900,000"',
        'distributions_to_date = 1120000 (1120000), p1 "Distributions (210,000) (1,120,000)"',
        'unfunded_commitment = 2100000 (2100000), p1 "Undrawn commitment 2,100,000"',
        'beginning_capital_balance = 5210000 (5210000), p1 "Balance b/f 5,210,000"',
        'contributions_in_period = 640000 (640000), p1 "Drawdowns 640,000"',
        'distributions_in_period = 210000 (210000), p1 "Distributions (210,000)"',
        'net_gain_loss: none. The paper gives the gain in parts and no total: Realised gains/(losses) 45,000, Unrealised gains/(losses) 96,000 and Operating expenses -21,000, together 120,000.',
        'ending_capital_balance = 5760000 (5760000), p1 "Balance c/f 5,760,000"',
        `period_start: none. ${NO_FIRST_DAY}`,
        'partnership_expenses = 21000 (21000), p1 "Operating expenses (21,000)"',
        'realized_gain = 45000 (45000), p1 "Realised gains/(losses) 45,000"',
        'unrealized_gain = 96000 (96000), p1 "Unrealised gains/(losses) 96,000"',
      ],
      missing:
        'investor_share_pct fees_in_period management_fees investment_income carried_interest recallable_to_date net_irr tvpi dpi rvpi',
      checks: [
        'yes Opening to closing balance: 5,210,000 at the start + 640,000 contributed - 210,000 distributed + 120,000 of gains, income and costs = 5,760,000, as the paper says.',
        'yes One closing balance in every column: The 2 columns that end on this day all close on 5,760,000.',
        'yes Commitment less contributions: 8,000,000 committed - 5,900,000 paid in = 2,100,000, as the unfunded commitment says.',
      ],
      notes: ['The paper is in GBP: its amounts are in that currency and not converted.'],
    });
  });

  it('reads the industry template, three owners with three times each', async () => {
    expect(await told(STATEMENTS.template())).toEqual({
      kind: 'capital_account in USD: Unaudited Capital Account Statement (Q2 2026) for Sample Beach Co-Invest I, L.P.',
      names: [
        'fund = Example Growth Partners III, L.P., p1 "Example Growth Partners III, L.P."',
        'investor = Sample Beach Co-Invest I, L.P., p1 "Unaudited Capital Account Statement (Q2 2026) for Sample Beach Co-Invest I, L.P."',
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "(Apr-26 - Jun-26)"',
        'total_commitment = 25000000 USD, p1 "Total Commitment $25,000,000"',
        'contributions_to_date = 19500000 USD, p1 "Contributions - Cash & Non-Cash 1,750,000 3,000,000 19,500,000"',
        'distributions_to_date = 4300000 USD, p1 "Distributions - Cash & Non-Cash (800,000) (1,250,000) (4,300,000)"',
        'unfunded_commitment = 5500000 USD, p1 "Ending Unfunded Commitment $5,500,000"',
        'beginning_capital_balance = 18250000 USD, p1 "Beginning NAV - Net of Incentive Allocation $18,250,000"',
        'contributions_in_period = 1750000 USD, p1 "Contributions - Cash & Non-Cash 1,750,000"',
        'distributions_in_period = 800000 USD, p1 "Distributions - Cash & Non-Cash (800,000)"',
        'net_gain_loss: none. The paper gives the gain in parts and no total: (Management Fees - Gross of Offsets) -75,000, (Partnership Expenses - Total) -12,500, Realized Gain / (Loss) 310,000 and Change in Unrealized Gain / (Loss) 627,500, together 850,000.',
        'ending_capital_balance = 20050000 USD, p1 "Ending NAV - Net of Incentive Allocation $20,050,000"',
        'period_start = 2026-04-01 DATE, p1 "Apr-26"',
        `fees_in_period: none. ${FEES_IN_PARTS}`,
        'management_fees = 75000 USD, p1 "(Management Fees - Gross of Offsets) (75,000)"',
        'partnership_expenses = 12500 USD, p1 "(Partnership Expenses - Total) (12,500)"',
        'realized_gain = 310000 USD, p1 "Realized Gain / (Loss) 310,000"',
        'unrealized_gain = 627500 USD, p1 "Change in Unrealized Gain / (Loss) 627,500"',
      ],
      missing:
        'investor_share_pct investment_income carried_interest recallable_to_date net_irr tvpi dpi rvpi',
      checks: [
        'yes Opening to closing balance: 18,250,000 at the start + 1,750,000 contributed - 800,000 distributed + 850,000 of gains, income and costs = 20,050,000, as the paper says.',
        'yes One closing balance in every column: The 3 columns that end on this day all close on 20,050,000.',
        'yes Commitment less contributions: 25,000,000 committed - 19,500,000 paid in = 5,500,000, as the unfunded commitment says.',
      ],
      notes: [],
    });
  });

  it('reads the template with our name and the times over its columns', async () => {
    expect(await told(STATEMENTS.templateNamedOver())).toEqual({
      kind: 'capital_account in USD: Partner\u2019s Capital Account Statement (Unaudited) - as of June 30, 2026',
      names: [
        'fund = Example Growth Partners III, L.P., p1 "Example Growth Partners III, L.P."',
        'investor = Sample Beach Co-Invest I, L.P., p1 "Sample Beach Co-Invest I, L.P."',
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "Partner\u2019s Capital Account Statement (Unaudited) - as of June 30, 2026"',
        'contributions_to_date = 19500000 USD, p1 "Contributions - Cash & Non-Cash 1,750,000 3,000,000 19,500,000"',
        'distributions_to_date = 4300000 USD, p1 "Distributions - Cash & Non-Cash (input positive values) (800,000) (1,250,000) (4,300,000)"',
        'beginning_capital_balance = 18250000 USD, p1 "Beginning NAV - Net of Incentive Allocation $18,250,000"',
        'contributions_in_period = 1750000 USD, p1 "Contributions - Cash & Non-Cash 1,750,000"',
        'distributions_in_period = 800000 USD, p1 "Distributions - Cash & Non-Cash (input positive values) (800,000)"',
        'net_gain_loss: none. The paper gives the gain in parts and no total: Total Net Operating Income (Expense) -87,500, Realized Gain / (Loss) 310,000 and Change in Unrealized Gain / (Loss) 627,500, together 850,000.',
        'ending_capital_balance = 20050000 USD, p1 "Ending NAV - Net of Incentive Allocation $20,050,000"',
        'period_start = 2026-04-01 DATE, p1 "Apr-26"',
        `fees_in_period: none. ${FEES_IN_PARTS}`,
        'management_fees = 80000 USD, p1 "(Management Fees - Gross of Offsets, Waivers & Rebates) (80,000)"',
        'partnership_expenses = 12500 USD, p1 "(Partnership Expenses - Total) (12,500)"',
        `investment_income ?= -87500 USD, p1 "Total Net Operating Income (Expense) (87,500)". ${AFTER_COSTS}`,
        'realized_gain = 310000 USD, p1 "Realized Gain / (Loss) 310,000"',
        'unrealized_gain = 627500 USD, p1 "Change in Unrealized Gain / (Loss) 627,500"',
      ],
      missing:
        'total_commitment unfunded_commitment investor_share_pct carried_interest recallable_to_date net_irr tvpi dpi rvpi',
      checks: [
        'yes Opening to closing balance: 18,250,000 at the start + 1,750,000 contributed - 800,000 distributed + 850,000 of gains, income and costs = 20,050,000, as the paper says.',
        'yes One closing balance in every column: The 3 columns that end on this day all close on 20,050,000.',
      ],
      notes: [],
    });
  });

  it('reads the commitment under the account by the columns of the account, ours behind the whole fund\u2019s', async () => {
    const paper = page(
      (p) => {
        p.text('Example Meridian Partners V, L.P.');
        p.text('Partner\u2019s Capital Account Statement');
        p.text('Investor: Sample Beach Co-Invest I, L.P.');
        p.text('For the quarter ended September 30, 2026 (in US dollars)');
        p.rowAt(
          [left(72), center(330), center(610)],
          ['', 'Total Fund', 'Investor\u2019s Allocation'],
        );
        p.row('', 'QTD', 'YTD', 'Since Inception', 'QTD', 'YTD', 'Since Inception');
        const accounts = [
          ['Beginning NAV', '412,600,000', '390,100,000', '-', '20,630,000', '19,505,000', '-'],
          [
            'Contributions',
            '18,000,000',
            '42,000,000',
            '356,000,000',
            '900,000',
            '2,100,000',
            '17,800,000',
          ],
          [
            'Distributions',
            '(6,000,000)',
            '(6,000,000)',
            '(6,000,000)',
            '(300,000)',
            '(300,000)',
            '(300,000)',
          ],
          ['Net gain', '5,400,000', '3,900,000', '80,000,000', '270,000', '195,000', '4,000,000'],
          [
            'Ending NAV',
            ...Array<string>(3).fill('430,000,000'),
            ...Array<string>(3).fill('21,500,000'),
          ],
        ];
        for (const cells of accounts) p.row(...cells);
        p.skip(12);
        p.stops([left(72), ...[300, 390, 480, 570, 650, 730].map(right)]);
        const commitments = [
          [
            'Total Commitment',
            ...Array<string>(3).fill('500,000,000'),
            ...Array<string>(3).fill('25,000,000'),
          ],
          [
            '(Less Contributions)',
            '(18,000,000)',
            '(42,000,000)',
            '(356,000,000)',
            '(900,000)',
            '(2,100,000)',
            '(17,800,000)',
          ],
          [
            'Plus Recallable Distributions',
            '6,000,000',
            '6,000,000',
            '6,000,000',
            '300,000',
            '300,000',
            '300,000',
          ],
          [
            'Ending Unfunded Commitment',
            ...Array<string>(3).fill('150,000,000'),
            ...Array<string>(3).fill('7,500,000'),
          ],
        ];
        for (const cells of commitments) p.row(...cells);
      },
      {
        width: 792,
        height: 612,
        size: 8,
        stops: [left(72), ...[270, 360, 450, 550, 640, 730].map(right)],
      },
    );
    const { figures, checks } = await told([paper]);
    expect(figures.filter((figure) => /_(?:to_date|commitment) /.test(figure))).toEqual([
      'total_commitment = 25000000 USD, p1 "Total Commitment 500,000,000 500,000,000 500,000,000 25,000,000"',
      'contributions_to_date = 17800000 USD, p1 "Contributions 18,000,000 42,000,000 356,000,000 900,000 2,100,000 17,800,000"',
      'distributions_to_date = 300000 USD, p1 "Distributions (6,000,000) (6,000,000) (6,000,000) (300,000) (300,000) (300,000)"',
      'unfunded_commitment = 7500000 USD, p1 "Ending Unfunded Commitment 150,000,000 150,000,000 150,000,000 7,500,000"',
      'recallable_to_date = 300000 USD, p1 "Plus Recallable Distributions 6,000,000 6,000,000 6,000,000 300,000 300,000 300,000"',
    ]);
    expect(checks.at(-1)).toBe(
      'yes Commitment less contributions: 25,000,000 committed - 17,800,000 paid in + 300,000 that may be called again = 7,500,000, as the unfunded commitment says.',
    );
  });

  it('reads labels set over two lines', async () => {
    expect(await told(STATEMENTS.longLabels())).toEqual({
      kind: 'capital_account in USD: Individual Partner\u2019s Capital Account',
      names: [
        `fund ?= Example Meadow Growth Fund V, L.P., p1 "Example Meadow Growth Fund V, L.P.". ${HEAD}`,
        `investor ?= Sample Beach Co-Invest I, L.P., p1 "Sample Beach Co-Invest I, L.P.". ${HEAD}`,
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "Six months ended June 30, 2026"',
        'beginning_capital_balance = 2400000 USD, p1 "Partner\u2019s capital account balance at the beginning of the period $2,400,000"',
        'contributions_in_period = 350000 USD, p1 "Capital contributions received from the partner during the period 350,000"',
        'distributions_in_period = 150000 USD, p1 "Distributions paid to the partner during the period (150,000)"',
        'net_gain_loss = 92000 USD, p1 "Net increase (decrease) in partner\u2019s capital resulting from operations 92,000"',
        'ending_capital_balance = 2692000 USD, p1 "Partner\u2019s capital account balance at the end of the period $2,692,000"',
        `period_start: none. ${NO_FIRST_DAY}`,
      ],
      missing:
        'total_commitment contributions_to_date distributions_to_date unfunded_commitment investor_share_pct fees_in_period management_fees partnership_expenses investment_income realized_gain unrealized_gain carried_interest recallable_to_date net_irr tvpi dpi rvpi',
      checks: [
        'yes Opening to closing balance: 2,400,000 at the start + 350,000 contributed - 150,000 distributed + 92,000 of net gain = 2,692,000, as the paper says.',
      ],
      notes: [],
    });
  });

  it('reads labels, headings and names with a word parted at the end of a line', async () => {
    const statement = page((p) => {
      p.text('Trial Pine Capital Fund II, L.P.');
      p.text('Capital Account Statement');
      p.text('For the quarter ended September 30, 2026');
      p.stops([left(72), left(140)]);
      p.row('Investor:', 'Sample Beach Co-');
      p.row('', 'Invest I, L.P.');
      p.stops([left(72), right(330), right(430)]);
      p.row('', '', 'Incep-');
      p.row('(in USD)', 'Quarter', 'tion to date');
      p.row('Opening capital balance', '10,000,000', '-');
      p.row('Contri-', '', '');
      p.row('butions', '500,000', '16,000,000');
      p.row('Manage-', '', '');
      p.row('ment fees', '(50,000)', '(900,000)');
      p.row('Unrealized appre-', '', '');
      p.row('ciation on investments', '350,000', '(4,300,000)');
      p.row('Ending capital balance', '10,800,000', '10,800,000');
      p.row('Total commit-', '', '');
      p.row('ment', '25,000,000', '25,000,000');
      p.row('Unfunded commit-', '', '');
      p.row('ment', '9,000,000', '9,000,000');
    });
    const { names, figures } = await told([statement]);
    expect(names).toContain(
      'investor = Sample Beach Co-Invest I, L.P., p1 "Investor: Sample Beach Co"',
    );
    expect(figures.filter((one) => one.includes(' = '))).toEqual([
      'period_end = 2026-09-30 DATE, p1 "For the quarter ended September 30, 2026"',
      'total_commitment = 25000000 USD, p1 "Total commit- ment 25,000,000"',
      'contributions_to_date = 16000000 USD, p1 "Contri- butions 500,000 16,000,000"',
      'unfunded_commitment = 9000000 USD, p1 "Unfunded commit- ment 9,000,000"',
      'beginning_capital_balance = 10000000 USD, p1 "Opening capital balance 10,000,000"',
      'contributions_in_period = 500000 USD, p1 "Contri- butions 500,000"',
      'ending_capital_balance = 10800000 USD, p1 "Ending capital balance 10,800,000"',
      'management_fees = 50000 USD, p1 "Manage- ment fees (50,000)"',
      'unrealized_gain = 350000 USD, p1 "Unrealized appre- ciation on investments 350,000"',
    ]);
  });

  it('reads two tables side by side', async () => {
    expect(await told(STATEMENTS.sideBySide())).toEqual({
      kind: 'capital_account in USD: Capital Account Statement',
      names: [
        `fund ?= Sample Cove Opportunities Fund, L.P., p1 "Sample Cove Opportunities Fund, L.P.". ${HEAD}`,
        `investor ?= Sample Beach Co-Invest I, L.P., p1 "Sample Beach Co-Invest I, L.P.". ${HEAD}`,
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "Quarter ended June 30, 2026"',
        'total_commitment = 5000000 USD, p1 "Capital commitment $5,000,000"',
        'contributions_to_date = 3600000 USD, p1 "Capital called to date 3,600,000"',
        'distributions_to_date = 900000 USD, p1 "Distributions to date 900,000"',
        'unfunded_commitment = 1400000 USD, p1 "Unfunded commitment $1,400,000"',
        'beginning_capital_balance = 3000000 USD, p1 "Beginning balance $3,000,000"',
        'contributions_in_period = 400000 USD, p1 "Contributions 400,000"',
        'distributions_in_period = 250000 USD, p1 "Distributions (250,000)"',
        'net_gain_loss = 110000 USD, p1 "Net gain (loss) 110,000"',
        'ending_capital_balance = 3260000 USD, p1 "Ending balance $3,260,000"',
        `period_start: none. ${NO_FIRST_DAY}`,
        'recallable_to_date = 200000 USD, p1 "Recallable distributions 200,000"',
      ],
      missing:
        'investor_share_pct fees_in_period management_fees partnership_expenses investment_income realized_gain unrealized_gain carried_interest net_irr tvpi dpi rvpi',
      checks: [
        'yes Opening to closing balance: 3,000,000 at the start + 400,000 contributed - 250,000 distributed + 110,000 of net gain = 3,260,000, as the paper says.',
        'yes Commitment less contributions: 5,000,000 committed - 3,600,000 paid in = 1,400,000, as the unfunded commitment says.',
      ],
      notes: [],
    });
  });

  it('reads the fields across one row', async () => {
    expect(await told(STATEMENTS.oneRow())).toEqual({
      kind: 'capital_account in USD: Statement of Investor Capital as of June 30, 2026',
      names: [
        'fund = Example Prairie Partners VI, L.P., p1 "Example Prairie Partners VI, L.P."',
        'investor = Sample Beach Co-Invest I, L.P., p1 "Sample Beach Co-Invest I, L.P."',
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "Statement of Investor Capital as of June 30, 2026"',
        'unfunded_commitment = 640000 USD, p1 "Sample Beach Co-Invest I, L.P. $1,250,000 $100,000 ($75,000) $41,000 $1,316,000 $640,000"',
        'beginning_capital_balance = 1250000 USD, p1 "Sample Beach Co-Invest I, L.P. $1,250,000"',
        'contributions_in_period = 100000 USD, p1 "Sample Beach Co-Invest I, L.P. $1,250,000 $100,000"',
        'distributions_in_period = 75000 USD, p1 "Sample Beach Co-Invest I, L.P. $1,250,000 $100,000 ($75,000)"',
        'net_gain_loss = 41000 USD, p1 "Sample Beach Co-Invest I, L.P. $1,250,000 $100,000 ($75,000) $41,000"',
        'ending_capital_balance = 1316000 USD, p1 "Sample Beach Co-Invest I, L.P. $1,250,000 $100,000 ($75,000) $41,000 $1,316,000"',
      ],
      missing:
        'total_commitment contributions_to_date distributions_to_date investor_share_pct period_start fees_in_period management_fees partnership_expenses investment_income realized_gain unrealized_gain carried_interest recallable_to_date net_irr tvpi dpi rvpi',
      checks: [
        'yes Opening to closing balance: 1,250,000 at the start + 100,000 contributed - 75,000 distributed + 41,000 of net gain = 1,316,000, as the paper says.',
      ],
      notes: [],
    });
  });

  it('reads figures in large type with their names under them', async () => {
    expect(await told(STATEMENTS.cards())).toEqual({
      kind: 'capital_account in USD: Investor Statement',
      names: [
        'fund = Sample Willow Growth Equity II, L.P., p1 "Sample Willow Growth Equity II, L.P."',
        'investor = Sample Beach Co-Invest I, L.P., p1 "Prepared for: Sample Beach Co-Invest I, L.P."',
      ],
      figures: [
        'period_end ?= 2026-06-30 DATE, p1 "Q2 2026". The paper names the time and not the day it ends: Jun 30, 2026 is its last.',
        'total_commitment = 12.0 USD_M, p1 "$12.0M"',
        'unfunded_commitment = 4.8 USD_M, p1 "$4.8M"',
        'beginning_capital_balance = 8100000 USD, p1 "Beginning balance $8,100,000"',
        'contributions_in_period = 600000 USD, p1 "Contributions $600,000"',
        'distributions_in_period = 0 USD, p1 "Distributions ($0)"',
        'net_gain_loss = 255000 USD, p1 "Change in value $255,000"',
        'ending_capital_balance = 8955000 USD, p1 "Ending balance $8,955,000"',
        `period_start: none. ${NO_FIRST_DAY}`,
        'tvpi = 1.32, p1 "1.32x"',
      ],
      missing:
        'contributions_to_date distributions_to_date investor_share_pct fees_in_period management_fees partnership_expenses investment_income realized_gain unrealized_gain carried_interest recallable_to_date net_irr dpi rvpi',
      checks: [
        'yes Opening to closing balance: 8,100,000 at the start + 600,000 contributed + 255,000 of net gain = 8,955,000, as the paper says.',
      ],
      notes: [],
    });
  });

  it('reads the last of four quarters', async () => {
    expect(await told(STATEMENTS.fourQuarters())).toEqual({
      kind: 'capital_account in USD: Capital account of Sample Beach Co-Invest I, L.P.',
      names: [
        'fund = Trial Cypress Mezzanine Fund, L.P., p1 "Trial Cypress Mezzanine Fund, L.P."',
        'investor = Sample Beach Co-Invest I, L.P., p1 "Capital account of Sample Beach Co-Invest I, L.P."',
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "Statement date: June 30, 2026"',
        'beginning_capital_balance = 1090000 USD, p1 "Opening capital 900,000 980,000 1,065,000 1,090,000"',
        'contributions_in_period = 40000 USD, p1 "Capital contributions 60,000 75,000 \u2013 40,000"',
        'distributions_in_period = 20000 USD, p1 "Capital distributions \u2013 (10,000) (5,000) (20,000)"',
        'net_gain_loss = 25000 USD, p1 "Profit / (loss) allocation 20,000 20,000 30,000 25,000"',
        'ending_capital_balance = 1135000 USD, p1 "Closing capital 980,000 1,065,000 1,090,000 1,135,000"',
      ],
      missing:
        'total_commitment contributions_to_date distributions_to_date unfunded_commitment investor_share_pct period_start fees_in_period management_fees partnership_expenses investment_income realized_gain unrealized_gain carried_interest recallable_to_date net_irr tvpi dpi rvpi',
      checks: [
        'yes Opening to closing balance: 1,090,000 at the start + 40,000 contributed - 20,000 distributed + 25,000 of net gain = 1,135,000, as the paper says.',
      ],
      notes: [],
    });
  });
});

describe('the time of a column or a balance', () => {
  const account = (time: string, draw: (p: Page) => void): PaperPage[] => [
    page((p) => {
      for (const line of ['Capital Account Statement', time, 'Amounts in USD']) p.text(line);
      p.text('Investor: Sample Beach Co-Invest I, L.P.');
      p.skip(6);
      draw(p);
    }),
  ];
  const ADDS_UP =
    'yes Opening to closing balance: 1,000,000 at the start + 100,000 contributed - 40,000 distributed + 15,000 of net gain = 1,075,000, as the paper says.';

  it('is a quarter of the paper\u2019s own year where nothing names one', async () => {
    const two = await told(
      account('Quarter ended June 30, 2026', (p) => {
        p.stops([left(72), right(430), right(540)]);
        p.row('', 'Q2', 'Q1');
        p.row('Beginning balance', '1,000,000', '900,000');
        p.row('Contributions', '100,000', '80,000');
        p.row('Distributions', '(40,000)', '(20,000)');
        p.row('Net gain', '15,000', '40,000');
        p.row('Ending balance', '1,075,000', '1,000,000');
      }),
    );
    expect(two.figures.slice(1, 6)).toEqual([
      'beginning_capital_balance = 1000000 USD, p1 "Beginning balance 1,000,000"',
      'contributions_in_period = 100000 USD, p1 "Contributions 100,000"',
      'distributions_in_period = 40000 USD, p1 "Distributions (40,000)"',
      'net_gain_loss = 15000 USD, p1 "Net gain 15,000"',
      'ending_capital_balance = 1075000 USD, p1 "Ending balance 1,075,000"',
    ]);
    expect(two.checks).toEqual([ADDS_UP]);
    const three = await told(
      account('Quarter ended June 30, 2026', (p) => {
        p.stops([left(72), right(340), right(440), right(540)]);
        p.row('', 'Q1', 'Q2', 'YTD');
        p.row('Beginning balance', '900,000', '1,000,000', '900,000');
        p.row('Contributions', '80,000', '100,000', '180,000');
        p.row('Distributions', '(20,000)', '(40,000)', '(60,000)');
        p.row('Net gain', '40,000', '15,000', '55,000');
        p.row('Ending balance', '1,000,000', '1,075,000', '1,075,000');
      }),
    );
    expect(three.figures.slice(1, 6)).toEqual([
      'beginning_capital_balance = 1000000 USD, p1 "Beginning balance 900,000 1,000,000"',
      'contributions_in_period = 100000 USD, p1 "Contributions 80,000 100,000"',
      'distributions_in_period = 40000 USD, p1 "Distributions (20,000) (40,000)"',
      'net_gain_loss = 15000 USD, p1 "Net gain 40,000 15,000"',
      'ending_capital_balance = 1075000 USD, p1 "Ending balance 1,000,000 1,075,000"',
    ]);
    expect(three.checks).toEqual([
      ADDS_UP,
      'yes One closing balance in every column: The 2 columns that end on this day all close on 1,075,000.',
    ]);
  });

  it.each(['March 31, 2026', 'April 1, 2026'])(
    'is the opening one for a balance of %s, the day before the period or its first',
    async (day) => {
      const { figures, checks } = await told(
        account('For the period April 1, 2026 to June 30, 2026', (p) => {
          p.row(`Balance, ${day}`, '1,000,000');
          p.row('Contributions', '100,000');
          p.row('Distributions', '(40,000)');
          p.row('Net gain', '15,000');
          p.row('Balance, June 30, 2026', '1,075,000');
        }),
      );
      expect(figures).toEqual([
        'period_end = 2026-06-30 DATE, p1 "For the period April 1, 2026 to June 30, 2026"',
        `beginning_capital_balance = 1000000 USD, p1 "Balance, ${day} 1,000,000"`,
        'contributions_in_period = 100000 USD, p1 "Contributions 100,000"',
        'distributions_in_period = 40000 USD, p1 "Distributions (40,000)"',
        'net_gain_loss = 15000 USD, p1 "Net gain 15,000"',
        'ending_capital_balance = 1075000 USD, p1 "Balance, June 30, 2026 1,075,000"',
        'period_start = 2026-04-01 DATE, p1 "For the period April 1, 2026"',
      ]);
      expect(checks).toEqual([ADDS_UP]);
    },
  );

  it.each([
    ['As of June 30, 2026', 'April 1, 2026', '2026-04-01'],
    ['As of June 30, 2026', 'January 1, 2026', '2026-01-01'],
    ['As of June 30, 2026', 'March 31, 2026', null],
    ['As of June 30, 2026', 'May 12, 2026', null],
    ['Quarter ended June 30, 2026', 'January 1, 2026', null],
  ])('%s, from a balance of %s: starts on %s', async (time, day, start) => {
    const { figures } = await told(
      account(time, (p) => {
        p.row(`Opening balance, ${day}`, '1,000,000');
        p.row('Contributions', '100,000');
        p.row('Distributions', '(40,000)');
        p.row('Net gain', '15,000');
        p.row('Closing balance, June 30, 2026', '1,075,000');
      }),
    );
    const first = figures.filter((one) => one.startsWith('period_start ='));
    expect(first).toEqual(
      start === null
        ? []
        : [`period_start = ${start} DATE, p1 "Opening balance, ${day} 1,000,000"`],
    );
  });
});

describe('a statement whose lines name no time', () => {
  const summary = (
    rows: readonly (readonly [string, string])[],
    time = 'As of June 30, 2026',
  ): PaperPage[] => [
    slipOf(['Capital Account Statement', time, 'Investor: Sample Beach Co-Invest I, L.P.'], rows),
  ];
  const SINCE = 'The paper gives it since inception and not for the period.';
  const NO_TIME = 'The paper does not say whether it is for the period or since inception.';

  it('takes what the commitment proves to be since inception for no more than that', async () => {
    const { figures } = await told(
      summary([
        ['Commitment', '$5,000,000'],
        ['Contributed', '$3,000,000'],
        ['Distributed', '$500,000'],
        ['Unfunded', '$2,000,000'],
        ['Net asset value', '$3,300,000'],
      ]),
    );
    expect(figures).toEqual([
      'period_end = 2026-06-30 DATE, p1 "As of June 30, 2026"',
      'total_commitment = 5000000 USD, p1 "Commitment $5,000,000"',
      'contributions_to_date = 3000000 USD, p1 "Contributed $3,000,000"',
      'distributions_to_date = 500000 USD, p1 "Distributed $500,000"',
      'unfunded_commitment = 2000000 USD, p1 "Unfunded $2,000,000"',
      `contributions_in_period: none, p1 "Contributed $3,000,000". ${SINCE}`,
      `distributions_in_period: none, p1 "Distributed $500,000". ${SINCE}`,
      'ending_capital_balance = 3300000 USD, p1 "Net asset value $3,300,000"',
    ]);
  });

  it('is not sure of the time of a line when nothing proves it', async () => {
    const quarter = await told(
      summary(
        [
          ['Commitment', '$5,000,000'],
          ['Contributions', '$300,000'],
          ['Unfunded commitment', '$2,000,000'],
          ['Net asset value', '$3,300,000'],
        ],
        'Quarter ended June 30, 2026',
      ),
    );
    expect(quarter.figures.filter((figure) => figure.startsWith('contributions'))).toEqual([
      `contributions_to_date ?= 300000 USD, p1 "Contributions $300,000". ${NO_TIME}`,
      `contributions_in_period ?= 300000 USD, p1 "Contributions $300,000". ${NO_TIME}`,
    ]);
    const alone = await told(
      summary([
        ['Contributions', '$3,000,000'],
        ['Net gain', '$300,000'],
        ['Net asset value', '$3,300,000'],
      ]),
    );
    expect(alone.figures).toEqual([
      'period_end = 2026-06-30 DATE, p1 "As of June 30, 2026"',
      `contributions_in_period ?= 3000000 USD, p1 "Contributions $3,000,000". ${NO_TIME}`,
      `net_gain_loss ?= 300000 USD, p1 "Net gain $300,000". ${NO_TIME}`,
      'ending_capital_balance = 3300000 USD, p1 "Net asset value $3,300,000"',
    ]);
  });

  it.each(['Partnership interest', '% of fund', 'Fund ownership %'])(
    'keeps the account ours beside "%s", which names the fund it is a share of',
    async (label) => {
      const { figures } = await told(
        summary([
          ['Commitment', '$5,000,000'],
          ['Contributions to date', '$3,000,000'],
          ['Unfunded commitment', '$2,000,000'],
          ['Net asset value', '$3,300,000'],
          [label, '4.00%'],
        ]),
      );
      expect(figures).toEqual([
        'period_end = 2026-06-30 DATE, p1 "As of June 30, 2026"',
        'total_commitment = 5000000 USD, p1 "Commitment $5,000,000"',
        'contributions_to_date = 3000000 USD, p1 "Contributions to date $3,000,000"',
        'unfunded_commitment = 2000000 USD, p1 "Unfunded commitment $2,000,000"',
        'ending_capital_balance = 3300000 USD, p1 "Net asset value $3,300,000"',
        `investor_share_pct: none. The paper prints a share, "${label} 4.00%", beside balances that are taken as our own.`,
      ]);
    },
  );

  it('gives the balance of the whole fund only together with our share of it', async () => {
    const whole: [string, string][] = [
      ['Total fund net asset value', '$82,500,000'],
      ['Ownership percentage', '4.00%'],
    ];
    const shared = await told(summary(whole));
    expect(shared.figures).toEqual([
      'period_end = 2026-06-30 DATE, p1 "As of June 30, 2026"',
      'ending_capital_balance = 82500000 USD, p1 "Total fund net asset value $82,500,000"',
      'investor_share_pct = 0.0400 PCT, p1 "Ownership percentage 4.00%"',
    ]);
    expect(shared.notes).toEqual([
      'The balances are those of the whole vehicle, and the paper gives our share of it.',
    ]);
    // Our part of it, 3,300,000, is what has to fit our commitment.
    const beside = await told(summary([['Your commitment', '$5,000,000'], ...whole]));
    expect(beside.figures.slice(1)).toEqual([
      'total_commitment = 5000000 USD, p1 "Your commitment $5,000,000"',
      ...shared.figures.slice(1),
    ]);
    // Our own movements in the period and the whole fund's balance make no account together.
    const mixed = await told(
      summary(
        [
          ['Your contributions', '$100,000'],
          ['Your distributions', '$50,000'],
          ['Your net income', '$30,000'],
          ...whole,
        ],
        'For the quarter ended June 30, 2026',
      ),
    );
    expect(mixed.figures.filter((figure) => /^(?:ending|investor)/.test(figure))).toEqual([
      'ending_capital_balance: none, p1 "Total fund net asset value $82,500,000". It is the whole fund\u2019s, and the paper does not give our part of it.',
      'investor_share_pct: none. The paper prints a share, "Ownership percentage 4.00%", beside balances that are taken as our own.',
    ]);
  });

  it('is not sure of an amount that another line is exactly our share of', async () => {
    const hidden = await told(
      summary([
        ['Net asset value', '$82,500,000'],
        ['Ownership percentage', '4.00%'],
        ['Worth of the holding', '$3,300,000'],
      ]),
    );
    expect(hidden.figures.slice(1)).toEqual([
      'ending_capital_balance ?= 82500000 USD, p1 "Net asset value $82,500,000". Another line, "Worth of the holding $3,300,000", is our share of it: it may be the amount of all investors.',
      'investor_share_pct: none. The paper prints a share, "Ownership percentage 4.00%", beside balances that are taken as our own.',
    ]);
    const pledged = await told(
      summary([
        ['Total commitments', '$500,000,000'],
        ['Pledge', '$20,000,000'],
        ['Your net asset value', '$3,300,000'],
        ['Ownership percentage', '4.00%'],
      ]),
    );
    expect(pledged.figures.slice(1, 3)).toEqual([
      'total_commitment ?= 500000000 USD, p1 "Total commitments $500,000,000". Another line, "Pledge $20,000,000", is our share of it: it may be the amount of all investors.',
      'ending_capital_balance = 3300000 USD, p1 "Your net asset value $3,300,000"',
    ]);
  });

  it('is not sure of a total balance beside our share', async () => {
    const { figures } = await told(
      summary([
        ['Total net asset value', '$82,500,000'],
        ['Ownership percentage', '4.00%'],
      ]),
    );
    expect(figures.slice(1, 2)).toEqual([
      'ending_capital_balance ?= 82500000 USD, p1 "Total net asset value $82,500,000". It is a total, and the paper gives our share, "Ownership percentage 4.00%": it may be the amount of all investors.',
    ]);
  });

  it('knows that paid-in capital is since inception by its name', async () => {
    const { figures } = await told(
      summary([
        ['Paid-in capital', '$3,000,000'],
        ['Net asset value', '$3,300,000'],
      ]),
    );
    expect(figures).toEqual([
      'period_end = 2026-06-30 DATE, p1 "As of June 30, 2026"',
      'contributions_to_date = 3000000 USD, p1 "Paid-in capital $3,000,000"',
      `contributions_in_period: none, p1 "Paid-in capital $3,000,000". ${SINCE}`,
      'ending_capital_balance = 3300000 USD, p1 "Net asset value $3,300,000"',
    ]);
  });
});

describe('an account in parts', () => {
  const classes = (heads: readonly string[], rows: readonly (readonly string[])[]): PaperPage[] => [
    page((p) => {
      p.text('Example Growth Partners III, L.P.');
      p.text('Capital Account Statement');
      p.text('Quarter ended June 30, 2026');
      p.text('Investor: Sample Beach Co-Invest I, L.P.', { leading: 24 });
      p.stops([left(72), ...heads.slice(1).map((_head, index) => right(300 + index * 80))]);
      p.row(...heads);
      for (const row of rows) p.row(...row);
    }),
  ];
  const ROWS = [
    ['Beginning balance', '1,000,000', '900,000', '1,900,000'],
    ['Contributions', '100,000', '-', '100,000'],
    ['Net gain', '50,000', '20,000', '70,000'],
    ['Ending balance', '1,150,000', '920,000', '2,070,000'],
  ];
  const TOTALS = [
    'beginning_capital_balance = 1900000 USD, p1 "Beginning balance 1,000,000 900,000 1,900,000"',
    'contributions_in_period = 100000 USD, p1 "Contributions 100,000 - 100,000"',
    'net_gain_loss = 70000 USD, p1 "Net gain 50,000 20,000 70,000"',
    'ending_capital_balance = 2070000 USD, p1 "Ending balance 1,150,000 920,000 2,070,000"',
  ];

  it('answers the total of two classes, and of a fund with the vehicle beside it', async () => {
    const two = await told(classes(['Amounts in USD', 'Class A', 'Class B', 'Total'], ROWS));
    expect(two.figures).toEqual(expect.arrayContaining(TOTALS));
    expect(two.notes).toEqual([
      'The paper gives Class A and Class B apart. The figures here are their totals.',
    ]);
    const vehicles = await told(classes(['Amounts in USD', 'Main Fund', 'AIV II', 'Total'], ROWS));
    expect(vehicles.figures).toEqual(expect.arrayContaining(TOTALS));
    expect(vehicles.names).toContain(
      'investor = Sample Beach Co-Invest I, L.P., p1 "Investor: Sample Beach Co-Invest I, L.P."',
    );
  });

  it('answers the total of classes that stand in rows', async () => {
    const { figures } = await told(
      classes(
        ['Amounts in USD', 'Commitment', 'Contributed', 'Unfunded', 'NAV'],
        [
          ['Class A', '3,000,000', '1,800,000', '1,200,000', '1,980,000'],
          ['Class B', '2,000,000', '1,200,000', '800,000', '1,320,000'],
          ['Total', '5,000,000', '3,000,000', '2,000,000', '3,300,000'],
        ],
      ),
    );
    expect(figures).toEqual(
      expect.arrayContaining([
        'total_commitment = 5000000 USD, p1 "Total 5,000,000"',
        'contributions_to_date = 3000000 USD, p1 "Total 5,000,000 3,000,000"',
        'unfunded_commitment = 2000000 USD, p1 "Total 5,000,000 3,000,000 2,000,000"',
        'ending_capital_balance = 3300000 USD, p1 "Total 5,000,000 3,000,000 2,000,000 3,300,000"',
      ]),
    );
  });

  it('is not sure of any when they have no total, or one that they do not make', async () => {
    const [open, total] = await Promise.all([
      told(
        classes(
          ['Amounts in USD', 'Class A', 'Class B'],
          ROWS.map((row) => row.slice(0, 3)),
        ),
      ),
      told(
        classes(
          ['Amounts in USD', 'Class A', 'Class B', 'Total'],
          [...ROWS.slice(0, 3), ['Ending balance', '1,150,000', '920,000', '2,170,000']],
        ),
      ),
    ]);
    for (const { figures } of [open, total])
      expect(
        figures.filter((figure) => figure.startsWith('ending_capital_balance ?=')),
      ).toHaveLength(1);
  });
});

describe('a statement whose parts stand over one another', () => {
  const head = (p: Page): void => {
    p.middle('Example Growth Partners III, L.P.');
    p.middle("Partner's Capital Account Statement");
    p.middle('Quarter ended June 30, 2026');
    p.middle('Partner: Sample Beach Co-Invest I, L.P.');
    p.skip(8);
  };
  const figuresOf = async (draw: (p: Page) => void): Promise<string[]> =>
    (await told([page(draw)])).figures.filter((figure) => !figure.startsWith('period'));

  it('gives a summary set across its own time, whatever title stands over it', async () => {
    const across = [center(110), center(230), center(350), center(480)];
    const read = await figuresOf((p) => {
      head(p);
      p.rowAt(across, ['Commitment', 'Contributions', 'Distributed', 'Unfunded commitment']);
      p.rowAt(across, ['$27,000,000', '$9,986,896', '$4,674,422', '$17,013,104']);
      p.skip(8);
      p.stops([left(72), right(430), right(540)]);
      p.row('Amounts in USD', 'Investor', 'Total fund');
      p.row('Opening balance', '8,226,941', '164,538,820');
      p.row('Capital calls', '0', '0');
      p.row('Distributions', '124,487', '2,489,740');
      p.row('Management fee', '(108,000)', '(2,160,000)');
      p.row('Unrealized gain', '1,572', '31,440');
      p.row('Closing balance', '7,996,026', '159,920,520');
    });
    expect(read).toEqual([
      'total_commitment = 27000000 USD, p1 "$27,000,000"',
      'contributions_to_date = 9986896 USD, p1 "$9,986,896"',
      'distributions_to_date = 4674422 USD, p1 "$4,674,422"',
      'unfunded_commitment = 17013104 USD, p1 "$17,013,104"',
      'beginning_capital_balance = 8226941 USD, p1 "Opening balance 8,226,941"',
      'contributions_in_period = 0 USD, p1 "Capital calls 0"',
      'distributions_in_period = 124487 USD, p1 "Distributions 124,487"',
      'net_gain_loss: none. The paper gives the gain in parts and no total: Management fee -108,000 and Unrealized gain 1,572, together -106,428.',
      'ending_capital_balance = 7996026 USD, p1 "Closing balance 7,996,026"',
      'management_fees = 108000 USD, p1 "Management fee (108,000)"',
      'unrealized_gain = 1572 USD, p1 "Unrealized gain 1,572"',
    ]);
  });

  it('starts the account under a summary set across, though its figures stand beside it', async () => {
    const across = [center(110), center(230), center(350), center(480)];
    const read = await figuresOf((p) => {
      p.text('Example Growth Partners III, L.P.');
      p.text('Capital Account Statement');
      p.text('For the period ended June 30, 2026');
      p.text('Limited Partner: Sample Beach Co-Invest I, L.P.');
      p.text('Amounts in USD');
      p.rowAt(across, ['Commitment', 'Contributions to date', 'Distributions', 'Unfunded']);
      p.rowAt(across, ['29,000,000', '11,899,000', '1,714,000', '17,101,000']);
      p.skip(8);
      p.stops([left(72), right(580)]);
      p.row('', 'Amount');
      p.row('Beginning NAV', '14,019,000');
      p.row('Capital contributions', '368,000');
      p.row('Distributions', '-');
      p.row('Net gain', '841,000');
      p.row('Closing balance', '15,228,000');
    });
    expect(read).toEqual([
      'total_commitment = 29000000 USD, p1 "29,000,000"',
      'contributions_to_date = 11899000 USD, p1 "11,899,000"',
      'distributions_to_date = 1714000 USD, p1 "1,714,000"',
      'unfunded_commitment = 17101000 USD, p1 "17,101,000"',
      'beginning_capital_balance = 14019000 USD, p1 "Beginning NAV 14,019,000"',
      'contributions_in_period = 368000 USD, p1 "Capital contributions 368,000"',
      'distributions_in_period: none, p1 "Distributions -". The paper prints a dash here.',
      'net_gain_loss = 841000 USD, p1 "Net gain 841,000"',
      'ending_capital_balance = 15228000 USD, p1 "Closing balance 15,228,000"',
    ]);
  });

  it('knows "to date" over a column for a time, and starts the account under it', async () => {
    const read = await figuresOf((p) => {
      p.text('Example Growth Partners III, L.P.');
      p.text('Capital Account Statement, June 30, 2026');
      p.text('Limited Partner: Sample Beach Co-Invest I, L.P.');
      p.text('Amounts in USD');
      p.stops([left(72), right(430), right(540)]);
      p.row('Capital commitment', null, '15,000,000');
      p.row('Contributed', null, '5,870,020');
      p.row('Cumulative distributions', null, '0');
      p.row('Capital remaining to be called', null, '9,129,980');
      p.row('', 'Quarter to date', 'Year-to-date');
      p.row('Balance at beginning of period', '7,777,893', '7,371,647');
      p.row('Capital called', '643,458', '1,093,458');
      p.row('Capital distributions', '(30,496)', '(330,496)');
      p.row('Net income', '150,674', '406,920');
      p.row('Net asset value, end of period', '8,541,529', '8,541,529');
    });
    expect(read).toEqual([
      'total_commitment = 15000000 USD, p1 "Capital commitment 15,000,000"',
      'contributions_to_date = 5870020 USD, p1 "Contributed 5,870,020"',
      'distributions_to_date = 0 USD, p1 "Cumulative distributions 0"',
      'unfunded_commitment = 9129980 USD, p1 "Capital remaining to be called 9,129,980"',
      'beginning_capital_balance = 7777893 USD, p1 "Balance at beginning of period 7,777,893"',
      'contributions_in_period = 643458 USD, p1 "Capital called 643,458"',
      'distributions_in_period = 30496 USD, p1 "Capital distributions (30,496)"',
      'net_gain_loss = 150674 USD, p1 "Net income 150,674"',
      'ending_capital_balance = 8541529 USD, p1 "Net asset value, end of period 8,541,529"',
    ]);
  });

  it.each(['This quarter', 'Current period', 'QTD'])(
    'answers "%s" before a longer time whose days are printed',
    async (words) => {
      const read = await figuresOf((p) => {
        p.text('Example Growth Partners III, L.P.');
        p.text('Capital Account Statement');
        p.text('For the period ended June 30, 2026');
        p.text('Limited Partner: Sample Beach Co-Invest I, L.P.');
        p.text('Amounts in USD');
        p.stops([left(72), right(330), right(440), right(540)]);
        p.row('', null, 'Six months ended', 'Since');
        p.row('', words, 'June 30, 2026', 'inception');
        p.row('Beginning capital balance', '22,243,000', '21,181,000', '0');
        p.row('Drawdowns', '1,382,000', '2,402,000', '26,111,000');
        p.row('Distributions', '(38,000)', '(718,000)', '0');
        p.row('Net increase from operations', '477,000', '1,199,000', '(2,047,000)');
        p.row('Closing net asset value', '24,064,000', '24,064,000', '24,064,000');
      });
      expect(read.filter((figure) => !figure.includes('to_date'))).toEqual([
        'beginning_capital_balance = 22243000 USD, p1 "Beginning capital balance 22,243,000"',
        'contributions_in_period = 1382000 USD, p1 "Drawdowns 1,382,000"',
        'distributions_in_period = 38000 USD, p1 "Distributions (38,000)"',
        'net_gain_loss = 477000 USD, p1 "Net increase from operations 477,000"',
        'ending_capital_balance = 24064000 USD, p1 "Closing net asset value 24,064,000"',
      ]);
    },
  );

  it.each([
    ['YTD', 'Since inception', 'It is for the year to date'],
    ['Twelve months ended December 31, 2025', 'ITD', 'It is for the year to date'],
  ])(
    'takes the lines under "%s" for the period, and none of the summary over them',
    async (words, other, why) => {
      const { figures, notes } = await told([
        page((p) => {
          p.text('Example Growth Partners III, L.P.');
          p.text('Capital Account Statement');
          p.text('For the quarter ended December 31, 2025');
          p.text('Limited Partner: Sample Beach Co-Invest I, L.P.');
          p.text('Amounts in USD');
          p.stops([left(72), right(430), right(540)]);
          p.row('Total commitment', null, '7,000,000');
          p.row('Contributed', null, '6,213,971');
          p.row('Distributions', null, '1,000,000');
          p.row('Unfunded', null, '786,029');
          p.skip(8);
          p.row('', words, other);
          p.row('Opening balance', '6,967,757', '0');
          p.row('Drawdowns', '433,138', '6,213,971');
          p.row('Capital distributions', '(170,240)', '(1,000,000)');
          p.row('Net profit', '316,279', '2,332,963');
          p.row('Closing balance', '7,546,934', '7,546,934');
        }),
      ]);
      const late = `${why}, and the paper is for the time from Oct 1, 2025.`;
      expect(figures.filter((figure) => !figure.startsWith('period'))).toEqual([
        'total_commitment = 7000000 USD, p1 "Total commitment 7,000,000"',
        'contributions_to_date = 6213971 USD, p1 "Drawdowns 433,138 6,213,971"',
        'distributions_to_date = 1000000 USD, p1 "Capital distributions (170,240) (1,000,000)"',
        'unfunded_commitment = 786029 USD, p1 "Unfunded 786,029"',
        `beginning_capital_balance ?= 6967757 USD, p1 "Opening balance 6,967,757". ${late}`,
        `contributions_in_period ?= 433138 USD, p1 "Drawdowns 433,138". ${late}`,
        `distributions_in_period ?= 170240 USD, p1 "Capital distributions (170,240)". ${late}`,
        `net_gain_loss ?= 316279 USD, p1 "Net profit 316,279". ${late}`,
        'ending_capital_balance = 7546934 USD, p1 "Closing balance 7,546,934"',
      ]);
      expect(notes).toEqual([
        'The lines of the period are for the year to date, from Jan 1, 2025: the paper gives no others.',
      ]);
    },
  );

  it.each([
    ['3 Months Ended', '9 Months Ended'],
    ['3 months ended', '12 months ended'],
  ])('answers "%s" before "%s"', async (short, long) => {
    const read = await figuresOf((p) => {
      p.text('Example Growth Partners III, L.P.');
      p.text('Capital Account Statement');
      p.text('As of September 30, 2026');
      p.text('Limited Partner: Sample Beach Co-Invest I, L.P.');
      p.text('Amounts in USD');
      p.stops([left(72), right(430), right(540)]);
      p.row('', short, long);
      p.row('', '9/30/2026', '9/30/2026');
      p.row('Beginning capital', '9,850,000', '8,400,000');
      p.row('Contributions', '-', '1,500,000');
      p.row('Distributions', '(40,000)', '(300,000)');
      p.row('Net gain', '215,000', '425,000');
      p.row('Ending capital', '10,025,000', '10,025,000');
    });
    expect(read).toEqual([
      'beginning_capital_balance = 9850000 USD, p1 "Beginning capital 9,850,000"',
      'contributions_in_period: none, p1 "Contributions -". The paper prints a dash here.',
      'distributions_in_period = 40000 USD, p1 "Distributions (40,000)"',
      'net_gain_loss = 215000 USD, p1 "Net gain 215,000"',
      'ending_capital_balance = 10025000 USD, p1 "Ending capital 10,025,000"',
    ]);
  });

  const wide = {
    width: 792,
    height: 612,
    stops: [left(72), ...[330, 410, 480, 550, 640].map(right)],
  };
  const quarterly = ['18,400,000', '1,250,000', '(400,000)', '500,000', '19,750,000'];
  const yearly = ['16,150,000', '3,000,000', '(900,000)', '1,500,000', '19,750,000'];
  const whole = ['0', '17,500,000', '(2,100,000)', '4,350,000', '19,750,000'];
  const QUARTER = [
    'contributions_to_date = 17500000 USD',
    'distributions_to_date = 2100000 USD',
    'beginning_capital_balance = 18400000 USD',
    'contributions_in_period = 1250000 USD',
    'distributions_in_period = 400000 USD',
    'net_gain_loss = 500000 USD',
    'ending_capital_balance = 19750000 USD',
  ];
  /** A statement for a quarter that names no investor, its figures without their words. */
  const ofQuarter = async (draw: (p: Page) => void): Promise<Told & { brief: string[] }> => {
    const read = await told([
      page((p) => {
        p.text('Example Growth Partners III, L.P.');
        p.text('Capital Account Statement');
        p.text('Quarter ended September 30, 2026');
        p.text('Amounts in USD');
        draw(p);
      }, wide),
    ]);
    const figures = read.figures.filter((figure) => !figure.startsWith('period'));
    return { ...read, brief: figures.map((figure) => figure.split(',')[0] ?? '') };
  };

  it.each([
    ['Q3 2026', 'YTD 2026'],
    ['Q3 2026', '2026 YTD'],
    ['2026 QTD', '2026 Year to date'],
    ['Three months ended September 30, 2026', 'Year to date 2026'],
  ])('takes the row of "%s", and "%s" for a time and nobody\u2019s name', async (first, second) => {
    const { names, brief, notes } = await ofQuarter((p) => {
      p.row('Period', 'Opening NAV', 'Contributions', 'Distributions', 'Net gain', 'Closing NAV');
      p.row(first, ...quarterly);
      p.row(second, ...yearly);
      p.row('Inception to date', ...whole);
    });
    expect(names.map((name) => name.split(',')[0])).toEqual([
      'fund ?= Example Growth Partners III',
    ]);
    expect(brief).toEqual(QUARTER);
    expect(notes).toEqual([]);
  });

  it.each([
    ['Quarter ended September 30, 2026', 'YTD Q3 2026', 'Q3 2026'],
    ['Quarter ended September 30, 2026', 'YTD Q3 2026', 'QTD Q3 2026'],
    ['Quarter ended September 30, 2026', 'YTD Sep-26', 'QTD Sep-26'],
    ['As of September 30, 2026', 'Year to date Sep-26', 'Quarter to date Sep-26'],
  ])(
    'takes the quarter from "%s", with "%s" and "%s" over the columns',
    async (time, year, now) => {
      const { figures, notes } = await told([
        page((p) => {
          p.text('Example Growth Partners III, L.P.');
          p.text('Capital Account Statement');
          p.text(time);
          p.text('Amounts in USD');
          p.stops([left(72), right(300), right(420), right(540)]);
          p.row('', year, now, 'Inception to Sep-26');
          const names = [
            'Opening balance',
            'Contributions',
            'Distributions',
            'Gain',
            'Closing balance',
          ];
          names.forEach((name, at) => {
            p.row(name, yearly[at] ?? '', quarterly[at] ?? '', whole[at] ?? '');
          });
        }, wide),
      ]);
      const amounts = figures.flatMap(
        (figure) => /^(?!period|closing_date)[^,]* USD/.exec(figure) ?? [],
      );
      expect(amounts).toEqual(QUARTER);
      expect(notes).toEqual([]);
    },
  );

  it('takes the quarter of its title from a list of quarters, and not the first of them', async () => {
    const { brief, notes } = await ofQuarter((p) => {
      p.row('Period', 'Opening NAV', 'Contributions', 'Distributions', 'Net gain', 'Closing NAV');
      p.row('Q1 2026', '16,150,000', '1,000,000', '(300,000)', '400,000', '17,250,000');
      p.row('Q2 2026', '17,250,000', '750,000', '(200,000)', '600,000', '18,400,000');
      p.row('Q3 2026', ...quarterly);
      p.row('YTD 2026', ...yearly);
      p.row('Inception to date', ...whole);
    });
    expect(brief).toEqual(QUARTER);
    expect(notes).toEqual([]);
  });

  it('takes the last of a list of years, each named by its number alone', async () => {
    const { names, figures } = await told([
      page((p) => {
        p.text('Example Growth Partners III, L.P.');
        p.text('Capital Account Statement');
        p.text('Year ended December 31, 2025');
        p.text('Amounts in USD');
        p.row('Year', 'Opening NAV', 'Contributions', 'Distributions', 'Net gain', 'Closing NAV');
        p.row('2023', '3,000,000', '5,000,000', '0', '450,000', '8,450,000');
        p.row('2024', '8,450,000', '4,100,000', '(500,000)', '850,000', '12,900,000');
        p.row('2025', '12,900,000', '2,900,000', '(700,000)', '1,050,000', '16,150,000');
      }, wide),
    ]);
    expect(names).toHaveLength(1);
    expect(figures.map((figure) => figure.split(',')[0])).toEqual([
      'period_end = 2025-12-31 DATE',
      'beginning_capital_balance = 12900000 USD',
      'contributions_in_period = 2900000 USD',
      'distributions_in_period = 700000 USD',
      'net_gain_loss = 1050000 USD',
      'ending_capital_balance = 16150000 USD',
      'period_start: none. The paper names the time ended Dec 31',
    ]);
  });

  it.each(['Period', 'Reporting period', 'Period:'])(
    'reads the times over the columns behind "%s"',
    async (words) => {
      const { brief, notes } = await ofQuarter((p) => {
        p.stops([left(72), right(330), right(480), right(640)]);
        p.row(words, 'YTD', 'QTD', 'Since inception');
        [
          'Opening balance',
          'Contributions',
          'Distributions',
          'Net gain',
          'Closing balance',
        ].forEach((name, index) => {
          p.row(name, yearly[index] ?? null, quarterly[index] ?? null, whole[index] ?? null);
        });
      });
      expect(brief).toEqual(QUARTER);
      expect(notes).toEqual([]);
    },
  );

  it('takes one column under "Period | Year to date" for no quarter', async () => {
    const { figures, notes } = await ofQuarter((p) => {
      p.stops([left(72), right(480)]);
      p.row('Period', 'Year to date');
      p.row('Opening balance', '16,150,000');
      p.row('Contributions', '3,000,000');
      p.row('Net gain', '600,000');
      p.row('Closing balance', '19,750,000');
    });
    expect(figures).toContain(
      'contributions_in_period ?= 3000000 USD, p1 "Contributions 3,000,000". It is for the year to date, and the paper is for the time from Jul 1, 2026.',
    );
    expect(notes).toEqual([
      'The lines of the period are for the year to date, from Jan 1, 2026: the paper gives no others.',
    ]);
  });

  it.each([
    ['Opening', 'Closing'],
    ['Beginning', 'Ending'],
    ['Brought forward', 'Carried forward'],
  ])('knows the balances by "%s" and "%s" beside the lines between them', async (first, last) => {
    const down = await ofQuarter((p) => {
      p.stops([left(72), right(480), right(640)]);
      p.row('', 'QTD', 'ITD');
      [first, 'Contributions', 'Distributions', 'Net gain', last].forEach((name, index) => {
        p.row(name, quarterly[index] ?? null, whole[index] ?? null);
      });
    });
    expect(down.brief).toEqual(QUARTER);
    const across = await ofQuarter((p) => {
      // A field of the paper that reaches over the first column is no part of its heading.
      p.text('Statement period: from July 1, 2026 to September 30, 2026');
      p.skip(8);
      p.row('Period', first, 'Contributions', 'Distributions', 'Net gain', last);
      p.row('QTD', ...quarterly);
      p.row('ITD', ...whole);
    });
    expect(across.brief).toEqual(QUARTER);
  });

  it.each(['Commitment roll-forward', 'Remaining to be called', 'Uncalled capital'])(
    'takes "Beginning" and "Ending" under "%s" for no balance of the account',
    async (words) => {
      const { brief } = await ofQuarter((p) => {
        p.stops([left(72), right(480)]);
        p.text(words);
        p.row('Beginning', '15,000,000');
        p.row('Contributions', '(1,250,000)');
        p.row('Ending', '13,750,000');
      });
      expect(brief.filter((figure) => figure.includes('balance'))).toEqual([]);
    },
  );

  it('does not lay the time under a title on the column it happens to end with', async () => {
    const across = [center(127), center(255), center(400)];
    const read = await figuresOf((p) => {
      p.text('CAPITAL ACCOUNT STATEMENT');
      p.stops([left(72), left(180)]);
      p.row('Fund', 'Example Growth Partners III, L.P.');
      p.row('Limited Partner', 'Sample Beach Co-Invest I, L.P.');
      p.text('For the nine months ended September 30, 2026');
      p.text('Amounts in USD');
      p.rowAt(across, ['Total capital commitment', 'Contributions', 'Remaining commitment']);
      p.rowAt(across, ['49,000,000', '12,397,307', '36,602,693']);
      p.skip(8);
      p.stops([left(72), right(540)]);
      p.row('', 'Year-to-date');
      p.row('Beginning balance', '7,294,154');
      p.row('Capital calls', '3,826,962');
      p.row('Distributions', '(1,657,526)');
      p.row('Net gain', '176,143');
      p.row('Ending balance', '9,639,733');
    });
    expect(read).toEqual([
      'total_commitment = 49000000 USD, p1 "49,000,000"',
      'contributions_to_date = 12397307 USD, p1 "12,397,307"',
      'unfunded_commitment = 36602693 USD, p1 "36,602,693"',
      'beginning_capital_balance = 7294154 USD, p1 "Beginning balance 7,294,154"',
      'contributions_in_period = 3826962 USD, p1 "Capital calls 3,826,962"',
      'distributions_in_period = 1657526 USD, p1 "Distributions (1,657,526)"',
      'net_gain_loss = 176143 USD, p1 "Net gain 176,143"',
      'ending_capital_balance = 9639733 USD, p1 "Ending balance 9,639,733"',
    ]);
  });

  it('takes twelve months for the time of the paper when it says so', async () => {
    const read = await figuresOf((p) => {
      p.text('Example Growth Partners III, L.P.');
      p.text('Capital Account Statement');
      p.text('For the twelve months ended June 30, 2026');
      p.text('Limited Partner: Sample Beach Co-Invest I, L.P.');
      p.stops([left(72), right(540)]);
      p.row('Amounts in USD', 'Twelve months ended June 30, 2026');
      p.row('Opening balance', '20,517,000');
      p.row('Paid-in capital', '1,651,000');
      p.row('Distributions', '880,000');
      p.row('Net gain', '2,226,000');
      p.row('Closing balance', '23,514,000');
    });
    expect(read).toEqual([
      'beginning_capital_balance = 20517000 USD, p1 "Opening balance 20,517,000"',
      'contributions_in_period = 1651000 USD, p1 "Paid-in capital 1,651,000"',
      'distributions_in_period = 880000 USD, p1 "Distributions 880,000"',
      'net_gain_loss = 2226000 USD, p1 "Net gain 2,226,000"',
      'ending_capital_balance = 23514000 USD, p1 "Closing balance 23,514,000"',
    ]);
  });

  it('keeps the fields at the head of a statement out of the columns under them', async () => {
    const across = [center(130), center(250), center(380), center(500)];
    const read = await figuresOf((p) => {
      p.text('Investor Capital Account Statement');
      p.stops([left(72), left(180)]);
      p.row('Fund', 'Example Growth Partners III, L.P.');
      p.row('Limited Partner', 'Sample Beach Co-Invest I, L.P.');
      p.row('Statement date', 'December 31, 2025');
      p.text('Q4 2025');
      p.text('Amounts in USD');
      p.rowAt(across, ['Commitment', 'Cumulative contributions', 'Distributed', 'Undrawn']);
      p.rowAt(across, ['55,000,000', '26,872,727', '8,171,074', '28,127,273']);
      p.skip(8);
      p.stops([left(72), right(430), right(540)]);
      p.row('', 'Q4 2025', 'Q3 2025');
      p.row('Opening balance', '40,612,905', '39,250,647');
      p.row('Drawdowns', '-', '1,100,000');
      p.row('Distributions', '(666,224)', '(550,000)');
      p.row('Net income', '258,962', '812,258');
      p.row('Closing balance', '40,205,643', '40,612,905');
    });
    expect(read).toEqual([
      'total_commitment = 55000000 USD, p1 "55,000,000"',
      'contributions_to_date = 26872727 USD, p1 "26,872,727"',
      'distributions_to_date = 8171074 USD, p1 "8,171,074"',
      'unfunded_commitment = 28127273 USD, p1 "28,127,273"',
      'beginning_capital_balance = 40612905 USD, p1 "Opening balance 40,612,905"',
      'contributions_in_period: none, p1 "Drawdowns -". The paper prints a dash here.',
      'distributions_in_period = 666224 USD, p1 "Distributions (666,224)"',
      'net_gain_loss = 258962 USD, p1 "Net income 258,962"',
      'ending_capital_balance = 40205643 USD, p1 "Closing balance 40,205,643"',
    ]);
  });

  it('lets the sum of a commitment say the time of its lines, against the column they stand in', async () => {
    const summary = (paidOut: string, again: string | null) => (p: Page) => {
      p.text('Example Growth Partners III, L.P.');
      p.text('Capital Account Statement, June 30, 2026');
      p.text('Limited Partner: Sample Beach Co-Invest I, L.P.');
      p.stops([left(72), right(430), right(540)]);
      p.row('Amounts in USD', 'This quarter', 'YTD');
      p.row('Net asset value, beginning of period', '39,111,000', '37,382,000');
      p.row('Paid-in capital', '1,943,000', '3,323,000');
      p.row('Distributions', '788,000', '1,708,000');
      p.row('Net profit', '2,043,000', '3,312,000');
      p.row('Closing net asset value', '42,309,000', '42,309,000');
      p.row('Committed capital', null, '46,000,000');
      p.row('Contributed', null, '31,875,000');
      p.row(paidOut, null, '9,580,000');
      if (again !== null) p.row(again, null, '1,000,000');
      p.row('Unfunded commitment', null, again === null ? '14,125,000' : '15,125,000');
    };
    const of = async (draw: (p: Page) => void): Promise<string[]> =>
      (await figuresOf(draw)).filter((figure) => /_(?:to_date|commitment) /.test(figure));
    expect(await of(summary('Distributions since inception', null))).toEqual([
      'total_commitment = 46000000 USD, p1 "Committed capital 46,000,000"',
      'contributions_to_date = 31875000 USD, p1 "Contributed 31,875,000"',
      'distributions_to_date = 9580000 USD, p1 "Distributions since inception 9,580,000"',
      'unfunded_commitment = 14125000 USD, p1 "Unfunded commitment 14,125,000"',
    ]);
    // The lines beside a proven one are of its time, and what may be called again is of the sum.
    expect(await of(summary('Distributed', 'Recallable distributions'))).toEqual([
      'total_commitment = 46000000 USD, p1 "Committed capital 46,000,000"',
      'contributions_to_date = 31875000 USD, p1 "Contributed 31,875,000"',
      'distributions_to_date = 9580000 USD, p1 "Distributed 9,580,000"',
      'unfunded_commitment = 15125000 USD, p1 "Unfunded commitment 15,125,000"',
      'recallable_to_date = 1000000 USD, p1 "Recallable distributions 1,000,000"',
    ]);
  });
});

describe('a statement that leaves something open', () => {
  it('answers the totals of several accounts, and no account over the period', async () => {
    expect(await told(STATEMENTS.severalAccounts())).toEqual({
      kind: 'capital_account in USD: Statement of Investor Accounts as of June 30, 2026',
      names: [
        'fund = Example Growth Partners III, L.P., p1 "Example Growth Partners III, L.P."',
        'investor: none. The paper lists 2 accounts: Sample Beach Co-Invest I, L.P. and Sample Beach Co-Invest II, L.P.',
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "Statement of Investor Accounts as of June 30, 2026"',
        'total_commitment = 25000000 USD, p1 "Total 25,000,000"',
        'contributions_to_date = 19500000 USD, p1 "Total 25,000,000 19,500,000"',
        'distributions_to_date = 4300000 USD, p1 "Total 25,000,000 19,500,000 4,300,000"',
        'unfunded_commitment = 5500000 USD, p1 "Total 25,000,000 19,500,000 4,300,000 5,500,000"',
        `beginning_capital_balance: none. ${TWO_ACCOUNTS}`,
        `contributions_in_period: none. ${TWO_ACCOUNTS}`,
        `distributions_in_period: none. ${TWO_ACCOUNTS}`,
        `net_gain_loss: none. ${TWO_ACCOUNTS}`,
        `ending_capital_balance: none. ${TWO_ACCOUNTS}`,
      ],
      missing:
        'investor_share_pct period_start fees_in_period management_fees partnership_expenses investment_income realized_gain unrealized_gain carried_interest recallable_to_date net_irr tvpi dpi rvpi',
      checks: [
        'yes Commitments of the accounts: The 2 accounts add to 25,000,000, as the total says.',
        'yes Contributions to date of the accounts: The 2 accounts add to 19,500,000, as the total says.',
        'yes Distributions to date of the accounts: The 2 accounts add to 4,300,000, as the total says.',
        'yes Unfunded commitments of the accounts: The 2 accounts add to 5,500,000, as the total says.',
        'yes Commitment less contributions: 25,000,000 committed - 19,500,000 paid in = 5,500,000, as the unfunded commitment says.',
      ],
      notes: [TWO_ACCOUNTS],
    });
  });

  it.each([
    ['(3,000,000)', '(1,000,000)', '(4,000,000)'],
    ['-3,000,000', '-1,000,000', '-4,000,000'],
    ['3,000,000-', '1,000,000-', '4,000,000-'],
  ])('adds up several accounts whose distributions are written "%s"', async (one, two, all) => {
    const { figures, checks } = await told([
      page(
        (p) => {
          p.text('Statement of Investor Accounts as of September 30, 2026');
          p.row('Account', 'Commitment', 'Contributions to date', 'Distributions to date');
          p.row('Sample Beach Co-Invest I, L.P.', '30,000,000', '24,000,000', one);
          p.row('Sample Beach Co-Invest II, L.P.', '10,000,000', '8,000,000', two);
          p.row('Total', '40,000,000', '32,000,000', all);
        },
        { stops: [left(72), right(300), right(420), right(540)], size: 8 },
      ),
    ]);
    expect(checks[2]).toBe(
      'yes Distributions to date of the accounts: The 2 accounts add to 4,000,000, as the total says.',
    );
    expect(figures.join(' ')).not.toContain('do not add up');
  });

  it('answers the first account when the file holds one for each of two, and says so', async () => {
    expect(await told(STATEMENTS.twoInOneFile())).toEqual({
      kind: 'capital_account in USD: Capital Account Statement',
      names: [
        'fund = Example Growth Partners III, L.P., p1 "Example Growth Partners III, L.P."',
        'investor = Sample Beach Co-Invest I, L.P., p1 "Investor: Sample Beach Co-Invest I, L.P."',
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "Quarter ended June 30, 2026"',
        'beginning_capital_balance = 2000000 USD, p1 "Beginning balance $2,000,000"',
        'contributions_in_period = 100000 USD, p1 "Contributions 100,000"',
        'distributions_in_period = 0 USD, p1 "Distributions 0"',
        'net_gain_loss = 40000 USD, p1 "Net gain 40,000"',
        'ending_capital_balance = 2140000 USD, p1 "Ending balance $2,140,000"',
        `period_start: none. ${NO_FIRST_DAY}`,
      ],
      missing:
        'total_commitment contributions_to_date distributions_to_date unfunded_commitment investor_share_pct fees_in_period management_fees partnership_expenses investment_income realized_gain unrealized_gain carried_interest recallable_to_date net_irr tvpi dpi rvpi',
      checks: [
        'yes Opening to closing balance: 2,000,000 at the start + 100,000 contributed + 40,000 of net gain = 2,140,000, as the paper says.',
      ],
      notes: [
        'The file holds 2 capital account statements: for Sample Beach Co-Invest I, L.P. on page 1 and for Sample Beach Co-Invest II, L.P. on page 2. Only the first is read here.',
      ],
    });
  });

  it('says by how much the lines miss the balance under them', async () => {
    expect(await told(STATEMENTS.doesNotAddUp())).toEqual({
      kind: 'capital_account in USD: Capital Account Statement',
      names: [
        `fund ?= Example Ridge Partners I, L.P., p1 "Example Ridge Partners I, L.P.". ${HEAD}`,
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "Quarter ended June 30, 2026"',
        'total_commitment = 2000000 USD, p1 "Total commitment $2,000,000"',
        'contributions_to_date = 1300000 USD, p1 "Contributions to date 1,300,000"',
        'unfunded_commitment ?= 650000 USD, p1 "Unfunded commitment $650,000". The commitment less the contributions is another figure.',
        `beginning_capital_balance ?= 1000000 USD, p1 "Beginning balance $1,000,000". ${NO_SUM}`,
        `contributions_in_period ?= 200000 USD, p1 "Contributions 200,000". ${NO_SUM}`,
        `distributions_in_period ?= 50000 USD, p1 "Distributions (50,000)". ${NO_SUM}`,
        `net_gain_loss ?= 30000 USD, p1 "Net gain 30,000". ${NO_SUM}`,
        `ending_capital_balance ?= 1190000 USD, p1 "Ending balance $1,190,000". ${NO_SUM}`,
        `period_start: none. ${NO_FIRST_DAY}`,
      ],
      missing:
        'distributions_to_date investor_share_pct fees_in_period management_fees partnership_expenses investment_income realized_gain unrealized_gain carried_interest recallable_to_date net_irr tvpi dpi rvpi',
      checks: [
        'NO Opening to closing balance: 1,000,000 at the start + 200,000 contributed - 50,000 distributed + 30,000 of net gain = 1,180,000, and the paper says 1,190,000: 10,000 apart.',
        'NO Commitment less contributions: 2,000,000 committed - 1,300,000 paid in = 700,000, and the paper says 650,000 is unfunded: 50,000 apart. Fees paid outside the commitment, or distributions that may be called again, can explain it.',
      ],
      notes: [],
    });
  });

  it('keeps a dash a gap, and says what the parts of the gain come to', async () => {
    expect(await told(STATEMENTS.yearSoFar())).toEqual({
      kind: 'capital_account in USD: Capital Account Statement',
      names: [`fund ?= Example Summit Fund VII, L.P., p1 "Example Summit Fund VII, L.P.". ${HEAD}`],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "For the period January 1, 2026 to June 30, 2026"',
        'beginning_capital_balance = 5000000 USD, p1 "Partner\u2019s capital, December 31, 2025 $5,000,000"',
        'contributions_in_period: none, p1 "Capital contributions \u2013". The paper prints a dash here.',
        'distributions_in_period = 400000 USD, p1 "Capital distributions (400,000)"',
        'net_gain_loss: none. The paper gives the gain in parts and no total: Net investment income 35,000 and Net appreciation on investments 165,000, together 200,000.',
        'ending_capital_balance = 4800000 USD, p1 "Partner\u2019s capital, June 30, 2026 $4,800,000"',
        'period_start = 2026-01-01 DATE, p1 "For the period January 1, 2026"',
        `investment_income ?= 35000 USD, p1 "Net investment income 35,000". ${AFTER_COSTS}`,
      ],
      missing:
        'total_commitment contributions_to_date distributions_to_date unfunded_commitment investor_share_pct fees_in_period management_fees partnership_expenses realized_gain unrealized_gain carried_interest recallable_to_date net_irr tvpi dpi rvpi',
      checks: [
        'yes Opening to closing balance: 5,000,000 at the start - 400,000 distributed + 200,000 of gains, income and costs = 4,800,000, as the paper says.',
      ],
      notes: [],
    });
  });

  it.each([
    ...['As Restated', 'June 30, 2026 (restated)', 'Tax Basis', 'Local Currency', 'Pro Forma'],
    ...['Estimated', 'June 30, 2026 (estimated)', 'Q2 2026 Est.'],
    ...['Before Carried Interest', 'Gross of Carry'],
  ])('is not sure under words it does not know, and quotes them: "%s"', async (words) => {
    const { figures } = await told([
      slipOf(
        [
          'Example Granite Fund II, L.P.',
          'Capital Account Statement',
          'Investor: Sample Beach Co-Invest I, L.P.',
          'For the quarter ended June 30, 2026 (in U.S. dollars)',
        ],
        [
          ['', words],
          ['Beginning balance', '18,420,000'],
          ['Contributions', '2,000,000'],
          ['Net gain', '520,000'],
          ['Ending balance', '20,940,000'],
        ],
      ),
    ]);
    const WORDS = `The words over it say more than is known here: "${words}".`;
    expect(figures.filter((figure) => figure.startsWith('ending'))).toEqual([
      `ending_capital_balance ?= 20940000 USD, p1 "Ending balance 20,940,000". ${WORDS}`,
    ]);
    expect(figures.filter((figure) => figure.includes(WORDS))).toHaveLength(4);
  });

  it.each([
    ['Local Currency', 'USD'],
    ['USD', 'Local Currency'],
    ['Tax Basis', 'Amount'],
  ])('takes a column under words it knows before one beside it: "%s | %s"', async (...over) => {
    const known = over.findIndex((words) => ['USD', 'Amount'].includes(words));
    const row = (name: string, ours: string, others: string): string[] =>
      known === 0 ? [name, ours, others] : [name, others, ours];
    const { figures, notes } = await told([
      page((p) => {
        p.text('Example Granite Fund II, L.P.');
        p.text('Capital Account Statement');
        p.text('Investor: Sample Beach Co-Invest I, L.P.');
        p.text('For the quarter ended June 30, 2026 (in U.S. dollars)');
        p.stops([left(72), right(400), right(520)]);
        p.row('', ...over);
        p.row(...row('Beginning balance', '18,420,000', '16,000,000'));
        p.row(...row('Contributions', '2,000,000', '1,740,000'));
        p.row(...row('Net gain', '520,000', '450,000'));
        p.row(...row('Ending balance', '20,940,000', '18,190,000'));
        p.row(...row('Total commitment', '50,000,000', '43,500,000'));
      }),
    ]);
    const answered = figures.flatMap(
      (figure) => /^(\w+) (\??= \d+ USD)/.exec(figure)?.slice(1) ?? [],
    );
    expect(answered).toEqual([
      ...['total_commitment', '= 50000000 USD'],
      ...['beginning_capital_balance', '= 18420000 USD'],
      ...['contributions_in_period', '= 2000000 USD'],
      ...['net_gain_loss', '= 520000 USD'],
      ...['ending_capital_balance', '= 20940000 USD'],
    ]);
    expect(notes).toEqual([]);
  });

  it('is not sure of an account under a line that calls it an estimate', async () => {
    const { figures } = await told([
      slipOf(
        [
          'Example Granite Fund II, L.P.',
          'Capital Account Statement',
          'Investor: Sample Beach Co-Invest I, L.P.',
          'For the quarter ended June 30, 2026 (in U.S. dollars)',
          'Estimated',
        ],
        [
          ['Beginning balance', '18,420,000'],
          ['Contributions', '2,000,000'],
          ['Net gain', '520,000'],
          ['Ending balance', '20,940,000'],
        ],
      ),
    ]);
    expect(figures.filter((figure) => figure.startsWith('ending'))).toEqual([
      'ending_capital_balance ?= 20940000 USD, p1 "Ending balance 20,940,000". The words over it say more than is known here: "Estimated".',
    ]);
  });

  it('is not sure of two columns with nothing over them, and quotes both', async () => {
    expect(await told(STATEMENTS.unnamedColumns())).toEqual({
      kind: 'capital_account in null: Capital Account Statement',
      names: [`fund ?= Example Delta Fund II, L.P., p1 "Example Delta Fund II, L.P.". ${HEAD}`],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "As of June 30, 2026"',
        `beginning_capital_balance ?= 1000000 (1000000), p1 "Beginning balance 1,000,000". ${NO_CURRENCY} ${TWO_COLUMNS}`,
        `contributions_in_period ?= 100000 (100000), p1 "Contributions 100,000". ${NO_CURRENCY} ${TWO_COLUMNS}`,
        `distributions_in_period ?= 40000 (40000), p1 "Distributions (40,000)". ${NO_CURRENCY} ${TWO_COLUMNS}`,
        `net_gain_loss ?= 15000 (15000), p1 "Net gain 15,000". ${NO_CURRENCY} ${TWO_COLUMNS}`,
        `ending_capital_balance ?= 1075000 (1075000), p1 "Ending balance 1,075,000". ${NO_CURRENCY} ${TWO_COLUMNS}`,
      ],
      missing:
        'total_commitment contributions_to_date distributions_to_date unfunded_commitment investor_share_pct period_start fees_in_period management_fees partnership_expenses investment_income realized_gain unrealized_gain carried_interest recallable_to_date net_irr tvpi dpi rvpi',
      checks: [
        'yes Opening to closing balance: 1,000,000 at the start + 100,000 contributed - 40,000 distributed + 15,000 of net gain = 1,075,000, as the paper says.',
      ],
      notes: [TWO_COLUMNS],
    });
  });

  it('reads six columns under the investor and a date, with labels over two lines', async () => {
    expect(await told(STATEMENTS.systemPrinted())).toEqual({
      kind: 'capital_account in USD: Capital Account Statement',
      names: [
        'fund = Sample Harbor Opportunities Fund IV, L.P., p1 "Sample Harbor Opportunities Fund IV, L.P."',
        'investor = Sample Beach Co-Invest I, L.P., p1 "Investor: Sample Beach Co-Invest I, L.P."',
      ],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "For the period ended June 30, 2026"',
        'total_commitment = 25000000 USD, p1 "Total commitment 25,000,000"',
        'contributions_to_date = 19500000 USD, p1 "Contributions 1,750,000 3,000,000 19,500,000"',
        'distributions_to_date = 4300000 USD, p1 "Distributions (including recallable distributions (800,000) (1,250,000) (4,300,000)"',
        'unfunded_commitment = 5500000 USD, p1 "Unfunded commitment 5,500,000"',
        'beginning_capital_balance = 18250000 USD, p1 "Opening net asset value $ 18,250,000"',
        'contributions_in_period = 1750000 USD, p1 "Contributions 1,750,000"',
        'distributions_in_period = 800000 USD, p1 "Distributions (including recallable distributions (800,000)"',
        'net_gain_loss: none. The paper gives the gain in parts and no total: Net investment income / (loss) -87,500, Net realized gain / (loss) on investments 310,000 and Net change in unrealized gain / (loss) on investments 627,500, together 850,000.',
        'ending_capital_balance = 20050000 USD, p1 "Closing net asset value $ 20,050,000"',
        `investment_income ?= -87500 USD, p1 "Net investment income / (loss) (87,500)". ${AFTER_COSTS}`,
        'realized_gain = 310000 USD, p1 "Net realized gain / (loss) on investments 310,000"',
        'unrealized_gain = 627500 USD, p1 "Net change in unrealized gain / (loss) on 627,500"',
        'net_irr = 0.148 PCT, p1 "Your account 14.8%"',
        'tvpi = 1.25, p1 "Your account 14.8% 1.25x"',
        'dpi = 0.22, p1 "Your account 14.8% 1.25x 0.22x"',
        'rvpi = 1.03, p1 "Your account 14.8% 1.25x 0.22x 1.03x"',
      ],
      missing:
        'investor_share_pct period_start fees_in_period management_fees partnership_expenses carried_interest recallable_to_date',
      checks: [
        'yes Opening to closing balance: 18,250,000 at the start + 1,750,000 contributed - 800,000 distributed + 850,000 of gains, income and costs = 20,050,000, as the paper says.',
        'yes One closing balance in every column: The 3 columns that end on this day all close on 20,050,000.',
        'yes Commitment less contributions: 25,000,000 committed - 19,500,000 paid in = 5,500,000, as the unfunded commitment says.',
        'yes DPI and RVPI make TVPI: 0.22 + 1.03 = 1.25, as the paper says.',
      ],
      notes: [],
    });
  });

  it('is not sure of an account titled in the plural that names no investor', async () => {
    const { names, figures, checks } = await told([
      slipOf(
        [
          'Statement of Partners\u2019 Capital',
          'For the quarter ended June 30, 2026',
          'Example Growth Partners III, L.P.',
        ],
        [
          ['Beginning balance', '$1,000,000'],
          ['Contributions', '$100,000'],
          ['Net gain', '$15,000'],
          ['Ending balance', '$1,115,000'],
        ],
      ),
    ]);
    expect(names).toEqual([
      `fund ?= Example Growth Partners III, L.P., p1 "Example Growth Partners III, L.P.". ${HEAD}`,
    ]);
    expect(figures).toEqual([
      'period_end = 2026-06-30 DATE, p1 "For the quarter ended June 30, 2026"',
      `beginning_capital_balance ?= 1000000 USD, p1 "Beginning balance $1,000,000". ${PLURAL}`,
      `contributions_in_period ?= 100000 USD, p1 "Contributions $100,000". ${PLURAL}`,
      `net_gain_loss ?= 15000 USD, p1 "Net gain $15,000". ${PLURAL}`,
      `ending_capital_balance ?= 1115000 USD, p1 "Ending balance $1,115,000". ${PLURAL}`,
      `period_start: none. ${NO_FIRST_DAY}`,
    ]);
    expect(checks).toEqual([
      'yes Opening to closing balance: 1,000,000 at the start + 100,000 contributed + 15,000 of net gain = 1,115,000, as the paper says.',
    ]);
  });

  it('answers the one account of two investors, and lists them for the name', async () => {
    const { names, figures } = await told([
      slipOf(
        [
          'Capital Account Statement',
          'For the quarter ended June 30, 2026',
          'Fund: Example Growth Partners III, L.P.',
          'Investor: Sample Beach Co-Invest I, L.P.',
          'Investor: Sample Beach Co-Invest II, L.P.',
        ],
        [
          ['Beginning balance', '$1,000,000'],
          ['Contributions', '$100,000'],
          ['Net gain', '$15,000'],
          ['Ending balance', '$1,115,000'],
        ],
      ),
    ]);
    expect(names).toEqual([
      'fund = Example Growth Partners III, L.P., p1 "Fund: Example Growth Partners III, L.P."',
      'investor: none. The paper lists 2 accounts: Sample Beach Co-Invest I, L.P. and Sample Beach Co-Invest II, L.P.',
    ]);
    expect(figures.slice(1, 5)).toEqual([
      'beginning_capital_balance = 1000000 USD, p1 "Beginning balance $1,000,000"',
      'contributions_in_period = 100000 USD, p1 "Contributions $100,000"',
      'net_gain_loss = 15000 USD, p1 "Net gain $15,000"',
      'ending_capital_balance = 1115000 USD, p1 "Ending balance $1,115,000"',
    ]);
  });

  it.each([
    ['is one of a whole vehicle', 'Statement of Changes in Net Assets', PLURAL],
    ['is one of all members', 'Statement of Changes in Members\u2019 Equity', PLURAL],
    ['is not known', 'Condensed Interim Accounts', UNTITLED],
  ])('is sure of no amount where the title %s and nobody is named', async (_how, title, why) => {
    const { figures } = await told([
      slipOf(
        ['Example Growth Partners III, L.P.', title, 'For the quarter ended June 30, 2026'],
        [
          ['Total commitments', '$850,000,000'],
          ['Balance, beginning of period', '$420,000,000'],
          ['Contributions', '$15,000,000'],
          ['Management fees', '($4,000,000)'],
          ['Net income', '$12,000,000'],
          ['Balance, end of period', '$443,000,000'],
        ],
      ),
    ]);
    const money = figures.filter((figure) => figure.includes(' USD,'));
    expect(money.length).toBeGreaterThan(4);
    for (const figure of money) expect(figure).toMatch(new RegExp(`^\\w+ \\?= .* ${why}$`));
  });

  it('does not take the whole vehicle for our own account', async () => {
    expect(await told(STATEMENTS.wholeVehicle())).toEqual({
      kind: 'capital_account in USD: STATEMENT OF CHANGES IN PARTNERS\u2019 CAPITAL',
      names: [`fund ?= EXAMPLE CEDAR FUND, L.P., p1 "EXAMPLE CEDAR FUND, L.P.". ${HEAD}`],
      figures: [
        'period_end = 2026-06-30 DATE, p1 "FOR THE QUARTER ENDED JUNE 30, 2026"',
        `beginning_capital_balance: none. ${WHOLE_ONLY}`,
        `contributions_in_period: none. ${WHOLE_ONLY}`,
        `distributions_in_period: none. ${WHOLE_ONLY}`,
        `net_gain_loss: none. ${WHOLE_ONLY}`,
        `ending_capital_balance: none. ${WHOLE_ONLY}`,
        `period_start: none. ${NO_FIRST_DAY}`,
      ],
      missing:
        'total_commitment contributions_to_date distributions_to_date unfunded_commitment investor_share_pct fees_in_period management_fees partnership_expenses investment_income realized_gain unrealized_gain carried_interest recallable_to_date net_irr tvpi dpi rvpi',
      checks: [],
      notes: [WHOLE_ONLY],
    });
  });
});

describe('the unit of a statement', () => {
  const figures = async (unit: string, ...amounts: string[]): Promise<string[]> => {
    const names = ['Total commitment', 'Contributions since inception', 'Ending capital balance'];
    const { figures } = await told([
      slipOf(
        ['Capital Account Statement', 'As of June 30, 2026', unit],
        names.map((name, index) => [name, amounts[index] ?? '']),
      ),
    ]);
    return figures.slice(1);
  };

  it('is the one over its amounts, with the quote a word processor sets there', async () => {
    expect(await figures('(EUR \u2018000)', '15,000', '11,650', '12,400')).toEqual([
      'total_commitment = 15000 (15000000), p1 "Total commitment 15,000"',
      'contributions_to_date = 11650 (11650000), p1 "Contributions since inception 11,650"',
      'ending_capital_balance = 12400 (12400000), p1 "Ending capital balance 12,400"',
    ]);
  });

  it.each(['EUR', 'All amounts in EUR'])(
    'is not taken for whole euros where "%s" stands over amounts too small for an account',
    async (line) => {
      const [commitment] = await figures(line, '15,000', '11,650', '12,400');
      expect(commitment).toBe(
        'total_commitment ?= 15000 (15000), p1 "Total commitment 15,000". The paper does not name the unit of its amounts, and in whole units the largest would be only 15,000: they may be in thousands.',
      );
      const [small] = await figures(line, '650,000', '420,000', '455,300');
      expect(small).toBe('total_commitment = 650000 (650000), p1 "Total commitment 650,000"');
    },
  );

  it('is not that of an amount with a unit of its own', async () => {
    const own = 'total_commitment = 25.0 USD_M, p1 "Total commitment $25.0 million"';
    const thousands =
      'and in whole units the largest would be only 12,400: they may be in thousands.';
    const full =
      'The unit the paper names would make one of its amounts 11,650,000,000: they may be printed in full.';
    expect(await figures('All amounts in USD', '$25.0 million', '11,650', '12,400')).toEqual([
      own,
      `contributions_to_date ?= 11650 USD, p1 "Contributions since inception 11,650". The paper does not name the unit of its amounts, ${thousands}`,
      `ending_capital_balance ?= 12400 USD, p1 "Ending capital balance 12,400". The paper does not name the unit of its amounts, ${thousands}`,
    ]);
    const [commitment, contributed] = await figures(
      '(USD in thousands)',
      '$25.0 million',
      '11,650,000',
      '12,400,000',
    );
    expect(commitment).toBe(own);
    expect(contributed).toContain(full);
  });
});

describe('a statement that gives the whole fund and our part of it in one column', () => {
  const OF_THE_WHOLE = 'It is the whole fund\u2019s, and the paper does not give our part of it.';
  const slip = (rows: readonly (readonly [string, string])[], day = 'As of'): PaperPage[] => [
    slipOf(
      [
        'Capital Account Statement',
        'Investor: Sample Beach Co-Invest I, L.P.',
        `${day} June 30, 2026`,
      ],
      rows,
    ),
  ];
  const balanceOf = async (rows: readonly (readonly [string, string])[]): Promise<string[]> =>
    (await told(slip(rows))).figures.filter((figure) =>
      figure.startsWith('ending_capital_balance'),
    );

  it.each<[string, [string, string][], string]>([
    [
      'by a share in money under it',
      [
        ['Total net asset value', '$132,000,000'],
        ['Your share', '$3,300,000'],
      ],
      'Your share $3,300,000',
    ],
    [
      'by a line that says it is ours',
      [
        ['Net asset value', '$132,000,000'],
        ['Ownership percentage', '2.5%'],
        ['Investor\u2019s share of net asset value', '$3,300,000'],
      ],
      'Investor\u2019s share of net asset value $3,300,000',
    ],
    [
      'by a balance of ours under all partners\u2019',
      [
        ['Total partners\u2019 capital', '$132,000,000'],
        ['Your share', '2.5%'],
        ['Your capital account', '$3,300,000'],
      ],
      'Your capital account $3,300,000',
    ],
    [
      'by our percentage, where nothing else tells',
      [
        ['Net asset value of the Fund', '$132,000,000'],
        ['Your ownership', '2.5%'],
        ['Net asset value', '$3,300,000'],
      ],
      'Net asset value $3,300,000',
    ],
    [
      'by a line in our own name',
      [
        ['Net asset value', '$132,000,000'],
        ['Sample Beach Co-Invest I, L.P.', '$3,300,000'],
      ],
      'Sample Beach Co-Invest I, L.P. $3,300,000',
    ],
  ])('tells the two apart %s', async (_how, rows, quote) => {
    expect(await balanceOf(rows)).toEqual([`ending_capital_balance = 3300000 USD, p1 "${quote}"`]);
  });

  it('is not sure where nothing tells them apart, and quotes both', async () => {
    expect(
      await balanceOf([
        ['Net asset value', '$132,000,000'],
        ['Net asset value', '$3,300,000'],
      ]),
    ).toEqual([
      'ending_capital_balance ?= 132000000 USD, p1 "Net asset value $132,000,000". The paper also has "Net asset value $3,300,000".',
    ]);
  });

  it('is not sure of the lines under one that names the fund', async () => {
    const MIXED =
      'The column also has the whole fund\u2019s figures, and nothing says whose this one is.';
    const { figures } = await told([
      slipOf(
        [
          'Capital Account Statement',
          'As of June 30, 2026',
          'Investor: Sample Beach Co-Invest I, L.P.',
        ],
        [
          ['Fund net asset value', '$9,800,000'],
          ['Commitment', '$10,000,000'],
          ['Contributions to date', '$7,500,000'],
          ['Unfunded commitment', '$2,500,000'],
        ],
      ),
    ]);
    expect(figures).toEqual([
      'period_end = 2026-06-30 DATE, p1 "As of June 30, 2026"',
      `total_commitment ?= 10000000 USD, p1 "Commitment $10,000,000". ${MIXED}`,
      `contributions_to_date ?= 7500000 USD, p1 "Contributions to date $7,500,000". ${MIXED}`,
      `unfunded_commitment ?= 2500000 USD, p1 "Unfunded commitment $2,500,000". ${MIXED}`,
      'ending_capital_balance: none, p1 "Fund net asset value $9,800,000". It is the whole fund\u2019s, and the paper does not give our part of it.',
    ]);
  });

  it('takes our own lines where every line stands there twice', async () => {
    const { figures } = await told(
      slip([
        ['Total commitments', '$200,000,000'],
        ['Total contributions to date', '$120,000,000'],
        ['Total net asset value', '$132,000,000'],
        ['Your commitment', '$5,000,000'],
        ['Your contributions to date', '$3,000,000'],
        ['Your net asset value', '$3,300,000'],
      ]),
    );
    expect(figures).toEqual([
      'period_end = 2026-06-30 DATE, p1 "As of June 30, 2026"',
      'total_commitment = 5000000 USD, p1 "Your commitment $5,000,000"',
      'contributions_to_date = 3000000 USD, p1 "Your contributions to date $3,000,000"',
      'ending_capital_balance = 3300000 USD, p1 "Your net asset value $3,300,000"',
    ]);
  });

  it('takes the lines under one of ours for ours too, and is not sure of those under the fund\u2019s', async () => {
    const { figures } = await told(
      slip([
        ['Total commitments', '$200,000,000'],
        ['Total distributions to date', '$20,000,000'],
        ['Your commitment', '$5,000,000'],
        ['Contributions to date', '$3,000,000'],
        ['Unfunded commitment', '$2,000,000'],
        ['Net asset value', '$3,300,000'],
      ]),
    );
    expect(figures).toEqual([
      'period_end = 2026-06-30 DATE, p1 "As of June 30, 2026"',
      'total_commitment = 5000000 USD, p1 "Your commitment $5,000,000"',
      'contributions_to_date = 3000000 USD, p1 "Contributions to date $3,000,000"',
      'distributions_to_date ?= 20000000 USD, p1 "Total distributions to date $20,000,000". The column also has the whole fund\u2019s figures, and nothing says whose this one is.',
      'unfunded_commitment = 2000000 USD, p1 "Unfunded commitment $2,000,000"',
      'ending_capital_balance = 3300000 USD, p1 "Net asset value $3,300,000"',
    ]);
  });

  it.each<[string, [string, string], [string, string], [string, string]]>([
    [
      'that our balance is a share of',
      ['Beginning balance', '$120,000,000'],
      ['Ending balance', '$132,000,000'],
      ['Your balance', '$3,300,000'],
    ],
    [
      'that says it is the fund\u2019s',
      ['Fund balance, March 31, 2026', '$120,000,000'],
      ['Fund balance, June 30, 2026', '$132,000,000'],
      ['Investor balance, June 30, 2026', '$3,300,000'],
    ],
  ])(
    'does not take the account of the whole fund for ours, one %s',
    async (_how, from, to, our) => {
      const { figures, checks } = await told(
        slip(
          [
            from,
            ['Contributions', '$5,000,000'],
            ['Distributions', '($1,000,000)'],
            ['Net gain', '$8,000,000'],
            to,
            ['Ownership percentage', '2.5%'],
            our,
          ],
          'For the quarter ended',
        ),
      );
      expect(figures).toEqual([
        'period_end = 2026-06-30 DATE, p1 "For the quarter ended June 30, 2026"',
        `beginning_capital_balance: none, p1 "${from.join(' ')}". ${OF_THE_WHOLE}`,
        `contributions_in_period: none, p1 "Contributions $5,000,000". ${OF_THE_WHOLE}`,
        `distributions_in_period: none, p1 "Distributions ($1,000,000)". ${OF_THE_WHOLE}`,
        `net_gain_loss: none, p1 "Net gain $8,000,000". ${OF_THE_WHOLE}`,
        `ending_capital_balance = 3300000 USD, p1 "${our.join(' ')}"`,
        'investor_share_pct: none. The paper prints a share, "Ownership percentage 2.5%", beside balances that are taken as our own.',
        `period_start: none. ${NO_FIRST_DAY}`,
      ]);
      expect(checks).toEqual([
        'yes Our share of the balance: 2.5% of 132,000,000 = 3,300,000, as the paper says.',
      ]);
    },
  );

  it('is not sure of amounts that are many times our commitment', async () => {
    const { figures } = await told(
      slip([
        ['Your commitment', '$5,000,000'],
        ['Contributions to date', '$120,000,000'],
        ['Distributions to date', '$20,000,000'],
        ['Net asset value', '$132,000,000'],
      ]),
    );
    expect(figures).toEqual([
      'period_end = 2026-06-30 DATE, p1 "As of June 30, 2026"',
      'total_commitment = 5000000 USD, p1 "Your commitment $5,000,000"',
      'contributions_to_date ?= 120000000 USD, p1 "Contributions to date $120,000,000". It is 24.0 times the commitment, so one of the two may not be ours.',
      'distributions_to_date = 20000000 USD, p1 "Distributions to date $20,000,000"',
      'ending_capital_balance ?= 132000000 USD, p1 "Net asset value $132,000,000". It is 26.4 times the commitment, so one of the two may not be ours.',
    ]);
  });
});

describe('a statement with lines whose names are not known here', () => {
  const account = (...rows: [string, string][]): PaperPage[] => [
    page(
      (p) => {
        p.text('Example Growth Partners III, L.P.');
        p.text('Capital Account Statement');
        p.text('Quarter ended June 30, 2026');
        p.text('Investor: Sample Beach Co-Invest I, L.P.');
        p.text('Amounts in USD', { leading: 24 });
        for (const [label, amount] of rows) p.row(label, amount);
      },
      { stops: [left(72), right(480)] },
    ),
  ];
  const gapsOf = async (...rows: [string, string][]): Promise<string[]> =>
    (await told(account(...rows))).figures.filter((line) => line.includes(': none'));

  it('names the line beside a closing balance that was not found', async () => {
    expect(
      await gapsOf(
        ['Opening balance', '18,400,000'],
        ['Contributions', '1,250,000'],
        ['Distributions', '(400,000)'],
        ['Net gain', '500,000'],
        ['Position at quarter end', '19,750,000'],
      ),
    ).toEqual([
      'ending_capital_balance: none. The account has a line whose name is not known here: "Position at quarter end 19,750,000".',
      `period_start: none. ${NO_FIRST_DAY}`,
    ]);
  });

  it('names the lines between two balances when none of them is known', async () => {
    const lines =
      'The account has lines whose names are not known here: "Money in 1,250,000", "Money out (400,000)" and "Performance of the quarter 500,000".';
    expect(
      await gapsOf(
        ['Opening balance', '18,400,000'],
        ['Money in', '1,250,000'],
        ['Money out', '(400,000)'],
        ['Performance of the quarter', '500,000'],
        ['Closing balance', '19,750,000'],
      ),
    ).toEqual([
      `contributions_in_period: none. ${lines}`,
      `distributions_in_period: none. ${lines}`,
      `net_gain_loss: none. ${lines}`,
      `period_start: none. ${NO_FIRST_DAY}`,
    ]);
  });

  it('names the line that may be why the others do not add up', async () => {
    const { figures } = await told(
      account(
        ['Opening balance', '18,400,000'],
        ['Contributions', '1,250,000'],
        ['Distributions', '(400,000)'],
        ['Performance of the quarter', '500,000'],
        ['Closing balance', '19,750,000'],
      ),
    );
    expect(figures.filter((line) => /^(?:net_gain|ending)/.test(line))).toEqual([
      'net_gain_loss: none. The account has a line whose name is not known here: "Performance of the quarter 500,000".',
      `ending_capital_balance ?= 19750000 USD, p1 "Closing balance 19,750,000". ${NO_SUM}`,
    ]);
  });

  it('says nothing of them where the account adds up without them', async () => {
    expect(
      await gapsOf(
        ['Opening balance', '18,400,000'],
        ['Contributions', '1,250,000'],
        ['Closing balance', '19,650,000'],
        ['Number of portfolio positions', '12'],
        ['Look-through leverage', '4,100,000'],
      ),
    ).toEqual([`period_start: none. ${NO_FIRST_DAY}`]);
  });
});
