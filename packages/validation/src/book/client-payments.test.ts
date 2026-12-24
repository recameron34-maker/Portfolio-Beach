import { describe, expect, it } from 'vitest';
import { readList } from './payment-fixtures.js';

/*
 * What clients pay to our vehicles (decision 0041, D51). The book keeps what a client committed
 * and no payments of clients. A drawdown of 2,000,000 was offered as a commitment of 2,000,000,
 * and the receipts of a vehicle as its own investments in a company called "Receipts".
 */

const NAMES_CLIENTS =
  /^Column [AB], "Client", names clients, such as "Sample Teachers Pension Plan"\. The book keeps what a client has committed to a vehicle, and neither the value nor the payments of one, so nothing on it is read\. /;
const GIVES_THEIRS = /^Column B, "Client contributions", gives what clients paid or got back\. /;
const OF_VEHICLES =
  /^Its amounts are calls or payments of our own vehicles, with no fund and no company beside them/;
const CALLED_THEIRS =
  /^The name of the file says "Calls issued to clients", so these are the figures of clients\. /;

describe('a list of what clients paid or got back', () => {
  it('is left out in plain words, whatever it gives beside the amount', () => {
    const lists: readonly (readonly [lines: string, name: string, file?: string])[] = [
      [
        `
Client | Vehicle | Amount | Due | Wire received
Sample Teachers Pension Plan | Sample Beach Fund II | 2000000 | 2026-10-15 | 2026-10-14
Trial County Retirement System | Sample Beach Fund II | 1600000 | 2026-10-15 | 2026-10-15`,
        'October',
      ],
      [
        `
Client | Vehicle | Date paid | Amount
Sample Teachers Pension Plan | Sample Beach Fund II | 2026-10-15 | 2000000
Trial County Retirement System | Sample Beach Fund II | 2026-10-15 | 1600000`,
        'Sheet1',
      ],
      [
        `
Date | Client | Amount | Wire ref
2026-10-19 | Sample Teachers Pension Plan | 4934210.53 | AB-1
2026-10-19 | Trial County Retirement System | 3289473.68 | AB-2`,
        'Receipts',
      ],
      [
        `
Flows between SBCI II and its clients (USD) | | |
Date | Client | Type | Amount
2022-04-01 | Sample Teachers Pension Plan | Contribution | 7500000
2025-04-15 | Sample Teachers Pension Plan | Distribution | 1280000`,
        'Flows',
      ],
      [
        `
Capital call 7 of SBCI II, due 14 October 2026 (USD) |
Client | Amount
Sample Teachers Pension Plan | 1341759
Trial County Retirement System | 894506`,
        'Allocation',
      ],
      [
        `
Vehicle | Call | Notice | Due | Amount | For
Sample Beach Co-Invest II | 7 | 2026-10-01 | 2026-10-14 | 3399123 | Trial Cedar, fee, audit
Sample Beach Fund II | 12 | 2026-08-20 | 2026-09-03 | 1300000 | Example Growth III`,
        'Calls',
        'Calls issued to clients.xlsx',
      ],
      [
        `
Capital calls our vehicles sent out (USD) | | | |
Vehicle | Call | Notice | Due | Amount | For
Sample Beach Co-Invest II | 7 | 2026-10-01 | 2026-10-14 | 3399123 | Trial Cedar, fee, audit
Sample Beach Fund II | 12 | 2026-08-20 | 2026-09-03 | 1300000 | Example Growth III`,
        'Calls',
        'Calls issued to clients.xlsx',
      ],
      [
        `
Vehicle | Call | Notice | Due | Amount | For
Sample Beach Co-Invest II | 7 | 2026-10-01 | 2026-10-14 | 3399123 | Trial Cedar, fee, audit
Sample Beach Fund II | 12 | 2026-08-20 | 2026-09-03 | 1300000 | Example Growth III`,
        'Calls',
      ],
      [
        `
Date | Client contributions | Client distributions | NAV after carry | Net flow
2022-04-14 | (19000000) | | | (19000000)
2023-07-14 | | 900000 | | 900000
2026-09-30 | | | 118400000 | 118400000`,
        'Net IRR',
      ],
    ];
    for (const [lines, name, file] of lists) {
      const { as, rows, asked, said } = readList(lines, name, file);
      expect(as, lines).toBeNull();
      expect(rows, lines).toEqual([]);
      expect(asked, lines).toEqual([]);
      const isListed = /Client \||\| Client\b(?! c| d)/.test(lines);
      const isOfVehicles = lines.includes('Vehicle | Call |');
      const byVehicle = file === undefined ? OF_VEHICLES : CALLED_THEIRS;
      expect(said, lines).toMatch(
        isListed ? NAMES_CLIENTS : isOfVehicles ? byVehicle : GIVES_THEIRS,
      );
    }
  });

  it('stays a list of commitments where it is one', () => {
    const lists = [
      `
Client | Vehicle | Commitment | Commitment date | Paid | Outstanding
Sample Teachers Pension Plan | Sample Beach Fund II | 20000000 | 2021-03-15 | 12000000 | 8000000
Trial County Retirement System | Sample Beach Fund II | 16000000 | 2021-03-15 | 9000000 | 7000000`,
      `
Client | Vehicle | Amount | Date
Sample Teachers Pension Plan | Sample Beach Fund II | 20000000 | 2021-03-15
Trial County Retirement System | Sample Beach Fund II | 16000000 | 2021-03-15`,
      `
Client | Vehicle | Closing | Amount | Signed on
Sample Teachers Pension Plan | Sample Beach Fund II | 1 | 20000000 | 2021-03-15
Trial County Retirement System | Sample Beach Fund II | 2 | 16000000 | 2021-09-30`,
    ];
    for (const lines of lists) {
      const { as, rows } = readList(lines);
      expect(as, lines).toBe('client_commitment');
      expect(rows[0], lines).toContain('committed 20000000.00');
    }
  });

  it('is told from payments of the funds we are in, which lack their day', () => {
    const { as, said } = readList(
      `
Fund | Declared | Amount
Example Growth Partners III | 2026-10-15 | 2000000
Trial Buyout Fund IV | 2026-11-15 | 1600000`,
      'Distributions',
    );
    expect(as).toBeNull();
    expect(said).toMatch(
      /^Its amounts are calls or payments of the funds in column A, "Fund", and no column says that it gives the day each was paid, so nothing is read\. /,
    );
  });

  it('is none where the payments are to a fund or for a company', () => {
    const { as, rows } = readList(`
Paid on | Client | Fund | Vehicle | Type | Amount
2026-10-15 | Sample Teachers Pension Plan | Example Growth Partners III | Sample Teachers SMA | Capital call | 2000000
2026-11-15 | Sample Teachers Pension Plan | Trial Buyout Fund IV | Sample Teachers SMA | Distribution | 1600000`);
    expect(as).toBe('cash_flow');
    expect(rows).toEqual([
      '2026-10-15 flowType contribution amount 2000000.00',
      '2026-11-15 flowType distribution amount 1600000.00',
    ]);
  });
});
