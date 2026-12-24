import { describe, expect, it } from 'vitest';
import { readList } from './payment-fixtures.js';

/* Every name is made up. */

const TITLE = 'Shares received from funds, Demo Headland Fund of Funds II (USD)\n';

describe('shares that a fund paid out', () => {
  it('are a distribution of what they were worth on the day they came', () => {
    const list = readList(
      `${TITLE}
Fund | Share | Received on | Shares | Price that day | Value received | Sold on | Net proceeds | Gain / (loss)
Mock Lapwing Growth III | Demo Osprey Robotics | 2026-05-12 | 14200 | 31.40 | 445880 | 2026-05-20 | 438212.50 | (7,667.50)
Trial Marram Buyout Fund VI | Trial Heron Retail | 2026-08-25 | 52000 | 8.15 | 423800 | 2026-08-28 | 430560 | 6,760
Total | | | | | 869680 | | 868772.50 | (907.50)`,
    );
    expect(list.rows).toEqual([
      '2026-05-12 distribution 445880.00',
      '2026-08-25 distribution 423800.00',
    ]);
    expect(list.names[0]).toBe('Mock Lapwing Growth III / Demo Headland Fund of Funds II');
    expect(list.said).toContain(
      'Column H, "Net proceeds", is not read: it is what the shares brought on the day in column G.',
    );
    expect(list.asked).toEqual([]);
  });

  it.each(['Value', 'Fair value on receipt', 'Worth'])('whatever that is called: %s', (worth) => {
    const list = readList(
      `${TITLE}
Fund | Distributed on | Number | Price | ${worth} | Sale date | Proceeds
Mock Lapwing Growth III | 2026-05-12 | 14200 | 31.42 | 446164 | 2026-05-20 | 438212.50
Trial Marram Buyout Fund VI | 2026-08-25 | 52000 | 8.15 | 423800 | 2026-08-28 | 430560`,
    );
    expect(list.rows).toEqual([
      '2026-05-12 distribution 446164.00',
      '2026-08-25 distribution 423800.00',
    ]);
  });
});

describe('other lists of shares stay as they were', () => {
  it('what was paid for shares, and what they brought, are two payments', () => {
    const list = readList(
      `Sample Beach Co-Invest III (USD)
Company | Vehicle | Bought on | Shares | Price | Cost | Sold on | Proceeds
Demo Osprey Robotics | Sample Beach Co-Invest III | 2024-05-12 | 14200 | 31.40 | 445880 | 2026-05-20 | 638212.50
Trial Heron Retail | Sample Beach Co-Invest III | 2024-08-25 | 52000 | 8.15 | 423800 | 2026-08-28 | 730560`,
    );
    expect(list.rows.join()).not.toContain('distribution 445880.00');
  });

  it('a day of sale before the money came leaves the amount where it is', () => {
    const list = readList(
      `Distributions after sales, Demo Headland Fund of Funds II (USD)
Fund | Sold on | Received on | Shares | Price | Distribution
Mock Lapwing Growth III | 2026-05-12 | 2026-05-20 | 14200 | 31.40 | 445880
Trial Marram Buyout Fund VI | 2026-08-25 | 2026-08-28 | 52000 | 8.15 | 423800`,
    );
    expect(list.rows).toEqual([
      '2026-05-20 distribution 445880.00',
      '2026-08-28 distribution 423800.00',
    ]);
  });

  it('a distribution with no later sale is read as it stands', () => {
    const list = readList(
      `Demo Headland Fund of Funds II (USD)
Fund | Received on | Distribution
Mock Lapwing Growth III | 2026-05-12 | 445880
Trial Marram Buyout Fund VI | 2026-08-25 | 423800`,
    );
    expect(list.rows).toEqual([
      '2026-05-12 distribution 445880.00',
      '2026-08-25 distribution 423800.00',
    ]);
  });
});
