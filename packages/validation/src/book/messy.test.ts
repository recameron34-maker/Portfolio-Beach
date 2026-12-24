import { writeStyledWorkbook } from '@pb/xlsx';
import type { StyledCell } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { describe, expect, it } from 'vitest';
import { block, drawnSheet, linesOf, readSheets } from './fixtures.js';
import { BOOK_FILE_LIMITS, csvGrids, workbookGrids } from './grids.js';
import type { BookGrid } from './reading.js';

/*
 * Whole files the way different teams keep them, each with every line of what is read from it:
 * its columns, what is taken from its titles, what is asked, each row set aside with its reason,
 * the totals compared, and the rows (decision 0041, D7). Every name and figure is invented.
 */

interface Kept {
  title: string;
  file: string;
  grids: BookGrid[];
  reads: string;
}

const FILES: readonly Kept[] = [
  {
    title: 'a holdings schedule with the vehicles as sections, subtotals and cash, in thousands',
    file: 'SOI Q3 2026.xlsx',
    grids: [
      drawnSheet(
        'SOI',
        `
        Sample Beach Capital
        Schedule of Investments (Unaudited)
        September 30, 2026
        (Expressed in thousands of U.S. dollars)

                                              |            | Date of    |       |            | Unrealized    | % of
        Portfolio Company                     | Industry   | Investment | Cost  | Fair Value | Gain / (Loss) | Net Assets | MOIC
        Sample Beach Co-Invest I, L.P.
        Trial Cedar Holdings (a)              | Software   | 2021-03-15 | 12500 | 18750.25   | 6250.25       | 60%        | 1.5
        Trial Oak Group, LLC (a)(b)           | Healthcare | 2022-07-01 | 10000 | 12500      | 2500          | 40%        | 1.25
        Total Sample Beach Co-Invest I, L.P.  |            |            | 22500 | 31250.25   | 8750.25       | 100%       | 1.39

        Sample Beach Co-Invest II, L.P.
        Trial Birch S.à r.l.                  | Aerospace  | 2022-11-30 | 7000  | 6250       | -750          | 68%        | 0.89
        Cash and cash equivalents             |            |            |       | 2900       |               | 32%
        Total Sample Beach Co-Invest II, L.P. |            |            | 7000  | 9150       | -750          | 100%

        Total investments                     |            |            | 29500 | 37500.25   | 8000.25       |            | 1.27

        (a) Held through a blocker.
        (b) Includes a follow-on investment made in 2024.
        The accompanying notes are an integral part of this schedule.
      `,
      ),
    ],
    reads: `
      SOI: holding, sure, headings in row 7, times 1000, rows: 3
        A Portfolio Company: company
        B Industry: sector
        C Date of Investment: entryDate
        D Cost: cost
        E Fair Value: value
        F Unrealized Gain / (Loss): none
        G % of Net Assets: none
        H MOIC: statedMultiple
        asOf is 2026-09-30, from the title in A3
        currency is USD, from the title in A4
        asks for sector:aerospace: 1 row says "Aerospace" for the sector, and the list has no such value. Which is it: Software, Healthcare, Industrials, Consumer, Business services, Financial services or Energy transition? Say "none" to leave it empty.
        not row 1: It stands over the table.
        not row 2: It stands over the table.
        not row 3: It stands over the table.
        not row 4: It stands over the table.
        not row 5: It is empty.
        not row 8: It is the heading of the rows under it, and gives their vehicle.
        not row 11: It is a total of other rows.
        not row 12: It is empty.
        not row 13: It is the heading of the rows under it, and gives their vehicle.
        not row 15: It is cash, another asset or the net assets of the vehicle, and no investment.
        not row 16: It adds up the rows with the cash and the other assets listed beside them.
        not row 17: It is empty.
        not row 18: It is a total of other rows.
        not row 19: It is empty.
        not row 20: It is a note, not a row.
        not row 21: It is a note, not a row.
        not row 22: It is a note, not a row.
        total in row 11: cost 22500000.00 agrees
        total in row 11: value 31250250.00 agrees
        total in row 18: cost 29500000.00 agrees
        total in row 18: value 37500250.00 agrees
        note F7: Column F, "Unrealized Gain / (Loss)", is not read: it is worked out from other figures.
        note G7: Column G, "% of Net Assets", is not read: it is worked out from other figures.
        note: Amounts are read in thousands, as the title in A4 says.
        row 9 holding: company Trial Cedar Holdings A9, sector sector.software B9, entryDate 2021-03-15 C9, cost 12500000.00 D9, value 18750250.00 E9, statedMultiple 1.5 H9, vehicle Sample Beach Co-Invest I, L.P. A8, asOf 2026-09-30, currency USD
          note A9: The mark "(a)" after "Trial Cedar Holdings" is taken for a footnote and left off the name.
        row 10 holding: company Trial Oak Group, LLC A10, sector sector.healthcare B10, entryDate 2022-07-01 C10, cost 10000000.00 D10, value 12500000.00 E10, statedMultiple 1.25 H10, vehicle Sample Beach Co-Invest I, L.P. A8, asOf 2026-09-30, currency USD
          note A10: The marks "(a)(b)" after "Trial Oak Group, LLC" are taken for footnotes and left off the name.
        row 14 holding: company Trial Birch S.à r.l. A14, sector none B14, entryDate 2022-11-30 C14, cost 7000000.00 D14, value 6250000.00 E14, statedMultiple 0.89 H14, vehicle Sample Beach Co-Invest II, L.P. A13, asOf 2026-09-30, currency USD
          warning B14: "Aerospace" is not on the list for this field, so it is left empty. The list has: Software, Healthcare, Industrials, Consumer, Business services, Financial services, Energy transition.
    `,
  },
  {
    title: 'a tracker of fund commitments by strategy, in local currency and in dollars',
    file: 'Commitments.xlsx',
    grids: [
      drawnSheet(
        'Tracker',
        `
        Sample Beach Primary Program
        Fund commitments as of 30 June 2026

        Fund Name                       | GP                      | Vintage | Ccy | Commitment (local) | Commitment (USD) | Contributed (USD) | % Called | Unfunded (USD) | Distributions (USD) | NAV (USD) | TVPI | Net IRR
        Buyout
        Example Buyout Fund VII, L.P.   | Example Capital         | 2021    | USD | 40000000           | 40000000         | 24000000          | 60%      | 16000000       | 0                   | 26400000  | 1.1  | 6.1%
        Example Mid-Market Fund II SCSp | Example Europe Partners | 2022    | EUR | 20000000           | 21600000         | 10800000          | 50%      | 10800000       | 540000              | 11900000  | 1.15 | 9.4%
        Subtotal Buyout                 |                         |         |     |                    | 61600000         | 34800000          | 56.5%    | 26800000       | 540000              | 38300000  | 1.12
        Growth
        Example Growth Partners III     | Example Growth          | 2019    | USD | 25000000           | 25000000         | 21500000          | 86%      | 3500000        | 8200000             | 27300000  | 1.65 | NM
        Subtotal Growth                 |                         |         |     |                    | 25000000         | 21500000          | 86%      | 3500000        | 8200000             | 27300000  | 1.65
        Grand Total                     |                         |         |     |                    | 86600000         | 56300000          | 65%      | 30300000       | 8740000             | 65600000  | 1.32
      `,
      ),
    ],
    reads: `
      Tracker: commitment, sure, headings in row 4, times 1, rows: 3
        A Fund Name: fund
        B GP: sponsor
        C Vintage: vintage
        D Ccy: currency
        E Commitment (local): none
        F Commitment (USD): committed
        G Contributed (USD): paidIn
        H % Called: none
        I Unfunded (USD): unfunded
        J Distributions (USD): distributions
        K NAV (USD): value
        L TVPI: statedMultiple
        M Net IRR: statedIrr
        asOf is 2026-06-30, from the title in A2
        vehicle is Sample Beach Primary Program, from the title in A1
        currency is USD, from the heading in F4
        not row 1: It stands over the table.
        not row 2: It stands over the table.
        not row 3: It is empty.
        not row 5: It is the heading of the rows under it, and gives their strategy.
        not row 8: It is a total of other rows.
        not row 9: It is the heading of the rows under it, and gives their strategy.
        not row 11: It is a total of other rows.
        not row 12: It is a total of other rows.
        total in row 8: committed 61600000.00 agrees
        total in row 8: paidIn 34800000.00 agrees
        total in row 8: unfunded 26800000.00 agrees
        total in row 8: distributions 540000.00 agrees
        total in row 8: value 38300000.00 agrees
        total in row 11: committed 25000000.00 agrees
        total in row 11: paidIn 21500000.00 agrees
        total in row 11: unfunded 3500000.00 agrees
        total in row 11: distributions 8200000.00 agrees
        total in row 11: value 27300000.00 agrees
        total in row 12: committed 86600000.00 agrees
        total in row 12: paidIn 56300000.00 agrees
        total in row 12: unfunded 30300000.00 agrees
        total in row 12: distributions 8740000.00 agrees
        total in row 12: value 65600000.00 agrees
        note E4: Column E, "Commitment (local)", is not read: column F ("Commitment (USD)") gives the commitment already.
        note H4: Column H, "% Called", is not read: it is worked out from other figures.
        warning D4: Column D, "Ccy", says EUR in 1 row. That is taken for the currency of column E, "Commitment (local)", which is not read: the amounts read are in USD, as their headings say.
        row 6 commitment: fund Example Buyout Fund VII, L.P. A6, sponsor Example Capital B6, vintage 2021 C6, currency USD D6, committed 40000000.00 F6, paidIn 24000000.00 G6, unfunded 16000000.00 I6, distributions 0.00 J6, value 26400000.00 K6, statedMultiple 1.1 L6, statedIrr 0.061 M6, strategy strategy.buyout A5, asOf 2026-06-30, vehicle Sample Beach Primary Program
        row 7 commitment: fund Example Mid-Market Fund II SCSp A7, sponsor Example Europe Partners B7, vintage 2022 C7, currency USD, committed 21600000.00 F7, paidIn 10800000.00 G7, unfunded 10800000.00 I7, distributions 540000.00 J7, value 11900000.00 K7, statedMultiple 1.15 L7, statedIrr 0.094 M7, strategy strategy.buyout A5, asOf 2026-06-30, vehicle Sample Beach Primary Program
        row 10 commitment: fund Example Growth Partners III A10, sponsor Example Growth B10, vintage 2019 C10, currency USD D10, committed 25000000.00 F10, paidIn 21500000.00 G10, unfunded 3500000.00 I10, distributions 8200000.00 J10, value 27300000.00 K10, statedMultiple 1.65 L10, statedIrr none M10, strategy strategy.growth A9, asOf 2026-06-30, vehicle Sample Beach Primary Program
    `,
  },
  {
    title: 'a cash flow ledger with positive amounts and a type',
    file: 'Ledger.xlsx',
    grids: [
      drawnSheet(
        'Cash flows',
        `
        Sample Beach Co-Invest I, L.P.
        Cash flow ledger since inception
        Date              | Investment           | Type                    | Amount   | Currency | Memo
        2021-03-15        | Trial Cedar Holdings | Capital call            | 12500000 | USD      | Closing
        2022-07-01        | Trial Oak Group      | Capital call            | 10000000 | USD
        2023-12-29        | Trial Cedar Holdings | Dividend                | 1250000  | USD      | Recap
        2024-06-28        | Trial Oak Group      | Legal fees              | 35000    | USD
        2025-02-14        | Trial Oak Group      | Recallable distribution | 500000   | USD
        2025-03-03        | Trial Oak Group      | Reclass                 | 20000    | USD      | See the memo
        2026-09-30        | Trial Cedar Holdings | NAV                     | 18750000 | USD      | For the IRR

        Total called      |                      |                         | 22500000 | USD
        Total distributed |                      |                         | 1750000  | USD
      `,
      ),
    ],
    reads: `
      Cash flows: cash_flow, sure, headings in row 3, times 1, rows: 6
        A Date: date
        B Investment: company
        C Type: flowType
        D Amount: amount
        E Currency: currency
        F Memo: note
        vehicle is Sample Beach Co-Invest I, L.P., from the title in A1
        asks for flow_type:reclass: 1 row says "Reclass" for the type, and the list has no such value. Which is it: Contribution, Distribution, Fee, Expense, Interest, Principal or Recallable distribution?
        not row 1: It stands over the table.
        not row 2: It stands over the table.
        not row 10: It gives a value at a date, which is no cash flow. "Cash flows, our value" reads it.
        not row 11: It is empty.
        not row 12: It is a total of other rows.
        not row 13: It is a total of other rows.
        total in row 12: amount 22500000.00 agrees
        total in row 13: amount 1750000.00 agrees
        note: Column C: "Capital call" is read as Contribution. 1 more cell is like it.
        note: Column C: "Dividend" is read as Distribution.
        note: Column C: "Legal fees" is read as Expense.
        row 4 cash_flow: date 2021-03-15 A4, company Trial Cedar Holdings B4, flowType flow_type.contribution C4, amount 12500000.00 D4, currency USD E4, note Closing F4, vehicle Sample Beach Co-Invest I, L.P.
        row 5 cash_flow: date 2022-07-01 A5, company Trial Oak Group B5, flowType flow_type.contribution C5, amount 10000000.00 D5, currency USD E5, note none, vehicle Sample Beach Co-Invest I, L.P.
        row 6 cash_flow: date 2023-12-29 A6, company Trial Cedar Holdings B6, flowType flow_type.distribution C6, amount 1250000.00 D6, currency USD E6, note Recap F6, vehicle Sample Beach Co-Invest I, L.P.
        row 7 cash_flow: date 2024-06-28 A7, company Trial Oak Group B7, flowType flow_type.expense C7, amount 35000.00 D7, currency USD E7, note none, vehicle Sample Beach Co-Invest I, L.P.
        row 8 cash_flow: date 2025-02-14 A8, company Trial Oak Group B8, flowType flow_type.recallable C8, amount 500000.00 D8, currency USD E8, note none, vehicle Sample Beach Co-Invest I, L.P.
        row 9 cash_flow: date 2025-03-03 A9, company Trial Oak Group B9, flowType none C9, amount 20000.00 D9, currency USD E9, note See the memo F9, vehicle Sample Beach Co-Invest I, L.P.
          error C9: "Reclass" is not on the list for this field, so it is left empty. The list has: Contribution, Distribution, Fee, Expense, Interest, Principal, Recallable distribution.
      Cash flows, our value: mark, sure, headings in row 3, times 1, rows: 1
        A Date: asOf
        B Investment: company
        D Amount: value
        E Currency: currency
        vehicle is Sample Beach Co-Invest I, L.P., from the title in A1
        note: It has what the investments on "Cash flows" are worth: that entry has the payments, and this one has our value.
        row 10 mark: company Trial Cedar Holdings B10, currency USD E10, asOf 2026-09-30 A10, value 18750000.00 D10, vehicle Sample Beach Co-Invest I, L.P.
    `,
  },
  {
    title: 'a ledger with each investment over its flows and a column each way',
    file: 'Cash flows.xlsx',
    grids: [
      drawnSheet(
        'CFs',
        `
        Sample Beach Co-Invest I, L.P.
        Cash flows since inception ($)

        Date                       | Paid In  | Distributed | Cumulative Net | Comment
        Trial Cedar Holdings
        3/15/21                    | 12500000 |             | -12500000      | Initial
        12/29/23                   |          | 1250000     | -11250000      | Recap
        6/28/24                    | 35000    | 100000      | -11185000      | Costs netted
        Total Trial Cedar Holdings | 12535000 | 1350000
        Trial Oak Group
        7/1/22                     | 10000000 |             | -10000000
        Total Trial Oak Group      | 10000000 | 0
        Total                      | 22535000 | 1350000
      `,
      ),
    ],
    reads: `
      CFs: cash_flow, sure, headings in row 4, times 1, rows: 4
        A Date: date
        B Paid In: contribution
        C Distributed: distribution
        D Cumulative Net: none
        E Comment: note
        vehicle is Sample Beach Co-Invest I, L.P., from the title in A1
        currency is USD, from the title in A2
        not row 1: It stands over the table.
        not row 2: It stands over the table.
        not row 3: It is empty.
        not row 5: It is the heading of the rows under it, and gives their company.
        not row 9: It is a total of other rows.
        not row 10: It is the heading of the rows under it, and gives their company.
        not row 12: It is a total of other rows.
        not row 13: It is a total of other rows.
        total in row 9: contribution 12535000.00 agrees
        total in row 9: distribution 1350000.00 agrees
        total in row 12: contribution 10000000.00 agrees
        total in row 12: distribution 0.00 agrees
        total in row 13: contribution 22535000.00 agrees
        total in row 13: distribution 1350000.00 agrees
        note D4: Column D, "Cumulative Net", is not read: it adds up the lines so far, and each line is recorded.
        row 6 cash_flow: date 2021-03-15 A6, contribution 12500000.00 B6, distribution none, note Initial E6, company Trial Cedar Holdings A5, vehicle Sample Beach Co-Invest I, L.P., currency USD
        row 7 cash_flow: date 2023-12-29 A7, contribution none, distribution 1250000.00 C7, note Recap E7, company Trial Cedar Holdings A5, vehicle Sample Beach Co-Invest I, L.P., currency USD
        row 8 cash_flow: date 2024-06-28 A8, contribution 35000.00 B8, distribution 100000.00 C8, note Costs netted E8, company Trial Cedar Holdings A5, vehicle Sample Beach Co-Invest I, L.P., currency USD
        row 11 cash_flow: date 2022-07-01 A11, contribution 10000000.00 B11, distribution none, note none, company Trial Oak Group A10, vehicle Sample Beach Co-Invest I, L.P., currency USD
    `,
  },
  {
    title: 'company figures by quarter, one under the other',
    file: 'KPIs.xlsx',
    grids: [
      drawnSheet(
        'KPI long',
        `
        Portfolio monitoring: quarterly financials
        All figures USD millions unless noted

        Company              | Fund           | Quarter | Rev LTM | Rev Growth | Adj. EBITDA LTM | EBITDA Margin | EV  | EV / EBITDA | Net Debt | Cash | Equity Value | GP Commentary
        Trial Cedar Holdings | Sample Beach I | 2Q26    | 152.4   | 12.1%      | 31.2            | 20.5%         | 410 | 13.1        | 118.5    | 12.3 | 291.5        | Pricing held; two add-ons signed.\\nIntegration on track.
        Trial Cedar Holdings | Sample Beach I | 3Q26    | 158.9   | 13.4%      | 33              | 20.8%         | 430 | 13          | 112      | 15.8 | 318
        Trial Oak Group      | Sample Beach I | 2Q26    | 88.1    | -2%        | 14.6            | 16.6%         | 175 | 12          | 60.2     | 4.4  | 114.8
        Trial Oak Group      | Sample Beach I | 3Q26    | 90.3    | 1.1%       | n.a.            | n.a.          | 180 | n.a.        | 59.1     | 5    | 120.9        | EBITDA to follow
      `,
      ),
    ],
    reads: `
      KPI long: quarter, sure, headings in row 4, times 1000000, rows: 4
        A Company: company
        B Fund: vehicle
        C Quarter: periodEnd
        D Rev LTM: revenueLtm
        E Rev Growth: none
        F Adj. EBITDA LTM: ebitdaLtm
        G EBITDA Margin: none
        H EV: ev
        I EV / EBITDA: none
        J Net Debt: netDebt
        K Cash: cash
        L Equity Value: totalEquity
        M GP Commentary: commentary
        currency is USD, from the title in A2
        not row 1: It stands over the table.
        not row 2: It stands over the table.
        not row 3: It is empty.
        note B4: Column B, "Fund", is read as the vehicle. Check that this is right.
        note E4: Column E, "Rev Growth", is not read: it is worked out from other figures.
        note G4: Column G, "EBITDA Margin", is not read: it is worked out from other figures.
        note I4: Column I, "EV / EBITDA", is not read: it is worked out from other figures.
        note: Amounts are read in millions, as the title in A2 says.
        note: Column C: "2Q26" is read as its last day, Jun 30, 2026. 3 more cells are like it.
        row 5 quarter: company Trial Cedar Holdings A5, vehicle Sample Beach I B5, periodEnd 2026-06-30 C5, revenueLtm 152400000.00 D5, ebitdaLtm 31200000.00 F5, ev 410000000.00 H5, netDebt 118500000.00 J5, cash 12300000.00 K5, totalEquity 291500000.00 L5, commentary Pricing held; two add-ons signed.\\nIntegration on track. M5, currency USD
        row 6 quarter: company Trial Cedar Holdings A6, vehicle Sample Beach I B6, periodEnd 2026-09-30 C6, revenueLtm 158900000.00 D6, ebitdaLtm 33000000.00 F6, ev 430000000.00 H6, netDebt 112000000.00 J6, cash 15800000.00 K6, totalEquity 318000000.00 L6, commentary none, currency USD
        row 7 quarter: company Trial Oak Group A7, vehicle Sample Beach I B7, periodEnd 2026-06-30 C7, revenueLtm 88100000.00 D7, ebitdaLtm 14600000.00 F7, ev 175000000.00 H7, netDebt 60200000.00 J7, cash 4400000.00 K7, totalEquity 114800000.00 L7, commentary none, currency USD
        row 8 quarter: company Trial Oak Group A8, vehicle Sample Beach I B8, periodEnd 2026-09-30 C8, revenueLtm 90300000.00 D8, ebitdaLtm none F8, ev 180000000.00 H8, netDebt 59100000.00 J8, cash 5000000.00 K8, totalEquity 120900000.00 L8, commentary EBITDA to follow M8, currency USD
    `,
  },
  {
    title: 'one company on a sheet, a line for each figure and a column for each quarter',
    file: 'Company financials.xlsx',
    grids: [
      drawnSheet(
        'Trial Cedar',
        `
        Trial Cedar Holdings, Inc.
        Summary financials ($ in millions)
        FYE December 31

                         | FY2024A | FY2025A | Q1 2026 | Q2 2026 | Q3 2026 | FY2026E
        Income statement
        Revenue          | 130.2   | 146     | 35.9    | 38.8    | 41      | 160
        % growth         | 8%      | 12.1%   |         |         |         | 9.6%
        Adjusted EBITDA  | 25.1    | 29.9    | 7.1     | 8       | 8.9     | 33.5
        Balance sheet
        Cash             | 9.8     | 12      | 11.1    | 12.3    | 15.8
        Net debt         | 130     | 122.4   | 121     | 118.5   | 112
        Valuation
        Enterprise value | 350     | 395     | 402     | 410     | 430
      `,
      ),
    ],
    reads: `
      Trial Cedar: quarter, sure, headings in row 5, times 1000000, rows: 5
        A : none
        B FY2024A: periodEnd
        C FY2025A: periodEnd
        D Q1 2026: periodEnd
        E Q2 2026: periodEnd
        F Q3 2026: periodEnd
        G FY2026E: none
        company is Trial Cedar Holdings, Inc., from the title in A1
        currency is USD, from the title in A2
        asks for months: Column D, "Q1 2026", names a quarter, and nothing says whether its revenue is of that quarter alone or of the twelve months to its end. The record keeps twelve months.
        not row 1: It stands over the table.
        not row 2: It stands over the table.
        not row 3: It stands over the table.
        not row 4: It is empty.
        not row 6: It is a heading over the rows under it.
        not row 8: It is worked out from other figures.
        not row 10: It is a heading over the rows under it.
        not row 13: It is a heading over the rows under it.
        note A5: It has a row for each figure: the figures of one company at one date are read together, as one row.
        note G5: Column G, "FY2026E", is not read: it is a forecast, not a figure on record.
        note: Amounts are read in millions, as the title in A2 says.
        row 7 quarter: periodEnd 2024-12-31 B5, revenueLtm 130200000.00 B7, ebitdaLtm 25100000.00 B9, cash 9800000.00 B11, netDebt 130000000.00 B12, ev 350000000.00 B14, company Trial Cedar Holdings, Inc., currency USD
        row 7 quarter: periodEnd 2025-12-31 C5, revenueLtm 146000000.00 C7, ebitdaLtm 29900000.00 C9, cash 12000000.00 C11, netDebt 122400000.00 C12, ev 395000000.00 C14, company Trial Cedar Holdings, Inc., currency USD
        row 7 quarter: periodEnd 2026-03-31 D5, revenueLtm 35900000.00 D7, ebitdaLtm 7100000.00 D9, cash 11100000.00 D11, netDebt 121000000.00 D12, ev 402000000.00 D14, company Trial Cedar Holdings, Inc., currency USD
          error D7: It is not settled whether the figure covers twelve months or one quarter.
          error D9: It is not settled whether the figure covers twelve months or one quarter.
        row 7 quarter: periodEnd 2026-06-30 E5, revenueLtm 38800000.00 E7, ebitdaLtm 8000000.00 E9, cash 12300000.00 E11, netDebt 118500000.00 E12, ev 410000000.00 E14, company Trial Cedar Holdings, Inc., currency USD
          error E7: It is not settled whether the figure covers twelve months or one quarter.
          error E9: It is not settled whether the figure covers twelve months or one quarter.
        row 7 quarter: periodEnd 2026-09-30 F5, revenueLtm 41000000.00 F7, ebitdaLtm 8900000.00 F9, cash 15800000.00 F11, netDebt 112000000.00 F12, ev 430000000.00 F14, company Trial Cedar Holdings, Inc., currency USD
          error F7: It is not settled whether the figure covers twelve months or one quarter.
          error F9: It is not settled whether the figure covers twelve months or one quarter.
    `,
  },
  {
    title: 'a list of managers with a lead and a last meeting',
    file: 'GP coverage.xlsx',
    grids: [
      drawnSheet(
        'GP Coverage',
        `
        GP coverage list

        General Partner         | Relationship | Coverage Lead | Region        | Strategies          | AUM (USDbn) | Last Meeting | Next Fund      | Comments
        Example Growth Partners | Core         | A. Probe      | North America | Growth              | 4.2         | 2026-09-14   | Fund IV (2027) | Strong co-invest flow
        Example Capital         | Active       | B. Probe      | Europe        | Buyout / Mid-market | 11          | 2026-06-02
        Example Credit          | Watchlist    |               | US            | Credit              | 3.1         |              |                | Key person left
        3 managers
      `,
      ),
    ],
    reads: `
      GP Coverage: sponsor, sure, headings in row 3, times 1, rows: 3
        A General Partner: sponsor
        B Relationship: tier
        C Coverage Lead: none
        D Region: geography
        E Strategies: description
        F AUM (USDbn): none
        G Last Meeting: none
        H Next Fund: none
        I Comments: none
        not row 1: It stands over the table.
        not row 2: It is empty.
        not row 7: It counts the rows.
        warning C3: Column C, "Coverage Lead", is not read: nothing this portal keeps of a sponsor goes by that name. Choose what it is if it belongs on record. It holds 2 cells.
        note E3: Column E, "Strategies", is read as the description. Check that this is right.
        warning F3: Column F, "AUM (USDbn)", is not read: nothing this portal keeps of a sponsor goes by that name. Choose what it is if it belongs on record. It holds 3 cells.
        warning G3: Column G, "Last Meeting", is not read: nothing this portal keeps of a sponsor goes by that name. Choose what it is if it belongs on record. It holds 2 cells.
        warning H3: Column H, "Next Fund", is not read: nothing this portal keeps of a sponsor goes by that name. Choose what it is if it belongs on record. It holds 1 cell.
        note I3: Column I, "Comments", is not read: column E ("Strategies") gives the description already.
        note: Column B: "Watchlist" is read as Watch.
        note: Column D: "US" is read as North America.
        row 4 sponsor: sponsor Example Growth Partners A4, tier sponsor_tier.core B4, geography geography.north_america D4, description Growth E4
        row 5 sponsor: sponsor Example Capital A5, tier sponsor_tier.active B5, geography geography.europe D5, description Buyout / Mid-market E5
        row 6 sponsor: sponsor Example Credit A6, tier sponsor_tier.watch B6, geography geography.north_america D6, description Credit E6
    `,
  },
  {
    title: 'contacts with two people for a firm',
    file: 'Contacts.xlsx',
    grids: [
      drawnSheet(
        'Contacts',
        `
        Firm                    | Contact         | Role              | E-mail                          | Tel.        | Last contacted
        Example Growth Partners | Ana Probe       | Partner           | ana@example.com                 | +1 555 0100 | 2026-09-14
                                | Ben Probe       | IR                | ben@example.com
        Example Capital         | Cleo Probe, CFA | Managing Director | mailto:cleo@example.com
        Example Credit          | IR team         |                   | ir@example.com; ops@example.com
      `,
      ),
    ],
    reads: `
      Contacts: contact, sure, headings in row 1, times 1, rows: 4
        A Firm: sponsor
        B Contact: fullName
        C Role: title
        D E-mail: email
        E Tel.: none
        F Last contacted: none
        note E1: Column E, "Tel.", is not read: the record keeps no phone numbers or addresses.
        warning F1: Column F, "Last contacted", is not read: nothing this portal keeps of a contact goes by that name. Choose what it is if it belongs on record. It holds 1 cell.
        warning: Column A gives a sponsor once over the rows it is for: the blank cell in row 3 is read as the one above it. Check that this is right.
        row 2 contact: sponsor Example Growth Partners A2, fullName Ana Probe B2, title Partner C2, email ana@example.com D2
        row 3 contact: sponsor Example Growth Partners A2, fullName Ben Probe B3, title IR C3, email ben@example.com D3
        row 4 contact: sponsor Example Capital A4, fullName Cleo Probe, CFA B4, title Managing Director C4, email cleo@example.com D4
        row 5 contact: sponsor Example Credit A5, fullName IR team B5, title none, email none D5
          error D5: "ir@example.com; ops@example.com" is not one email address.
    `,
  },
  {
    title: 'a pipeline by stage with ranges and quarters',
    file: 'Pipeline.xlsx',
    grids: [
      drawnSheet(
        'Pipeline',
        `
        Co-investment pipeline |                 |                         |                 |      |           |         | as of 12/15/2026

        Project                | Target          | Sponsor                 | Sector          | Geo  | Type      | EV ($m) | Our size ($m)    | Rec’d    | Exp. close | Status / next step
        Active
        Project Maple          | Trial Maple Co  | Example Growth Partners | Software        | US   | Co-invest | 450     | 10-15            | 11/3/26  | Q1 2027    | IC memo
        Project Birch          | Trial Birch Ltd | Example Capital         | Industrial tech | UK   | Co-invest | 1200    | 15               | 11/20/26 | Mar-27     | Call Friday
        On hold
        Project Ash            | Trial Ash Group | Example Capital         | Healthcare      | DACH | CV        |         | TBD              | 12/1/26
      `,
      ),
    ],
    reads: `
      Pipeline: deal, sure, headings in row 3, times 1, rows: 3
        A Project: name
        B Target: company
        C Sponsor: sponsor
        D Sector: sector
        E Geo: geography
        F Type: dealType
        G EV ($m): none
        H Our size ($m): targetCommitment
        I Rec’d: receivedDate
        J Exp. close: none
        K Status / next step: none
        currency is USD, from the heading in H3
        not row 1: It stands over the table.
        not row 2: It is empty.
        not row 4: It is a heading over the rows under it, and says how far they are, not what they are of.
        not row 7: It is a heading over the rows under it, and says how far they are, not what they are of.
        note F3: Column F, "Type", is read as the deal type. Check that this is right.
        note G3: Column G, "EV ($m)", is not read: it is the size of the whole deal, not our part of it.
        note J3: Column J, "Exp. close", is not read: the pipeline keeps the stage a deal is at, not what may come next.
        note K3: Column K, "Status / next step", is not read: the pipeline keeps the stage a deal is at, not what may come next.
        note: Column E: "US" is read as North America.
        note: Column F: "Co-invest" is read as Co-investment (equity). 1 more cell is like it.
        note: Column D: "Industrial tech" is read as Industrials.
        note: Column E: "UK" is read as Europe.
        note: Column E: "DACH" is read as Europe.
        note: Column F: "CV" is read as Continuation vehicle (single asset).
        row 5 deal: name Project Maple A5, company Trial Maple Co B5, sponsor Example Growth Partners C5, sector sector.software D5, geography geography.north_america E5, dealType deal_type.co_invest_equity F5, targetCommitment none H5, receivedDate 2026-11-03 I5
          warning H5: "10-15" is not an amount this can read. Put one number in the cell, or leave it empty.
        row 6 deal: name Project Birch A6, company Trial Birch Ltd B6, sponsor Example Capital C6, sector sector.industrials D6, geography geography.europe E6, dealType deal_type.co_invest_equity F6, targetCommitment 15000000.00 H6, receivedDate 2026-11-20 I6, currency USD
        row 8 deal: name Project Ash A8, company Trial Ash Group B8, sponsor Example Capital C8, sector sector.healthcare D8, geography geography.europe E8, dealType deal_type.cv_single_asset F8, targetCommitment none H8, receivedDate 2026-12-01 I8
    `,
  },
  {
    title: 'eight sheets of which five are data',
    file: 'Portfolio book Q3 2026.xlsx',
    grids: [
      drawnSheet(
        'README',
        `
        Portfolio book
        Prepared by | Investor reporting
        Refresh     | Quarterly: paste the new NAVs in, then press refresh.
      `,
      ),
      drawnSheet(
        'Vehicles',
        `
        Vehicle                        | Type           | Vintage | Currency | Size ($m)
        Sample Beach Co-Invest I, L.P. | Co-invest fund | 2020    | USD      | 150
        Sample Beach Primary Program   | Fund of funds  | 2019    | USD      | 400
      `,
      ),
      drawnSheet(
        'Co-invests',
        `
        Investment           | Vehicle                        | Sponsor                 | Closed     | Invested | Realized | NAV 9/30/26 | MOIC | IRR
        Trial Cedar Holdings | Sample Beach Co-Invest I, L.P. | Example Growth Partners | 2021-03-15 | 12500000 | 1250000  | 18750000    | 1.6  | 18%
        Trial Oak Group      | Sample Beach Co-Invest I, L.P. | Example Capital         | 2022-07-01 | 10000000 |          | 12500000    | 1.25 | 6%
                             |                                |                         |            | 22500000 | 1250000  | 31250000    | 1.44
      `,
      ),
      drawnSheet(
        'Funds',
        `
        Fund                        | Manager                 | Vintage | Strategy | Commitment | Called   | Distributed | NAV      | TVPI | DPI  | As of
        Example Growth Partners III | Example Growth Partners | 2019    | Growth   | 25000000   | 21500000 | 8200000     | 27300000 | 1.65 | 0.38 | 2026-06-30
        Example Buyout Fund VII     | Example Capital         | 2021    | Buyout   | 40000000   | 24000000 |             | 26400000 | 1.1  | 0    | 2026-06-30
      `,
      ),
      drawnSheet(
        'Cash flows',
        `
        Date       | Investment                  | Type         | Amount
        2021-03-15 | Trial Cedar Holdings        | Call         | -12500000
        2023-12-29 | Trial Cedar Holdings        | Distribution | 1250000
        2024-02-01 | Example Growth Partners III | Call         | -2500000
      `,
      ),
      drawnSheet(
        'Contacts',
        `
        Name      | Company                 | Title   | Email
        Ana Probe | Example Growth Partners | Partner | ana@example.com
      `,
      ),
      drawnSheet(
        'Lookups',
        `
        Sector     | Region | Strategy
        Software   | US     | Buyout
        Healthcare | Europe | Growth
      `,
      ),
      drawnSheet(
        'Pivot',
        `
        Row Labels  | Sum of NAV
        Buyout      | 26400000
        Growth      | 27300000
        Grand Total | 53700000
      `,
      ),
    ],
    reads: `
      README: not read, sure
        note: It explains the workbook and holds no records.
      Vehicles: vehicle, sure, headings in row 1, times 1, rows: 2
        A Vehicle: vehicle
        B Type: vehicleType
        C Vintage: vintage
        D Currency: currency
        E Size ($m): none
        warning E1: Column E, "Size ($m)", is not read: nothing this portal keeps of a vehicle goes by that name. Choose what it is if it belongs on record. It holds 2 cells.
        note: Column B: "Fund of funds" is read as Primary program (fund of funds).
        row 2 vehicle: vehicle Sample Beach Co-Invest I, L.P. A2, vehicleType vehicle_type.co_invest B2, vintage 2020 C2, currency USD D2
        row 3 vehicle: vehicle Sample Beach Primary Program A3, vehicleType vehicle_type.primary_program B3, vintage 2019 C3, currency USD D3
      Co-invests: holding, sure, headings in row 1, times 1, rows: 2
        A Investment: company
        B Vehicle: vehicle
        C Sponsor: sponsor
        D Closed: entryDate
        E Invested: paidIn
        F Realized: distributions
        G NAV 9/30/26: value
        H MOIC: statedMultiple
        I IRR: statedIrr
        asOf is 2026-09-30, from the heading in G1
        currency is USD, from the currency of the book, because the sheet names none
        not row 4: It adds up the rows above it, without saying so.
        total in row 4: paidIn 22500000.00 agrees
        total in row 4: distributions 1250000.00 agrees
        total in row 4: value 31250000.00 agrees
        note D1: Column D, "Closed", is read as the investment date. Check that this is right.
        note: Nothing on this sheet names a currency, so its amounts are read as USD, the currency of the book. The sheet "Vehicles" says USD.
        row 2 holding: company Trial Cedar Holdings A2, vehicle Sample Beach Co-Invest I, L.P. B2, sponsor Example Growth Partners C2, entryDate 2021-03-15 D2, paidIn 12500000.00 E2, distributions 1250000.00 F2, value 18750000.00 G2, statedMultiple 1.6 H2, statedIrr 0.18 I2, asOf 2026-09-30, currency USD
        row 3 holding: company Trial Oak Group A3, vehicle Sample Beach Co-Invest I, L.P. B3, sponsor Example Capital C3, entryDate 2022-07-01 D3, paidIn 10000000.00 E3, distributions none, value 12500000.00 G3, statedMultiple 1.25 H3, statedIrr 0.06 I3, asOf 2026-09-30, currency USD
      Funds: commitment, likely, headings in row 1, times 1, rows: 2
        A Fund: fund
        B Manager: sponsor
        C Vintage: vintage
        D Strategy: strategy
        E Commitment: committed
        F Called: paidIn
        G Distributed: distributions
        H NAV: value
        I TVPI: statedMultiple
        J DPI: none
        K As of: asOf
        currency is USD, from the currency of the book, because the sheet names none
        asks for vehicle: No column and no title gives the vehicle.
        note J1: Column J, "DPI", is not read: it is worked out from other figures.
        note: Nothing on this sheet names a currency, so its amounts are read as USD, the currency of the book. The sheet "Vehicles" says USD.
        row 2 commitment: fund Example Growth Partners III A2, sponsor Example Growth Partners B2, vintage 2019 C2, strategy strategy.growth D2, committed 25000000.00 E2, paidIn 21500000.00 F2, distributions 8200000.00 G2, value 27300000.00 H2, statedMultiple 1.65 I2, asOf 2026-06-30 K2, currency USD
          error: Vehicle is missing. Give it once for the sheet.
        row 3 commitment: fund Example Buyout Fund VII A3, sponsor Example Capital B3, vintage 2021 C3, strategy strategy.buyout D3, committed 40000000.00 E3, paidIn 24000000.00 F3, distributions none, value 26400000.00 H3, statedMultiple 1.1 I3, asOf 2026-06-30 K3, currency USD
          error: Vehicle is missing. Give it once for the sheet.
      Cash flows: cash_flow, sure, headings in row 1, times 1, rows: 3
        A Date: date
        B Investment: company
        C Type: flowType
        D Amount: amount
        currency is USD, from the currency of the book, because the sheet names none
        note: Nothing on this sheet names a currency, so its amounts are read as USD, the currency of the book. The sheet "Vehicles" says USD.
        note: Column C: "Call" is read as Contribution. 1 more cell is like it.
        row 2 cash_flow: date 2021-03-15 A2, company Trial Cedar Holdings B2, flowType flow_type.contribution C2, amount -12500000.00 D2, currency USD
        row 3 cash_flow: date 2023-12-29 A3, company Trial Cedar Holdings B3, flowType flow_type.distribution C3, amount 1250000.00 D3, currency USD
        row 4 cash_flow: date 2024-02-01 A4, flowType flow_type.contribution C4, amount -2500000.00 D4, fund Example Growth Partners III B4, currency USD
      Contacts: contact, sure, headings in row 1, times 1, rows: 1
        A Name: fullName
        B Company: sponsor
        C Title: title
        D Email: email
        row 2 contact: fullName Ana Probe A2, sponsor Example Growth Partners B2, title Partner C2, email ana@example.com D2
      Lookups: not read, sure
        note: It is a list the other sheets look things up in, and holds no records.
      Pivot: not read, sure
        note: It is a pivot table: it adds up rows that stand on another sheet.
    `,
  },
  {
    title: 'a European file, with semicolons and a comma for the decimals',
    file: 'Beteiligungen.csv',
    grids: csvGrids(
      [
        'Beteiligungen Sample Beach Co-Invest I;;;;;;;',
        'Stand 30.09.2026, Betr\u00e4ge in Tsd. EUR;;;;;;;',
        ';;;;;;;',
        'Unternehmen;Sektor;Land;Einstieg;Anschaffungskosten;Zeitwert;Multiple;IRR',
        'Trial Birke GmbH;Software;Deutschland;15.03.2021;12.500,00;18.750,00;1,50x;17,2%',
        'Trial Eiche AG;Industrie;\u00d6sterreich;01.07.2022;10.000,00;9.250,50;0,93x;-3,1%',
        'Trial Ulme S.\u00e0 r.l.;Gesundheit;Luxemburg;30.11.2023;7.000,00;7.000,00;1,00x;0,0%',
        'Summe;;;;29.500,00;35.000,50;;',
      ].join('\r\n'),
      'Beteiligungen.csv',
    ),
    reads: `
      Beteiligungen: holding, sure, headings in row 4, times 1000, rows: 3
        A Unternehmen: company
        B Sektor: sector
        C Land: geography
        D Einstieg: entryDate
        E Anschaffungskosten: cost
        F Zeitwert: value
        G Multiple: statedMultiple
        H IRR: statedIrr
        asOf is 2026-09-30, from the title in A2
        vehicle is Sample Beach Co-Invest I, from the title in A1
        currency is EUR, from the title in A2
        not row 1: It stands over the table.
        not row 2: It stands over the table.
        not row 3: It is empty.
        not row 8: It is a total of other rows.
        total in row 8: cost 29500000.00 agrees
        total in row 8: value 35000500.00 agrees
        note: Amounts are read in thousands, as the title in A2 says.
        note: Column C: "Deutschland" is read as Europe.
        note: Column B: "Industrie" is read as Industrials.
        note: Column C: "Österreich" is read as Europe.
        note: Column B: "Gesundheit" is read as Healthcare.
        note: Column C: "Luxemburg" is read as Europe.
        row 5 holding: company Trial Birke GmbH A5, sector sector.software B5, geography geography.europe C5, entryDate 2021-03-15 D5, cost 12500000.00 E5, value 18750000.00 F5, statedMultiple 1.5 G5, statedIrr 0.172 H5, asOf 2026-09-30, vehicle Sample Beach Co-Invest I, currency EUR
        row 6 holding: company Trial Eiche AG A6, sector sector.industrials B6, geography geography.europe C6, entryDate 2022-07-01 D6, cost 10000000.00 E6, value 9250500.00 F6, statedMultiple 0.93 G6, statedIrr -0.031 H6, asOf 2026-09-30, vehicle Sample Beach Co-Invest I, currency EUR
        row 7 holding: company Trial Ulme S.à r.l. A7, sector sector.healthcare B7, geography geography.europe C7, entryDate 2023-11-30 D7, cost 7000000.00 E7, value 7000000.00 F7, statedMultiple 1 G7, statedIrr 0 H7, asOf 2026-09-30, vehicle Sample Beach Co-Invest I, currency EUR
    `,
  },
  {
    title: 'a text file with a title line and a total line',
    file: 'Sample Beach I holdings 2026-09-30.csv',
    grids: csvGrids(
      [
        '"Holdings export, run 10/14/2026 09:12"',
        'Company Name,Sector,Investment Date,Cost Basis,Market Value,MOIC,Gross IRR,% Ownership',
        'Trial Cedar Holdings,Software,3/15/2021,"$12,500,000","$18,750,000.50",1.50x,17.2%,12.5%',
        '"Trial Oak Group, LLC",Healthcare,7/1/2022,"$10,000,000","$9,250,000",0.93x,(3.1%),8.0%',
        'Trial Birch,Industrials,11/30/2023,"$7,000,000",--,,N/A,',
        'Total,,,"$29,500,000","$28,000,000.50",,,',
      ].join('\n'),
      'Sample Beach I holdings 2026-09-30.csv',
    ),
    reads: `
      Sample Beach I holdings 2026-09-30: holding, likely, headings in row 2, times 1, rows: 3
        A Company Name: company
        B Sector: sector
        C Investment Date: entryDate
        D Cost Basis: cost
        E Market Value: value
        F MOIC: statedMultiple
        G Gross IRR: statedIrr
        H % Ownership: ownership
        asOf is 2026-09-30, from the name of the file
        currency is USD, from the signs beside the amounts
        asks for vehicle: No column and no title gives the vehicle. The name of the file says "Sample Beach I": is that it?
        not row 1: It stands over the table.
        not row 6: It is a total of other rows.
        total in row 6: cost 29500000.00 agrees
        total in row 6: value 28000000.50 agrees
        row 3 holding: company Trial Cedar Holdings A3, sector sector.software B3, entryDate 2021-03-15 C3, cost 12500000.00 D3, value 18750000.50 E3, statedMultiple 1.5 F3, statedIrr 0.172 G3, ownership 0.125 H3, asOf 2026-09-30, currency USD
          error: Vehicle is missing. Give it once for the sheet.
        row 4 holding: company Trial Oak Group, LLC A4, sector sector.healthcare B4, entryDate 2022-07-01 C4, cost 10000000.00 D4, value 9250000.00 E4, statedMultiple 0.93 F4, statedIrr -0.031 G4, ownership 0.08 H4, asOf 2026-09-30, currency USD
          error: Vehicle is missing. Give it once for the sheet.
        row 5 holding: company Trial Birch A5, sector sector.industrials B5, entryDate 2023-11-30 C5, cost 7000000.00 D5, value none E5, statedMultiple none, statedIrr none G5, ownership none, asOf 2026-09-30, currency USD
          error: Vehicle is missing. Give it once for the sheet.
    `,
  },
  {
    title: 'a track record by outcome',
    file: 'Example Growth track record.xlsx',
    grids: [
      drawnSheet(
        'Track record',
        `
        Example Growth Partners: track record as of 6/30/2026 ($ in millions)

        Company           | Date Invested | Exit Date | Invested Capital | Realized Value | Unrealized Value | Total Value | Gross MOIC | Gross IRR
        Realized Investments
        Trial Cedar       | Mar-15        | Jun-19    | 45               | 135            | -                | 135         | 3          | 29.5%
        Trial Fir         | Sep-16        | Dec-20    | 30               | 12             | -                | 12          | 0.4        | NM
        Subtotal Realized |               |           | 75               | 147            | -                | 147         | 2          | 18.1%
        Unrealized Investments
        Trial Birch       | May-21        |           | 60               | -              | 84               | 84          | 1.4        | 9.8%
        Total             |               |           | 135              | 147            | 84               | 231         | 1.7        | 16.4%
      `,
      ),
    ],
    reads: `
      Track record: holding, likely, headings in row 3, times 1000000, rows: 3
        A Company: company
        B Date Invested: entryDate
        C Exit Date: exitDate
        D Invested Capital: paidIn
        E Realized Value: distributions
        F Unrealized Value: value
        G Total Value: none
        H Gross MOIC: statedMultiple
        I Gross IRR: statedIrr
        asOf is 2026-06-30, from the title in A1
        currency is USD, from the title in A1
        asks for vehicle: No column gives the vehicle. The title in A1 says "Example Growth Partners" and the name of the file says "Example Growth": is it one of these?
        not row 1: It stands over the table.
        not row 2: It is empty.
        not row 4: It is a heading over the rows under it, and says how far they are, not what they are of.
        not row 7: It is a total of other rows.
        not row 8: It is a heading over the rows under it, and says how far they are, not what they are of.
        not row 10: It is a total of other rows.
        total in row 7: paidIn 75000000.00 agrees
        total in row 7: distributions 147000000.00 agrees
        total in row 10: paidIn 135000000.00 agrees
        total in row 10: distributions 147000000.00 agrees
        total in row 10: value 84000000.00 agrees
        note G3: Column G, "Total Value", is not read: it is worked out from other figures.
        note: Amounts are read in millions, as the title in A1 says.
        row 5 holding: company Trial Cedar A5, entryDate none B5, exitDate none C5, paidIn 45000000.00 D5, distributions 135000000.00 E5, value none F5, statedMultiple 3 H5, statedIrr 0.295 I5, asOf 2026-06-30, currency USD
          warning B5: "Mar-15" names no day, and this needs one. Write it as 2026-09-30 or 30 Sep 2026.
          warning C5: "Jun-19" names no day, and this needs one. Write it as 2026-09-30 or 30 Sep 2026.
          error: Vehicle is missing. Give it once for the sheet.
        row 6 holding: company Trial Fir A6, entryDate none B6, exitDate none C6, paidIn 30000000.00 D6, distributions 12000000.00 E6, value none F6, statedMultiple 0.4 H6, statedIrr none I6, asOf 2026-06-30, currency USD
          warning B6: "Sep-16" names no day, and this needs one. Write it as 2026-09-30 or 30 Sep 2026.
          warning C6: "Dec-20" names no day, and this needs one. Write it as 2026-09-30 or 30 Sep 2026.
          error: Vehicle is missing. Give it once for the sheet.
        row 9 holding: company Trial Birch A9, entryDate none B9, exitDate none, paidIn 60000000.00 D9, distributions none E9, value 84000000.00 F9, statedMultiple 1.4 H9, statedIrr 0.098 I9, asOf 2026-06-30, currency USD
          warning B9: "May-21" names no day, and this needs one. Write it as 2026-09-30 or 30 Sep 2026.
          error: Vehicle is missing. Give it once for the sheet.
    `,
  },
  {
    title: 'a valuation memo with its facts in a block over the table',
    file: 'Q3 valuation memo.xlsx',
    grids: [
      drawnSheet(
        'Q3 valuation',
        `
        Vehicle:             | Sample Beach Co-Invest I, L.P. |          | Prepared by: | Reporting
        As of:               | 2026-09-30                     |          | Status:      | Draft
        Currency:            | USD (000s)

        Investment           | Method                         | Prior FV | Current FV   | Change    |  | Reviewer comment
        Trial Cedar Holdings | Market comps                   | 17900    | 18750        | 850       |  | OK
        Trial Oak Group      | DCF                            | 12500    | 12500        | 0         |  | Check the discount rate
                             |                                | 30400    | 31250        | 850
      `,
      ),
    ],
    reads: `
      Q3 valuation: mark, sure, headings in row 5, times 1000, rows: 2
        A Investment: company
        B Method: method
        C Prior FV: none
        D Current FV: value
        E Change: none
        G Reviewer comment: none
        asOf is 2026-09-30, from B2, beside "As of:"
        vehicle is Sample Beach Co-Invest I, L.P., from B1, beside "Vehicle:"
        currency is USD, from B3, beside "Currency:"
        not row 1: It stands over the table.
        not row 2: It stands over the table.
        not row 3: It stands over the table.
        not row 4: It is empty.
        not row 8: It adds up the rows above it, without saying so.
        total in row 8: value 31250000.00 agrees
        note C5: Column C, "Prior FV", is not read: it is of an earlier date.
        note E5: Column E, "Change", is not read: it is a change, worked out from other figures.
        warning G5: Column G, "Reviewer comment", is not read: nothing this portal keeps of a value goes by that name. Choose what it is if it belongs on record. It holds 2 cells.
        note: Amounts are read in thousands, as B3, beside "Currency:" says.
        note: Column B: "Market comps" is read as Market multiple.
        row 6 mark: company Trial Cedar Holdings A6, method valuation_method.market_multiple B6, value 18750000.00 D6, asOf 2026-09-30, vehicle Sample Beach Co-Invest I, L.P., currency USD
        row 7 mark: company Trial Oak Group A7, method valuation_method.dcf B7, value 12500000.00 D7, asOf 2026-09-30, vehicle Sample Beach Co-Invest I, L.P., currency USD
    `,
  },
];

/** The same sheets as the bytes of a workbook. The writer has no style for a date, so a date is text. */
const workbookOf = (grids: readonly BookGrid[]): Uint8Array =>
  writeStyledWorkbook({
    sheets: grids.map(({ name, rows }) => ({
      name,
      rows: rows.map((row) =>
        row.map(({ kind, text, percent }): StyledCell => {
          if (kind === 'empty') return { t: 'empty' };
          if (kind !== 'number') return { t: 'text', v: text };
          return { t: 'number', v: text, style: percent ? 'percent' : 'money' };
        }),
      ),
    })),
  });

describe('a file the way a team keeps it', () => {
  it.each(FILES)('is read to the last line: $title', ({ file, grids, reads }) => {
    expect(linesOf(readSheets(grids, [], file))).toEqual(block(reads));
  });

  it.each(FILES.filter(({ file }) => file.endsWith('.xlsx')))(
    'reads the same from the bytes of a workbook: $title',
    async ({ file, grids, reads }) => {
      const read = await workbookGrids(workbookOf(grids), {
        inflateRaw: nodeInflateRaw,
        limits: BOOK_FILE_LIMITS,
      });
      expect(linesOf(readSheets(read, [], file))).toEqual(block(reads));
    },
  );
});
