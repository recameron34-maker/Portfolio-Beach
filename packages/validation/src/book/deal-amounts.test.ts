import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import { fieldsOfHeading, readHeading } from './headings.js';

/*
 * Which amount of a pipeline is ours. Beside our own ask stand the size of the deal, its equity and
 * what the sponsor has on offer, and those were recorded as what we would invest: two to five times
 * too much, on the main list of a deal team.
 */

const WHOLE = 'it is the size of the whole deal, not our part of it';
const ON_OFFER = 'it is what is on offer in the deal, not our part of it';
const OPEN =
  'it does not say whether it is our part or that of all investors. If it is ours, choose the target commitment for the column';

/** What one heading over a list of deals says. */
const told = (text: string): string => {
  const [first] = fieldsOfHeading('deal', readHeading(text));
  if (first === undefined) return 'not known';
  return first.field === null ? (first.reason ?? '') : `${first.field} ${first.strength}`;
};
const allOf = (headings: string): string[] => [
  ...new Set(headings.split(' | ').map((one) => told(one))),
];

/** What each row of a sheet gives as our own amount, and what is said of its other columns. */
function amountsOf(lines: string, name = 'Pipeline'): { rows: string[]; said: string[] } {
  const reading = readSheets(drawnSheet(name, `\n${lines.trim()}\n`));
  return {
    rows: reading.rows.map(({ row, values, cells }) => {
      const { targetCommitment = null, currency = null } = values;
      const amount = targetCommitment === null ? 'none' : String(targetCommitment);
      return `${row}: ${amount} ${cells.targetCommitment ?? ''} ${String(currency)}`;
    }),
    said: saidLines(sheetOf(reading)).filter((line) => line.includes('Column')),
  };
}

describe('the amounts of a deal', () => {
  it('takes our own ask, and neither what is on offer nor the equity of the deal', () => {
    expect(
      amountsOf(`
Pipeline week 51 (USD m)

Deal | Sponsor | Equity need | Co-invest available | Our ask | Stage | Received
Trial Birch Holdings | Example Growth Partners | 250 | 125 | 60 | Closing | 2026-08-14
Sample Clinic Software | Mock Ridge Capital | 640 | 200 | 40 | IC | 2026-09-30`),
    ).toEqual({
      rows: ['4: 60000000.00 E4 USD', '5: 40000000.00 E5 USD'],
      said: [
        `note C3: Column C, "Equity need", is not read: ${WHOLE}.`,
        `note D3: Column D, "Co-invest available", is not read: ${ON_OFFER}.`,
      ],
    });
  });

  it('knows the words for what is ours', () => {
    expect(
      allOf(
        'Ask | Our ask | Ask ($m) | Hold | Our hold | Proposed amount | IC amount | Amount to IC | Approved amount | Amount approved | IC approved amount | Approved commitment | Bite size | Our bite | Our size | Our co-invest | Our co-invest size | Proposed co-invest | Requested amount | Our allocation | Our participation | Our interest | Recommended commitment | Soft circle ($m)',
      ),
    ).toEqual(['targetCommitment strong']);
    // As before.
    expect(
      allOf('Target commitment | Check size | Our target | Equity check | Commitment | Ticket'),
    ).toEqual(['targetCommitment strong']);
    expect(allOf('Amount | Size | Allocation | Investment amount | Co-invest amount')).toEqual([
      'targetCommitment weak',
    ]);
  });

  it('knows the words for what is of the whole deal, and for what is on offer', () => {
    expect(
      allOf(
        'Deal size | Target size | Expected size | EV | Total equity | Equity need | Equity required | Equity raise',
      ),
    ).toEqual([WHOLE]);
    expect(
      allOf(
        'Available | Amount available | Co-invest available | Available co-invest | Co-invest size | Co-invest opportunity ($mm) | Equity available | Target co-invest size | Co-invest on offer',
      ),
    ).toEqual([ON_OFFER]);
  });

  it('keeps the size of the round and what we were offered under their own names', () => {
    expect(allOf('Round size | Raise size | Total raise')).toEqual(['roundSize strong']);
    expect(allOf('Offered to us | Amount offered | Available to us')).toEqual([
      'offeredAmount strong',
    ]);
    // Beside either of them a "Co-invest" is as likely what all investors can have.
    for (const beside of ['Round size ($m)', 'Offered to us ($m)']) {
      const { rows, said } = amountsOf(`
Deal | Sponsor | ${beside} | Co-invest ($m) | Stage | Received
Trial Birch Holdings | Example Growth Partners | 500 | 125 | Closing | 2026-08-14
Sample Clinic Software | Mock Ridge Capital | 1,250 | 200 | IC | 2026-09-30`);
      expect(rows, beside).toEqual(['2: none  USD', '3: none  USD']);
      expect(said, beside).toEqual([
        `warning D1: Column D, "Co-invest ($m)", is not read: ${OPEN}. It holds 2 cells.`,
      ]);
    }
  });

  it('takes nothing from an equity or a co-invest beside the size of the deal, and says how to', () => {
    const { rows, said } = amountsOf(`
Live co-investments

Deal | Sponsor | Deal size ($m) | Equity ($m) | Co-invest ($m) | Stage | Received
Trial Birch Holdings | Example Growth Partners | 500 | 250 | 125 | Closing | 2026-08-14
Sample Clinic Software | Mock Ridge Capital | 1,250 | 640 | 200 | IC | 2026-09-30`);
    expect(rows).toEqual(['4: none  null', '5: none  null']);
    expect(said).toEqual([
      `note C3: Column C, "Deal size ($m)", is not read: ${WHOLE}.`,
      `warning D3: Column D, "Equity ($m)", is not read: ${OPEN}. It holds 2 cells.`,
      `warning E3: Column E, "Co-invest ($m)", is not read: ${OPEN}. It holds 2 cells.`,
    ]);
  });

  it('reads a list whose one amount is the co-invest, and asks to check it', () => {
    const { rows, said } = amountsOf(`
Deal | Sponsor | Stage | Co-invest ($m)
Trial Birch Holdings | Example Growth Partners | Closing | 25
Sample Clinic Software | Mock Ridge Capital | IC | 40`);
    expect(rows).toEqual(['2: 25000000.00 D2 USD', '3: 40000000.00 D3 USD']);
    expect(said).toEqual([
      'warning D1: Column D, "Co-invest ($m)", is read as the target commitment. Check that this is right.',
    ]);
  });

  it('gives an amount each row its own currency, and leaves "up to" open with a word', () => {
    const reading = readSheets(
      drawnSheet(
        'Live deals',
        `
Deal | GP | EV | Ask | Status
Trial Birch Holdings | Example Growth Partners | $500m | $60m | Closing
Sample Clinic Software | Mock Ridge Capital | EUR 1.15bn | €45m | IC
Trial Car Wash | Demo Summit Partners | $310m | up to $25m | Screening
`,
      ),
    );
    expect(rowLines(reading)).toEqual([
      '2 deal: name Trial Birch Holdings A2, sponsor Example Growth Partners B2, targetCommitment 60000000.00 D2, stage deal_stage.closing E2, currency USD',
      '3 deal: name Sample Clinic Software A3, sponsor Mock Ridge Capital B3, targetCommitment 45000000.00 D3, stage deal_stage.ic E3, currency EUR',
      '4 deal: name Trial Car Wash A4, sponsor Demo Summit Partners B4, targetCommitment none D4, stage deal_stage.screening E4',
    ]);
    expect(saidLines(reading.rows[2] ?? { findings: [] })).toEqual([
      'warning D4: "up to $25m" is not an amount this can read. Put one number in the cell, or leave it empty.',
    ]);
  });

  it('takes an "Ask" or a "Hold" without a figure for no amount', () => {
    const { rows, said } = amountsOf(`
Deal | Sponsor | Ask | Hold | Available | Our interest
Trial Birch Holdings | Example Growth Partners | Send the Q3 model | No | Yes | 5%
Sample Clinic Software | Mock Ridge Capital | Call with the CFO | Yes | No | 7.5%`);
    expect(rows).toEqual(['2: none  null', '3: none  null']);
    expect(said).toEqual([
      'warning C1: Column C, "Ask", is not read: a deal has no place for it. It holds 2 cells.',
      'warning D1: Column D, "Hold", is not read: a deal has no place for it. It holds 2 cells.',
      'warning E1: Column E, "Available", is not read: a deal has no place for it. It holds 2 cells.',
      'note F1: Column F, "Our interest", is not read: it gives percentages, and the record keeps amounts.',
    ]);
  });

  it('makes no deals of a list of what companies are asked for', () => {
    const reading = readSheets(
      drawnSheet(
        'Requests',
        `
Company | Ask | Due
Trial Cedar Labs | Send the budget | Friday
Demo Lakeside Hotels | Confirm the board date | Monday
`,
      ),
    );
    expect(sheetOf(reading).kind).not.toBe('deal');
  });

  it.each([
    ['Deal | Sponsor | Target commitment ($m) | Stage', ''],
    ['Deal | Sponsor | Check size ($m) | Stage', ''],
    ['Deal | Sponsor | Our target ($m) | Stage', ''],
    ['Deal | Sponsor | Commitment ($m) | Stage', ''],
    ['Deal | Sponsor | Equity check ($m) | Stage', ''],
    ['Deal | Sponsor | Proposed investment ($m) | Stage', ''],
    ['Deal | Sponsor | Expected commitment ($m) | Stage', ''],
    ['Deal | Sponsor | Amount ($m) | Stage', 'loose'],
    ['Deal | Sponsor | Allocation ($m) | Stage', 'loose'],
    ['Deal | Sponsor | Size ($m) | Stage', 'loose'],
  ])('leaves a plain pipeline as it is: %s', (headings, how) => {
    const { rows, said } = amountsOf(`
${headings}
Trial Birch Holdings | Example Growth Partners | 25 | Closing
Sample Clinic Software | Mock Ridge Capital | 40 | IC`);
    expect(rows).toEqual(['2: 25000000.00 C2 USD', '3: 40000000.00 C3 USD']);
    expect(said).toHaveLength(how === 'loose' ? 1 : 0);
  });
});
