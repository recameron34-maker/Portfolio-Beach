import { describe, expect, it } from 'vitest';
import { block, drawnSheet, readSheets, rowLines, sheetOf, skippedLines } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * A committee's list of a year has what it declined beside what it approved. The funds it declined
 * were offered as commitments, with the amount that was proposed.
 */

const read = (tab: string, lines: string): BookFileReading =>
  readSheets(drawnSheet(tab, `\n${lines.trim()}\n`));
const leftOut = (reading: BookFileReading): string[] =>
  skippedLines(sheetOf(reading)).filter((line) => /^\d+: Its .* is "/.test(line));

describe('what was turned down', () => {
  it('is no commitment, whatever amount was proposed', () => {
    const reading = read(
      '2026',
      `
Fund | Manager | Strategy | Vehicle | IC date | Decision | Amount ($m) | Closed on | Comment
Placeholder Summit Growth IV | Placeholder Summit Growth Partners | Growth | Sample Harbor Fund of Funds V | 2026-10-14 | Approved | 20.0 | | Closing 15 November
Example Harrow Street IX | Example Harrow Street Capital | Buyout | Sample Harbor Fund of Funds V | 2026-01-20 | Approved | 25.0 | 2026-02-27 |
Trial Larkspur Ventures III | Trial Larkspur Ventures | Venture | Sample Harbor Fund of Funds V | 2026-05-12 | Declined | 10.0 | | Team turnover
Mock Tarn Energy Fund II | Mock Tarn Energy Partners | Energy | Sample Harbor Fund of Funds V | 2026-08-04 | Declined (fees) | 12.0 | |`,
    );
    expect(rowLines(reading)).toHaveLength(2);
    expect(leftOut(reading)).toEqual(
      block(`
        4: Its decision is "Declined".
        5: Its decision is "Declined (fees)".
      `),
    );
  });

  it.each([
    [
      'a payment',
      'Flows',
      `Date | Fund | Vehicle | Type | Amount | Status
2026-03-15 | Example Growth Partners IV | Sample Beach Fund of Funds III | Capital call | 2,500,000 | Paid
2026-06-12 | Trial Maple Fund II | Sample Beach Fund of Funds III | Capital call | 400,000 | Rejected`,
    ],
    [
      'an investment',
      'Investments',
      `Company | Vehicle | Investment date | Cost | Outcome
Trial Cedar Holdings | Sample Beach Co-Invest I | 2021-03-31 | 25,000,000 | Closed
Trial Larkspur Software | Sample Beach Co-Invest I | 2022-11-03 | 12,000,000 | Turned down`,
    ],
    [
      'what a client was to commit',
      'Clients',
      `Client | Vehicle | Commitment | IC decision
Sample Teachers Pension Plan | Sample Beach Co-Invest II | 75,000,000 | Approved
Mock County Pension Fund | Sample Beach Co-Invest II | 30,000,000 | Withdrawn`,
    ],
    [
      'a commitment that has a status beside the decision',
      '2026',
      `Fund | Vehicle | Commitment | Commitment date | Status | IC decision
Example Growth Partners IV | Sample Beach Fund of Funds III | 25,000,000 | 2024-03-31 | Closed | Approved
Trial Maple Fund II | Sample Beach Fund of Funds III | 10,000,000 | 2025-06-30 | Closed | Declined`,
    ],
  ])('is left out as %s too', (_is, tab, lines) => {
    const reading = read(tab, lines);
    expect(rowLines(reading)).toHaveLength(1);
    expect(leftOut(reading)).toHaveLength(1);
  });

  it('is told apart from what was agreed on a list of requests, as is what is still open', () => {
    const reading = read(
      'Follow-ons',
      `
Company | Vehicle | Requested on | Requested ($) | Purpose | Our decision | Funded on | Funded ($)
Trial Cedar Holdings | Sample Beach Co-Invest I | 2026-02-03 | 1,500,000 | Extension | Pro rata | 2026-03-02 | 1,125,000
Demo Foundry Group | Sample Beach Co-Invest I | 2026-04-20 | 2,000,000 | Liquidity | Declined | |
Trial Larkspur Software | Sample Beach Co-Invest II | 2026-11-25 | 3,000,000 | Add-on | Open | |`,
    );
    expect(rowLines(reading)).toHaveLength(1);
    expect(skippedLines(sheetOf(reading))).toEqual(
      block(`
        3: Its decision is "Declined".
        4: It gives neither a day nor an amount, so nothing has been paid on it.
      `),
    );
  });

  it.each(['Pending', 'Deferred', 'To be decided', 'On hold', 'Under review'])(
    'is no commitment while the committee has it: %s',
    (word) => {
      const reading = read(
        '2026',
        `
Fund | Vehicle | Commitment | IC decision
Example Growth Partners IV | Sample Beach Fund of Funds III | 25,000,000 | Approved
Trial Maple Fund II | Sample Beach Fund of Funds III | 10,000,000 | ${word}`,
      );
      expect(rowLines(reading)).toHaveLength(1);
      expect(leftOut(reading)).toEqual([`3: Its IC decision is "${word}".`]);
    },
  );
});

describe('a word like it', () => {
  it.each([
    [
      'on a list of deals, where a declined one stays a deal',
      2,
      'Pipeline',
      `Deal | Sponsor | Stage | Decision | Target commitment | Received
Project Sample Birch | Example Growth Partners | IC | Approved | 35,000,000 | 2026-10-01
Project Trial Heron | Trial Maple Capital | Screening | Declined | 12,000,000 | 2026-11-12`,
    ],
    [
      'in a remark',
      2,
      'Commitments',
      `Fund | Vehicle | Commitment | Commitment date | Comment
Example Growth Partners IV | Sample Beach Fund of Funds III | 25,000,000 | 2024-03-31 | Declined the co-invest right
Trial Maple Fund II | Sample Beach Fund of Funds III | 10,000,000 | 2025-06-30 | Rejected the side letter first`,
    ],
    [
      'of an investment that is still held',
      2,
      'Investments',
      `Company | Vehicle | Investment date | Cost | Status
Trial Cedar Holdings | Sample Beach Co-Invest I | 2021-03-31 | 25,000,000 | Open
Trial Larkspur Software | Sample Beach Co-Invest I | 2022-11-03 | 12,000,000 | On hold`,
    ],
    [
      'of an investment whose outcome is open',
      2,
      'Investments',
      `Company | Vehicle | Investment date | Cost | Outcome
Trial Cedar Holdings | Sample Beach Co-Invest I | 2021-03-31 | 25,000,000 | Open
Trial Larkspur Software | Sample Beach Co-Invest I | 2022-11-03 | 12,000,000 | Pending`,
    ],
    [
      'of a value that waits for its approval',
      2,
      'Marks',
      `Company | Vehicle | Fair value | As of | Approval
Trial Cedar Holdings | Sample Beach Co-Invest I | 31,000,000 | 2026-09-30 | Pending
Trial Larkspur Software | Sample Beach Co-Invest I | 18,000,000 | 2026-09-30 | Approved`,
    ],
    [
      'for a vote that was passed',
      2,
      'Commitments',
      `Fund | Vehicle | Commitment | Commitment date | Vote
Example Growth Partners IV | Sample Beach Fund of Funds III | 25,000,000 | 2024-03-31 | Passed
Trial Maple Fund II | Sample Beach Fund of Funds III | 10,000,000 | 2025-06-30 | Passed 4 to 1`,
    ],
    [
      'for how far an investment is',
      3,
      'Holdings',
      `Company | Vehicle | Cost | Fair value | As of | Status
Trial Cedar Holdings | Sample Beach Co-Invest I | 25,000,000 | 31,000,000 | 2026-09-30 | Unrealized
Trial Larkspur Software | Sample Beach Co-Invest I | 12,000,000 | 0 | 2026-09-30 | Written off
Demo Lakeside Hotels | Sample Beach Co-Invest I | 9,000,000 | 9,500,000 | 2026-09-30 | Under review`,
    ],
    [
      'in the name of a fund',
      2,
      'Commitments',
      `Fund | Vehicle | Commitment | Commitment date | Status
Trial Void Capital II | Sample Beach Fund of Funds III | 25,000,000 | 2024-03-31 | Signed
Trial Maple Fund II | Sample Beach Fund of Funds III | 10,000,000 | 2025-06-30 | Signed`,
    ],
  ])('leaves the rows as they are: %s', (_is, count, tab, lines) => {
    const reading = read(tab, lines);
    expect(rowLines(reading)).toHaveLength(count);
    expect(leftOut(reading)).toEqual([]);
  });
});
