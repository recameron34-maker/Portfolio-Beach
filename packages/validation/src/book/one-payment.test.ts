import { describe, expect, it } from 'vitest';
import { readList } from './payment-fixtures.js';

/*
 * One payment in several columns (decision 0041, D51). A call of 13,575,000 with a fee of 75,000
 * in it was recorded as 13,575,000 and a fee of 75,000 on top, the number of a call as an amount
 * of 1.00, and what had been paid in so far as one more payment.
 */

describe('a total beside its parts', () => {
  it('is left where the parts are of different sorts, and they are read', () => {
    const after = readList(
      `
Date paid | Company | Vehicle | Equity | Closing fee | Total funded
2026-03-20 | Sample Harbor Foods | Sample Beach Co-Invest II | 27500000 | 137500 | 27637500
2026-06-15 | Example Rail Parts | Sample Beach Co-Invest I | 750000 | | 750000
2026-08-28 | Trial Clinic Software | Sample Beach Co-Invest II | 24500000 | 122500 | 24622500`,
      'Calls',
    );
    expect(after.rows).toEqual([
      '2026-03-20 contribution 27500000.00 fee 137500.00',
      '2026-06-15 contribution 750000.00',
      '2026-08-28 contribution 24500000.00 fee 122500.00',
    ]);
    expect(after.said).toContain(
      'Column F, "Total funded", is not read: it adds up columns D and E, which are read.',
    );
    const before = readList(`
Vehicle | Fund | Payment date | Total call | Investments | Management fee | Partnership expenses
Sample Beach Fund II | Example Growth Partners III | 2026-01-23 | 2450000 | 2200000 | 200000 | 50000
Sample Beach Fund II | Trial Buyout Fund IV | 2026-05-18 | 1800000 | 1600000 | 180000 | 20000`);
    expect(before.rows).toEqual([
      '2026-01-23 contribution 2200000.00 fee 200000.00 expense 50000.00',
      '2026-05-18 contribution 1600000.00 fee 180000.00 expense 20000.00',
    ]);
  });

  it('is read where the parts are all of one sort, or where tax was taken off', () => {
    const parts = readList(`
Paid on | Fund | Vehicle | Return of capital | Gain | Income | Total distribution | Recallable
2026-04-09 | Example Growth Partners III | Sample Beach Fund II | 1900000 | 1380000 | 30250 | 3310250 | N
2026-09-03 | Trial Buyout Fund IV | Sample Beach Fund II | 400000 | 100000 | 12400 | 512400 | Y`);
    expect(parts.as).toBe('cash_flow');
    expect(parts.rows).toEqual([
      '2026-04-09 distribution 3310250.00',
      '2026-09-03 distribution 512400.00',
    ]);
    expect(parts.said).toContain(
      'Column D, "Return of capital", is not read: it is counted in column G ("Total distribution"), which is read.',
    );
    expect(parts.said).toContain(
      'Column H, "Recallable", is not read: its cells say yes or no, and not how much.',
    );
    for (const tax of [
      ['(150000)', '(60000)'],
      ['150000', '60000'],
    ]) {
      const net = readList(`
Date | Company | Vehicle | Gross dividend | WHT | Net dividend
2026-04-09 | Sample Harbor Foods | Sample Beach Co-Invest II | 1000000 | ${tax[0] ?? ''} | 850000
2026-09-03 | Example Rail Parts | Sample Beach Co-Invest I | 400000 | ${tax[1] ?? ''} | 340000`);
      expect(net.rows).toEqual([
        '2026-04-09 distribution 850000.00',
        '2026-09-03 distribution 340000.00',
      ]);
    }
  });

  it('is read under the type of each line, whatever its parts are called', () => {
    const { rows, asked } = readList(`
Date | Fund | Vehicle | Type | Investments | Fees | ROC | LT gain | Income | Total
2026-01-22 | Example Growth Partners III | Sample Beach Fund II | Call | 2200000 | 250000 | | | | 2450000
2026-04-09 | Trial Buyout Fund IV | Sample Beach Fund II | Distribution | | | 1900000 | 1380000 | 30250 | 3310250`);
    expect(rows).toEqual([
      '2026-01-22 flowType contribution amount 2450000.00',
      '2026-04-09 flowType distribution amount 3310250.00',
    ]);
    expect(asked).toEqual([]);
  });

  it('is none of the payments where its parts have names of vehicles, and counts them where they are for something', () => {
    // The parts of two vehicles are payments of their own, and the total of them is none.
    const byVehicle = readList(`
Date | Company | Type | Co-Invest I | Co-Invest II | Total
2022-04-14 | Sample Harbor Foods | Contribution | 6500000 | 18500000 | 25000000
2023-06-30 | Sample Harbor Foods | Distribution | 325000 | 925000 | 1250000`);
    expect(byVehicle.rows).toEqual([
      '2022-04-14 flowType contribution amount 6500000.00',
      '2023-06-30 flowType distribution amount 325000.00',
      '2022-04-14 flowType contribution amount 18500000.00',
      '2023-06-30 flowType distribution amount 925000.00',
    ]);
    // What each part of a payment is for needs no second look.
    const byPart = readList(`
Paid on | Fund | Vehicle | Return of capital | Gain | Total distribution
2026-03-19 | Example Growth Partners III | Sample Beach Fund II | 1500000 | 400000 | 1900000
2026-05-28 | Trial Buyout Fund IV | Sample Beach Fund II | 2000000 | 400000 | 2400000`);
    expect(byPart.said).toContain('Column E, "Gain", is not read: it is counted in column F');
    expect(byPart.warned).toBe('');
    const net = readList(`
Date | Company | Vehicle | Gross dividend | Withholding tax | Net dividend
2023-06-30 | Sample Harbor Foods | Sample Beach Co-Invest II | 925000 | 138750 | 786250
2024-08-22 | Example Rail Parts | Sample Beach Co-Invest I | 3050000 | 457500 | 2592500`);
    expect(net.said).toContain('Column E, "Withholding tax", is not read: it is counted in');
    expect(net.warned).not.toContain('Withholding tax');
  });

  it('is none where a fee comes on top, or each column is a payment of its own', () => {
    const fee = readList(`
Date | Fund | Vehicle | Contribution | Management fee
2026-01-23 | Example Growth Partners III | Sample Beach Fund II | 2450000 | 24500
2026-04-09 | Trial Buyout Fund IV | Sample Beach Fund II | 500000 | 5000`);
    expect(fee.rows[0]).toBe('2026-01-23 contribution 2450000.00 fee 24500.00');
    const both = readList(`
Date | Fund | Vehicle | Contributions | Distributions
2026-01-23 | Example Growth Partners III | Sample Beach Fund II | 2450000 |
2026-04-09 | Trial Buyout Fund IV | Sample Beach Fund II | 500000 | 500000
2026-05-18 | Trial Buyout Fund IV | Sample Beach Fund II | 1800000 | 250000`);
    expect(both.rows).toEqual([
      '2026-01-23 contribution 2450000.00',
      '2026-04-09 contribution 500000.00 distribution 500000.00',
      '2026-05-18 contribution 1800000.00 distribution 250000.00',
    ]);
    const income = readList(`
Date | Company | Vehicle | Dividend | Interest
2022-04-14 | Sample Harbor Foods | Sample Beach Co-Invest II | 170000 |
2022-11-03 | Example Rail Parts | Sample Beach Co-Invest II | | 120000
2023-11-03 | Example Rail Parts | Sample Beach Co-Invest II | 50000 | 120000`);
    expect(income.rows).toEqual([
      '2022-04-14 distribution 170000.00',
      '2022-11-03 distribution 120000.00',
      '2023-11-03 distribution 50000.00',
      '2023-11-03 distribution 120000.00',
    ]);
  });

  it('takes the part that can be called again out of the distribution it is in', () => {
    const { rows } = readList(`
Date | Fund | Vehicle | Distribution | Of which recallable
2026-01-23 | Example Growth Partners III | Sample Beach Fund II | 2450000 | 450000
2026-05-18 | Trial Buyout Fund IV | Sample Beach Fund II | 1800000 | 0`);
    expect(rows).toEqual([
      '2026-01-23 distribution 2000000.00 recallable 450000.00',
      '2026-05-18 distribution 1800000.00',
    ]);
  });
});

describe('the net of a call and a distribution', () => {
  it.each([
    ['Gross call', 'Less: distribution', 'Net wire'],
    ['Call', 'Distribution netted', 'To wire'],
    ['Capital call', 'Offset by distribution', 'Net amount due'],
  ])('proves that both columns are money that moved: %s, %s', (call, back, net) => {
    const { rows, asked, said } = readList(`
Sample Beach Fund of Funds III, L.P. (USD)
Due date | Fund | ${call} | ${back} | ${net}
2026-08-14 | Example Growth Partners IV | 1540000 | (900000) | 640000
2026-09-03 | Demo Summit Buyout V | 1000000 | 0 | 1000000`);
    expect(rows.map((row) => row.replace('-900000', '900000'))).toEqual([
      '2026-08-14 contribution 1540000.00 distribution 900000.00',
      '2026-09-03 contribution 1000000.00 distribution 0.00',
    ]);
    expect(asked).toEqual([]);
    expect(said).toContain(`"${net}", is not read: it is the net of the columns beside it.`);
  });
});

describe('the same money in two columns', () => {
  it('is read as it was paid, and a call that is still open is no payment', () => {
    const { rows, left } = readList(`
Fund | Vehicle | Due date | Amount called | Amount paid | Paid on
Example Growth Partners III | Sample Beach Fund II | 2026-01-23 | 2450000 | 2450000 | 2026-01-22
Trial Buyout Fund IV | Sample Beach Fund II | 2026-05-18 | 1800000 | 1800000 | 2026-05-18
Trial Buyout Fund IV | Sample Beach Fund II | 2026-12-30 | 1100000 | |`);
    expect(rows).toEqual([
      '2026-01-22 contribution 2450000.00',
      '2026-05-18 contribution 1800000.00',
    ]);
    expect(left).toEqual([
      '4: It gives neither a day nor an amount, so nothing has been paid on it.',
    ]);
  });

  it('is read as it was paid where what is outstanding stands beside it', () => {
    const { rows, said } = readList(`
Due date | Fund | Vehicle | Called | Paid | Outstanding
2026-01-23 | Example Growth Partners III | Sample Beach Fund II | 2450000 | 2450000 | 0
2026-05-18 | Trial Buyout Fund IV | Sample Beach Fund II | 1800000 | 1000000 | 800000`);
    expect(rows).toEqual([
      '2026-01-23 contribution 2450000.00',
      '2026-05-18 contribution 1000000.00',
    ]);
    expect(said).toContain('"Called", is not read: column E says how much of it was paid.');
  });

  it('is read once in the currency of the book, and twice where each line has one of them', () => {
    const same = readList(`
Date | Company | Vehicle | Contribution EUR | Contribution USD
2022-04-14 | Sample Harbor Foods | Sample Beach Co-Invest II | 17000000 | 18500000
2022-11-03 | Example Rail Parts | Sample Beach Co-Invest II | 11000000 | 12000000`);
    expect(same.rows).toEqual([
      '2022-04-14 contribution 18500000.00',
      '2022-11-03 contribution 12000000.00',
    ]);
    expect(same.said).toContain('is not read: it is the same money as column E in EUR.');
    const each = readList(`
Date | Company | Vehicle | Contribution EUR | Contribution USD
2022-04-14 | Sample Harbor Foods | Sample Beach Co-Invest II | 17000000 |
2022-11-03 | Example Rail Parts | Sample Beach Co-Invest II | | 12000000`);
    expect(each.rows).toEqual([
      '2022-04-14 contribution 17000000.00',
      '2022-11-03 contribution 12000000.00',
    ]);
  });
});

describe('a column that only counts', () => {
  it('is no amount where it numbers the calls', () => {
    const { rows, said } = readList(
      `
Fund | Vehicle | Drawdown | Paid | Amount
Example Growth Partners III | Sample Beach Fund II | 11 | 2026-01-23 | 2450000
Example Growth Partners III | Sample Beach Fund II | 12 | 2026-06-30 | 1540000
Trial Buyout Fund IV | Sample Beach Fund II | 3 | 2026-05-18 | 1800000`,
      'Drawdowns',
    );
    expect(rows).toEqual([
      '2026-01-23 amount 2450000.00 flowType contribution',
      '2026-06-30 amount 1540000.00 flowType contribution',
      '2026-05-18 amount 1800000.00 flowType contribution',
    ]);
    expect(said).toContain(
      'Column C, "Drawdown", is not read: it numbers the calls or the payments, and is no amount.',
    );
  });

  it('is an amount where the sheet is in millions, and the closing of a client stays', () => {
    const { rows } = readList(
      `
Fund | Vehicle | Paid | Drawdown | Fee
Example Growth Partners III | Sample Beach Fund II | 2026-01-23 | 24 | 1
Example Growth Partners III | Sample Beach Fund II | 2026-06-30 | 15 | 1
Trial Buyout Fund IV | Sample Beach Fund II | 2026-05-18 | 18 | 1`,
      'Drawdowns ($m)',
    );
    expect(rows[0]).toBe('2026-01-23 contribution 24000000.00 fee 1000000.00');
    const clients = readList(`
Client | Vehicle | Closing | Commitment
Sample Teachers Pension Plan | Sample Beach Fund II | 1 | 20000000
Trial County Retirement System | Sample Beach Fund II | 2 | 16000000`);
    expect(clients.rows).toEqual([
      'closingNumber 1 committed 20000000.00',
      'closingNumber 2 committed 16000000.00',
    ]);
  });

  it('is an amount where it holds noughts, which are the number of no call', () => {
    const { rows } = readList(`
Date | Company | Vehicle | Contribution | Distribution
2026-01-15 | Sample Harbor Foods | Sample Beach Co-Invest II | 27500000 | 0
2026-02-19 | Example Rail Parts | Sample Beach Co-Invest I | 13500000 | 0`);
    expect(rows).toEqual([
      '2026-01-15 contribution 27500000.00 distribution 0.00',
      '2026-02-19 contribution 13500000.00 distribution 0.00',
    ]);
  });

  it('is no payment where it adds up the lines so far, or says what is left', () => {
    for (const [heading, cells] of [
      ['Total called', ['2450000', '4250000', '5790000']],
      ['Exposure', ['2450000', '4250000', '5790000']],
      ['Net invested', ['2450000', '4250000', '5790000']],
      ['Unfunded', ['17550000', '15750000', '14210000']],
    ] as const) {
      const { rows } = readList(`
Date | Fund | Vehicle | Called | ${heading}
2026-01-23 | Example Growth Partners III | Sample Beach Fund II | 2450000 | ${cells[0]}
2026-05-18 | Example Growth Partners III | Sample Beach Fund II | 1800000 | ${cells[1]}
2026-06-29 | Example Growth Partners III | Sample Beach Fund II | 1540000 | ${cells[2]}`);
      expect(rows, heading).toEqual([
        '2026-01-23 contribution 2450000.00',
        '2026-05-18 contribution 1800000.00',
        '2026-06-29 contribution 1540000.00',
      ]);
    }
    const net = readList(`
Date | Company | Vehicle | Paid | Received | Net invested
2022-04-14 | Sample Harbor Foods | Sample Beach Co-Invest II | 18500000 | | 18500000
2022-11-03 | Example Rail Parts | Sample Beach Co-Invest II | 12000000 | | 30500000
2023-06-30 | Sample Harbor Foods | Sample Beach Co-Invest II | | 925000 | 29575000
2024-06-30 | Sample Harbor Foods | Sample Beach Co-Invest II | | 1000000 | 28575000`);
    expect(net.rows).toEqual([
      '2022-04-14 contribution 18500000.00',
      '2022-11-03 contribution 12000000.00',
      '2023-06-30 distribution 925000.00',
      '2024-06-30 distribution 1000000.00',
    ]);
  });
});

describe('what was called and what was paid out on one line', () => {
  const lines = (net: readonly string[]): string => `
Sample Alder Fund II | 2026-02-12 | 1400000 | | ${net[0]}
Example Rowan Fund IV | 2026-04-30 | 600000 | 2700000 | ${net[1]}
Trial Linden Fund III | 2026-06-15 | 500000 | 100000 | ${net[2]}`;
  const PAID = [
    '2026-02-12 contribution 1400000.00',
    '2026-04-30 contribution 600000.00 distribution 2700000.00',
    '2026-06-15 contribution 500000.00 distribution 100000.00',
  ];

  it('is a call and a distribution, and the net of both is no payment', () => {
    for (const [headings, net] of [
      ['Called | Distributed | Net to pay / (receive)', ['1400000', '(2100000)', '400000']],
      ['Capital call | Distribution | Net amount', ['1400000', '-2100000', '400000']],
      ['Drawn | Received | Net cash', ['-1400000', '2100000', '-400000']],
      ['Contributions | Distributions | Wired', ['1400000', '-2100000', '400000']],
    ] as const) {
      const { rows, said } = readList(`Fund | Date | ${headings}${lines(net)}`, 'Notices');
      expect(rows, headings).toEqual(PAID);
      expect(said, headings).toContain('it is the net of the columns beside it');
    }
  });

  it('is so where the net stands before them', () => {
    const { rows, said } = readList(`
Fund | Date | Net paid | Contribution | Distribution
Sample Alder Fund II | 2026-02-12 | 1400000 | 1400000 |
Example Rowan Fund IV | 2026-04-30 | -2100000 | 600000 | 2700000
Trial Linden Fund III | 2026-06-15 | 400000 | 500000 | 100000`);
    expect(rows).toEqual(PAID);
    expect(said).toContain('Column C, "Net paid", is not read: it is the net of the columns');
  });

  it('takes nothing for a net that is none', () => {
    // A tax taken off, a fee on top, and calls and distributions that have nothing to do with a third.
    const taxed = readList(`
Fund | Date | Net received | Gross distribution | Withholding tax
Sample Alder Fund II | 2026-02-12 | 1350000 | 1400000 | 50000
Example Rowan Fund IV | 2026-04-30 | 580000 | 600000 | 20000`);
    expect(taxed.rows).toEqual([
      '2026-02-12 distribution 1350000.00',
      '2026-04-30 distribution 580000.00',
    ]);
    const { rows } = readList(`
Fund | Date | Contribution | Distribution | Recallable
Sample Alder Fund II | 2026-02-12 | 1400000 | |
Example Rowan Fund IV | 2026-04-30 | | 2700000 | 600000
Trial Linden Fund III | 2026-06-15 | 500000 | 100000 | 100000`);
    expect(rows).toEqual([
      '2026-02-12 contribution 1400000.00',
      '2026-04-30 distribution 2700000.00 recallable 600000.00',
      '2026-06-15 contribution 500000.00 distribution 100000.00 recallable 100000.00',
    ]);
  });
});
