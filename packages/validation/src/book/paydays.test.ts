import { describe, expect, it } from 'vitest';
import { afterPayday } from './paydays.js';
import { headingKey } from './headings.js';
import { readList } from './payment-fixtures.js';

/*
 * The day of a payment (decision 0041, D51). "Paid", "Wired" and "Settled" over days say when the
 * money moved. A list with such a column was read as fund commitments, so what was wired in
 * October became all that was ever promised, or it kept the day of the notice beside it.
 */

const listOf = (heading: string): string => `
Vehicle | Fund | ${heading} | Amount
Sample Beach Fund II | Example Growth Partners III | 2026-10-15 | 1015000
Sample Beach Fund II | Trial Buyout Fund IV | 2026-10-22 | 800000
Demo Shore SMA | Example Growth Partners III | 2026-10-15 | 1340000`;

describe('a heading of a payment over days', () => {
  it('is the day the money moved, by any of its names', () => {
    for (const heading of [
      'Paid',
      'PAID ON',
      'Date paid',
      'Wired',
      'Wire date',
      'Settled',
      'Settlement date',
      'Sent',
      'Bank date',
      'Money moved',
      'Funded',
      'Received on',
      'Transferred',
      'Valuta',
      'Fecha de pago',
      'Contribution date',
      'Drawdown date',
      'Date distributed',
      'Repayment date',
    ]) {
      const { as, rows, asked } = readList(listOf(heading));
      expect(as, heading).toBe('cash_flow');
      expect(rows, heading).toEqual([
        '2026-10-15 amount 1015000.00',
        '2026-10-22 amount 800000.00',
        '2026-10-15 amount 1340000.00',
      ]);
      // Whether it was paid in or came back is asked, and nothing else.
      expect(asked, heading).toEqual(['flowType']);
    }
  });

  it('goes before the day of the notice and the day it was booked', () => {
    const { rows } = readList(`
Fund | Vehicle | Notice date | Booked on | Money moved | Type | Amount
Example Growth Partners III | Sample Beach Fund II | 2026-10-01 | 2026-10-31 | 2026-10-14 | Capital call | 2000000
Trial Buyout Fund IV | Sample Beach Fund II | 2026-11-01 | 2026-11-30 | 2026-11-16 | Distribution | 1600000`);
    expect(rows).toEqual([
      '2026-10-14 flowType contribution amount 2000000.00',
      '2026-11-16 flowType distribution amount 1600000.00',
    ]);
  });

  it('is the best of the days there are where none says that money moved', () => {
    const order = ['Wired', 'Date', 'Booking date', 'Due date', 'Notice date', 'Quarter end'];
    const ranks = order.map((heading) => afterPayday(headingKey(heading)));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(new Set(ranks).size).toBe(order.length);
  });

  it.each([
    ['txn_date', 'effective_date'],
    ['Transaction date', 'Effective date'],
    ['Trade date', 'Settlement date'],
    ['Posting date', 'Value date'],
    ['Booking date', 'Payment date'],
    ['Entry date', 'Effective date'],
  ])('is no "%s" where a "%s" stands beside it', (kept, moved) => {
    const days = { [kept]: '2026-10-01', [moved]: '2026-10-15' };
    for (const [one, other] of [
      [kept, moved],
      [moved, kept],
    ] as const) {
      const { rows } = readList(`
Fund | Vehicle | ${one} | ${other} | Type | Amount
Example Growth Partners III | Sample Beach Fund II | ${days[one]} | ${days[other]} | Capital call | 2000000`);
      expect(rows).toEqual(['2026-10-15 flowType contribution amount 2000000.00']);
    }
  });

  it('is the day of the transaction where no other stands beside it', () => {
    const { rows } = readList(`
Fund | Vehicle | Transaction date | Type | Amount
Example Growth Partners III | Sample Beach Fund II | 2026-10-01 | Capital call | 2000000`);
    expect(rows).toEqual(['2026-10-01 flowType contribution amount 2000000.00']);
  });

  it('says how much where amounts stand under it', () => {
    const { as, rows } = readList(`
Fund | Vehicle | Commitment | Paid | Received | NAV
Example Growth Partners III | Sample Beach Fund II | 20000000 | 12000000 | 3000000 | 14000000
Trial Buyout Fund IV | Sample Beach Fund II | 15000000 | 9000000 | 1000000 | 11000000`);
    expect(as).toBe('commitment');
    expect(rows[0]).toBe('committed 20000000.00 value 14000000.00');
  });

  it('is the day a deal or a notice came in where the list is one of those', () => {
    const deals = readList(
      `
Deal | Sponsor | Received | Amount | Stage
Trial Cedar Holdings | Example Growth Partners | 2026-10-01 | 20000000 | Screening
Sample Oak Group | Trial Capital | 2026-11-01 | 15000000 | IC`,
      'Pipeline',
    );
    expect(deals.as).toBe('deal');
    expect(deals.rows[0]).toContain('receivedDate 2026-10-01');
    const notices = readList(
      `
Received | Due | Fund | Vehicle | Type | Amount
2026-10-01 | 2026-10-15 | Example Growth Partners III | Sample Beach Fund II | Capital call | 2000000
2026-11-01 | 2026-11-15 | Trial Buyout Fund IV | Sample Beach Fund II | Distribution | 1600000`,
      'Notices',
    );
    expect(notices.as).toBe('notice');
    expect(notices.rows[0]).toContain('issueDate 2026-10-01');
    expect(notices.rows[0]).toContain('dueDate 2026-10-15');
  });
});

describe('"to" after twelve months', () => {
  it.each(['LTM to', 'Last twelve months to', '12 months to', 'Twelve months ended'])(
    'is where those months end when "%s" stands over days',
    (heading) => {
      const { as, rows } = readList(`
Company | ${heading} | Revenue | EBITDA
Example Growth Software Ltd | 2026-06-30 | 60400000 | 16100000
Trial Cedar Holdings | 2026-09-30 | 62900000 | 17100000`);
      expect(as).toBe('quarter');
      expect(rows[1]).toContain('periodEnd 2026-09-30');
    },
  );
});
