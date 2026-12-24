import { describe, expect, it } from 'vitest';
import { D } from '@pb/calc';
import { MISSING } from '../../lib/format.js';
import {
  besideWords,
  inMillions,
  investedAndPromised,
  leftWords,
  linesOf,
  missingFor,
  periodWords,
  reserveWords,
  unplacedWords,
} from './capital-left.js';
import type { LeftLine } from './capital-left.js';
import { LEFT, OPEN_ROW, leftDetail, leftInvestment, leftRow } from './capital-left-fixtures.js';

/*
 * The words and lines of what a vehicle has left to invest (docs/08 rule 27.4): every figure is
 * one of the API's, each line opens to what it is made of, and what is missing is named.
 */

const lineOf = (key: LeftLine['key'], of = leftDetail()): LeftLine =>
  linesOf(of).find((line) => line.key === key)!;
const partsOf = (key: LeftLine['key'], of = leftDetail()): string[] =>
  lineOf(key, of).parts.map(({ name, note, amount }) => `${name} | ${note} | ${amount}`);

describe('the lines from what its clients committed to what is left', () => {
  it('come off what its clients committed, one by one, each with how many things it is made of', () => {
    expect(linesOf(leftDetail()).map(({ label, note, amount }) => [label, note, amount])).toEqual([
      ['Committed by its clients', '2 clients', '$200.0M'],
      ['Paid in', '3 investments and 1 commitment', '-$38.0M'],
      // It would round to nothing in millions, and it is not nothing.
      ['Fees and expenses', '1 investment', '-$20,000'],
      ['Came back and may be called again', '1 investment', '+$2.0M'],
      ['Still to be paid', '1 investment and 1 commitment', '-$9.5M'],
      ['Committed, and payments not on record', '1 investment, counted whole', '-$15.0M'],
      ['Deals agreed and not closed', '1 deal', '-$8.0M'],
      ['Reserve', 'Since Jan 1, 2025: Follow-on for Trial Cedar Holdings', '-$5.0M'],
    ]);
  });

  it('come to the figure of the API, as the made-up vehicle does by hand', () => {
    const { committed, taken, left } = leftRow();
    expect(D(committed!).minus(taken!).toString()).toBe(left);
  });

  it('leave out those most vehicles have nothing on, and say so of the others', () => {
    const bare = leftDetail({
      paidIn: '0',
      fees: '0',
      cameBack: '0',
      promised: '0',
      countedWhole: '0',
      deals: '0',
      reserve: null,
      investments: [],
      commitments: [],
      agreedDeals: [],
      reserves: [],
    });
    expect(linesOf(bare).map(({ label, note, amount }) => [label, note, amount])).toEqual([
      ['Committed by its clients', '2 clients', '$200.0M'],
      ['Paid in', 'Nothing yet', '$0.0M'],
      ['Still to be paid', 'Nothing is open', '$0.0M'],
      ['Deals agreed and not closed', 'None', '$0.0M'],
      ['Reserve', 'None on record', MISSING],
    ]);
    expect(linesOf(bare).flatMap(({ key, parts }) => (parts.length > 0 ? [key] : []))).toEqual([
      'committed',
    ]);
  });

  it('open to what they are made of, the most first, each in full and with where it is shown', () => {
    expect(partsOf('committed')).toEqual([
      'Example Pension Plan | 60.0% of it, committed on Sep 30, 2022 | $120,000,000',
      'Sample Insurance Company | 40.0% of it, committed on Sep 30, 2022 | $80,000,000',
      'Trial Endowment | Its share is not on record, committed on Sep 30, 2025, so not counted yet | $40,000,000',
    ]);
    expect(partsOf('paidIn')).toEqual([
      'Example Growth Partners IV | Commitment of $25.0M | $18,000,000',
      'Trial Cedar Holdings | SB-001 | $10,000,000',
      'Trial Moss Bakery | SB-004, sold | $6,000,000',
      'Trial Oak Diagnostics | SB-003, from a stated total | $4,000,000',
    ]);
    expect(partsOf('fees')).toEqual(['Trial Moss Bakery | SB-004 | $20,000']);
    expect(partsOf('cameBack')).toEqual(['Trial Moss Bakery | SB-004, sold | $2,000,000']);
    expect(partsOf('promised')).toEqual([
      'Example Growth Partners IV | Of $25.0M committed | $7,000,000',
      'Trial Cedar Holdings | Called and not paid yet | $2,500,000',
    ]);
    expect(partsOf('countedWhole')).toEqual([
      'Trial Fern Logistics | What the vehicle got of its deal | $15,000,000',
    ]);
    expect(partsOf('deals')).toEqual([
      'Project Trial Alder | Approved, what was asked for | $8,000,000',
    ]);
    expect(partsOf('reserve')).toEqual([
      'From Jan 1, 2025 | Follow-on for Trial Cedar Holdings | $5,000,000',
      'From Jun 30, 2024 | Costs, replaced since | $4,000,000',
    ]);
    expect(lineOf('paidIn').parts.map(({ path }) => path)).toEqual([
      '/capital-activity/commitments',
      `/portfolio/${LEFT.cedar}`,
      `/portfolio/${LEFT.moss}`,
      `/portfolio/${LEFT.oak}`,
    ]);
    expect(lineOf('committed').parts[0]!.path).toBe(`/reporting/clients/${LEFT.clientOne}`);
    expect(lineOf('deals').parts[0]!.path).toBe(`/pipeline/${LEFT.deal}`);
  });

  it('say why something is still to be paid: called, committed, stated to be open, or given back', () => {
    const why = (over: Parameters<typeof leftInvestment>[0]): string =>
      partsOf('promised', leftDetail({ commitments: [], investments: [leftInvestment(over)] }))[0]!;
    // 9M of 15M is paid: 6M are the rest of it.
    const rest = { paidIn: '9000000', committed: '15000000', called: '0', promised: '6000000' };
    expect(why(rest)).toContain('The rest of the $15.0M the vehicle got of its deal');
    expect(why({ ...rest, committedBy: 'stated' })).toContain(
      'The rest of the $15.0M committed to it',
    );
    // Its schedule says that less than the rest may still be called.
    expect(why({ ...rest, committedBy: 'stated', open: '4000000', promised: '4000000' })).toContain(
      'What may still be called, as its last schedule says',
    );
    // 2M of the 10M came back, and may be called for it again.
    expect(
      why({ cameBack: '2000000', committed: '8000000', called: '0', promised: '2000000' }),
    ).toContain('Came back and may be called again');
    const commitment = leftDetail().commitments[0]!;
    expect(
      partsOf(
        'promised',
        leftDetail({
          investments: [],
          commitments: [{ ...commitment, cameBack: '2000000', promised: '9000000' }],
        }),
      )[0]!,
    ).toContain('Of $25.0M committed, with what came back and may be called again');
  });

  it('say with what each counts whose payments are not on record', () => {
    const unpaid = { knownBy: null, paidIn: null, called: '0', committedBy: 'stated' } as const;
    const commitment = leftDetail().commitments[0]!;
    const whole = leftDetail({
      investments: [
        leftInvestment({
          ...unpaid,
          committed: '12000000',
          promised: '12000000',
          takes: '12000000',
        }),
        leftInvestment({
          ...unpaid,
          id: LEFT.oak,
          investmentNumber: 'SB-003',
          companyName: 'Trial Oak Diagnostics',
          committed: '10000000',
          atCost: '10350000',
          promised: '10350000',
          takes: '10350000',
        }),
        leftInvestment({
          ...unpaid,
          id: LEFT.moss,
          companyName: 'Trial Moss Bakery',
          committed: '5000000',
          atCost: '5000000',
          called: '1000000',
          promised: '6000000',
          takes: '6000000',
        }),
      ],
      commitments: [{ ...commitment, knownBy: null, paidIn: null, promised: '25000000' }],
      countedWhole: '53350000',
    });
    expect(lineOf('countedWhole', whole)).toMatchObject({
      note: '3 investments and 1 commitment, counted whole',
      amount: '-$53.4M',
    });
    expect(partsOf('countedWhole', whole)).toEqual([
      'Example Growth Partners IV | What was committed to it | $25,000,000',
      'Trial Cedar Holdings | What was committed to it | $12,000,000',
      'Trial Oak Diagnostics | Its cost, more than the $10.0M committed to it | $10,350,000',
      'Trial Moss Bakery | Its cost and what was called since, more than the $5.0M committed to it | $6,000,000',
    ]);
    // They are in no other line.
    expect(lineOf('paidIn', whole).parts).toEqual([]);
    expect(lineOf('promised', whole).parts).toEqual([]);
  });

  it('show first what nobody knows the payments of', () => {
    const open = leftDetail({
      ...OPEN_ROW,
      clients: [],
      investments: [
        leftInvestment(),
        leftInvestment({
          id: LEFT.oak,
          investmentNumber: 'SB-003',
          companyName: 'Trial Oak Diagnostics',
          knownBy: null,
          paidIn: null,
          committed: null,
          committedBy: null,
          called: '0',
          promised: '0',
          takes: null,
        }),
        leftInvestment({
          id: LEFT.moss,
          investmentNumber: 'SB-004',
          companyName: 'Trial Moss Bakery',
          isSold: true,
          knownBy: null,
          paidIn: null,
          called: '0',
          promised: '0',
          takes: null,
        }),
      ],
      commitments: [],
    });
    expect(lineOf('committed', open)).toMatchObject({
      note: 'None on record',
      amount: MISSING,
      parts: [],
    });
    expect(lineOf('paidIn', open)).toMatchObject({ note: '3 investments', amount: MISSING });
    expect(partsOf('paidIn', open)).toEqual([
      `Trial Oak Diagnostics | SB-003, and neither what was paid for it nor what was committed to it is on record | ${MISSING}`,
      `Trial Moss Bakery | SB-004, sold, and what was paid for it is not on record | ${MISSING}`,
      'Trial Cedar Holdings | SB-001 | $10,000,000',
    ]);
  });
});

describe('the figures at the top', () => {
  it('say what is left, and of what', () => {
    expect(leftWords(leftRow())).toEqual({
      value: '$126.5M',
      hint: '63.2% of what its clients committed',
    });
    // Below zero it is marked, for somebody has to do something about it.
    expect(leftWords(leftRow({ left: '-118427000', leftShare: '-0.592135' }))).toEqual({
      value: '-$118.4M',
      hint: 'More is taken than its clients committed',
      tone: 'bad',
    });
    expect(leftWords(leftRow(OPEN_ROW))).toEqual({
      value: MISSING,
      hint: 'What is missing stands below',
    });
  });

  it('keep the reserve apart from what is invested and promised', () => {
    expect(investedAndPromised(leftRow())).toBe('68520000');
    expect(investedAndPromised(leftRow({ reserve: null, taken: '68520000' }))).toBe('68520000');
    expect(investedAndPromised(leftRow(OPEN_ROW))).toBeNull();
    const { reserves } = leftDetail();
    expect(reserveWords(leftRow(), reserves)).toEqual({
      value: '$5.0M',
      hint: 'Kept since Jan 1, 2025',
    });
    expect(reserveWords(leftRow({ reserve: null }), [])).toEqual({
      value: MISSING,
      hint: 'None on record: what is left is before one',
    });
    // Nothing kept back is a figure somebody gave.
    expect(reserveWords(leftRow({ reserve: '0' }), reserves).value).toBe('$0.0M');
  });

  it('say until when it invests in something new', () => {
    expect(periodWords('2027-12-31', '2025-06-30')).toMatchObject({
      value: 'Dec 31, 2027',
      hasEnded: false,
    });
    // Its last day is one it still invests on.
    expect(periodWords('2025-06-30', '2025-06-30').hasEnded).toBe(false);
    expect(periodWords('2025-06-29', '2025-06-30')).toMatchObject({
      hint: 'It has ended: nothing new is invested',
      hasEnded: true,
    });
    expect(periodWords(null, '2025-06-30')).toMatchObject({ value: MISSING, hasEnded: false });
  });
});

describe('what is missing for a figure', () => {
  it('is named, each in a sentence', () => {
    expect(missingFor(leftRow())).toEqual([]);
    expect(missingFor(leftRow(OPEN_ROW))).toEqual([
      'What its clients committed is not on record.',
      'What was paid for 1 of its holdings is not on record.',
    ]);
    expect(missingFor(leftRow({ clientsMissing: 'not_whole', shares: '0.6' }))).toEqual([
      'The clients on record hold 60.0% of it: what the others committed is not on record.',
    ]);
    expect(missingFor(leftRow({ clientsMissing: 'not_whole', shares: '1.2' }))).toEqual([
      'The shares of its clients come to 120.0%, more than the whole: one of them is not right.',
    ]);
  });

  it('is not what is left out on purpose, and that is said too', () => {
    expect(besideWords(leftDetail())).toBeNull();
    expect(
      besideWords(
        leftDetail({
          outside: [
            {
              id: LEFT.clientCommitment,
              fund: { id: LEFT.fund, name: 'Sample Harvest Fund II' },
              amount: '10000000.00',
              client: { id: LEFT.clientOne, name: 'Example Pension Plan' },
            },
          ],
        }),
      ),
    ).toBe(
      "Not counted, for it is one client's own and not paid from what they committed together: $10.0M to Sample Harvest Fund II for Example Pension Plan.",
    );
    expect(unplacedWords([])).toBeNull();
    expect(unplacedWords([{ name: 'Project Trial Alder', stage: 'Approved' }])).toBe(
      'Project Trial Alder (approved) is agreed and names no vehicle yet, so it is in no figure here.',
    );
    expect(
      unplacedWords([
        { name: 'Project Trial Alder', stage: 'Approved' },
        { name: 'Project Trial Elm', stage: 'Closing' },
      ]),
    ).toBe(
      'Project Trial Alder (approved) and Project Trial Elm (closing) are agreed and name no vehicle yet, so they are in no figure here.',
    );
  });

  it('shows amounts in the currency of the vehicle', () => {
    expect(inMillions('5000000', 'EUR')).toBe('EUR 5.0M');
    expect(inMillions('20000', 'EUR')).toBe('EUR 20,000');
    expect(inMillions(null, 'USD')).toBe(MISSING);
  });
});
