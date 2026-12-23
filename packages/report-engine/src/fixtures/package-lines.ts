import type { StatedTotals } from '@pb/calc';
import type { PositionRecord } from '../snapshot.js';

/*
 * The lines of a client package worked by hand (docs/08 section 7): a position after its sale, one
 * known by the totals others state, and one whose payments are not on record. Amounts are in
 * dollars, and in millions in the comments. Every line reads begin + paid in - received + gain or
 * loss = end, and the lines of one position, quarter after quarter, hold each payment once.
 */

/**
 * A line as the hand works it out: begin NAV, paid in, received, gain or loss, end NAV, then the
 * quarter the mark behind the end is for and the date it carries.
 */
export type LineByHand = readonly [
  beginNav: string | null,
  contributions: string | null,
  distributions: string | null,
  gainLoss: string | null,
  endNav: string | null,
  endNavPeriodEnd: string | null,
  endNavMarkDate: string | null,
];

export interface PackageCase {
  name: string;
  position: PositionRecord;
  /** Its packages, one after the other. */
  packages: readonly {
    periodEnd: string;
    asOf: string;
    /** Null where the package has no line for the position. */
    line: LineByHand | null;
    /** The rules that stop the package; none when left out. */
    failed?: readonly string[];
  }[];
}

const position = (over: Partial<PositionRecord>): PositionRecord => ({
  ref: 'INV-S',
  vehicleRef: 'VEH-1',
  entryDate: '2021-03-31',
  entryDateKnown: true,
  exitDate: null,
  marks: [],
  flows: [],
  statements: [],
  ...over,
});
const paid = (date: string, amount: string): PositionRecord['flows'][number] => ({
  date,
  kind: 'contribution',
  amount: `-${amount}`,
});
const received = (date: string, amount: string): PositionRecord['flows'][number] => ({
  date,
  kind: 'distribution',
  amount,
});
const mark = (periodEnd: string, nav: string): PositionRecord['marks'][number] => ({
  periodEnd,
  nav,
});
const totals = (
  asOf: string,
  paidIn: string,
  distributions: string | null,
  inPeriod?: readonly [periodStart: string, contributions: string, distributions: string],
): StatedTotals => ({
  asOf,
  source: 'schedule',
  paidIn,
  cost: null,
  distributions,
  recallable: null,
  unfunded: null,
  periodStart: inPeriod?.[0] ?? null,
  contributionsInPeriod: inPeriod?.[1] ?? null,
  distributionsInPeriod: inPeriod?.[2] ?? null,
});

const SEPTEMBER = { periodEnd: '2023-09-30', asOf: '2023-11-15' };
const DECEMBER = { periodEnd: '2023-12-31', asOf: '2024-02-15' };
const MARCH = { periodEnd: '2024-03-31', asOf: '2024-05-15' };
const JUNE = { periodEnd: '2024-06-30', asOf: '2024-08-14' };

/** 10.0 paid in, worth 14.0 at the end of June and sold on September the 28th. */
const sold = (over: Partial<PositionRecord> = {}): PositionRecord =>
  position({
    exitDate: '2023-09-28',
    marks: [mark('2023-06-30', '14000000')],
    flows: [paid('2021-03-31', '10000000')],
    ...over,
  });
const PAID_FOR = [paid('2021-03-31', '10000000'), received('2023-10-10', '14400000')];
/** The last value stands at the end of September, carried from June: 14.0 + 0 - 0 + 0 = 14.0. */
const STANDS: LineByHand = ['14000000', '0', '0', '0', '14000000', '2023-06-30', '2023-06-30'];

export const AFTER_A_SALE: readonly PackageCase[] = [
  {
    name: 'the price is owed at the end of the quarter, valued then, and comes in the next one',
    position: sold({
      marks: [mark('2023-06-30', '14000000'), mark('2023-09-30', '14400000')],
      flows: PAID_FOR,
    }),
    packages: [
      {
        ...SEPTEMBER,
        // 14.0 + 0 - 0 + 0.4 = 14.4
        line: ['14000000', '0', '0', '400000', '14400000', '2023-09-30', '2023-09-30'],
      },
      {
        ...DECEMBER,
        // 14.4 + 0 - 14.4 + 0 = 0
        line: ['14400000', '0', '14400000', '0', '0', '2023-12-31', null],
      },
      { ...MARCH, line: null },
    ],
  },
  {
    name: 'nobody valued it at the end of the quarter: the gain comes with the money',
    position: sold({ flows: PAID_FOR }),
    packages: [
      { ...SEPTEMBER, line: STANDS },
      {
        ...DECEMBER,
        // 14.0 + 0 - 14.4 + 0.4 = 0: over both quarters the same 0.4 as above.
        line: ['14000000', '0', '14400000', '400000', '0', '2023-12-31', null],
      },
      { ...MARCH, line: null },
    ],
  },
  {
    name: 'a part is held back, valued once and released two quarters later',
    position: sold({
      marks: [mark('2023-06-30', '14000000'), mark('2023-09-30', '1400000')],
      flows: [
        paid('2021-03-31', '10000000'),
        received('2023-09-28', '13000000'),
        received('2024-02-20', '1500000'),
      ],
    }),
    packages: [
      {
        ...SEPTEMBER,
        // 14.0 + 0 - 13.0 + 0.4 = 1.4
        line: ['14000000', '0', '13000000', '400000', '1400000', '2023-09-30', '2023-09-30'],
      },
      {
        ...DECEMBER,
        // No new value: carried, and said to be. 1.4 + 0 - 0 + 0 = 1.4
        line: ['1400000', '0', '0', '0', '1400000', '2023-09-30', '2023-09-30'],
      },
      {
        ...MARCH,
        // 1.4 + 0 - 1.5 + 0.1 = 0
        line: ['1400000', '0', '1500000', '100000', '0', '2024-03-31', null],
      },
      { ...JUNE, line: null },
    ],
  },
  {
    name: 'a part is held back and nobody values it: it is a gain of the quarter it comes in',
    position: sold({
      flows: [
        paid('2021-03-31', '10000000'),
        received('2023-09-28', '13000000'),
        received('2024-02-20', '1500000'),
      ],
    }),
    packages: [
      {
        ...SEPTEMBER,
        // 14.0 + 0 - 13.0 - 1.0 = 0
        line: ['14000000', '0', '13000000', '-1000000', '0', '2023-09-30', null],
      },
      { ...DECEMBER, line: null },
      {
        ...MARCH,
        // 0 + 0 - 1.5 + 1.5 = 0
        line: ['0', '0', '1500000', '1500000', '0', '2024-03-31', null],
      },
      { ...JUNE, line: null },
    ],
  },
  {
    name: 'valued on the day of the sale and paid the day after: nothing is owed at the quarter end',
    position: sold({
      marks: [mark('2023-06-30', '14000000'), mark('2023-09-28', '14400000')],
      flows: [paid('2021-03-31', '10000000'), received('2023-09-29', '14400000')],
    }),
    packages: [
      {
        ...SEPTEMBER,
        // 14.0 + 0 - 14.4 + 0.4 = 0
        line: ['14000000', '0', '14400000', '400000', '0', '2023-09-30', null],
      },
      { ...DECEMBER, line: null },
    ],
  },
  {
    name: 'valued on the day of the sale at its price: the part held back is what is left of it',
    position: sold({
      marks: [mark('2023-06-30', '14000000'), mark('2023-09-28', '14400000')],
      flows: [
        paid('2021-03-31', '10000000'),
        received('2023-09-28', '13000000'),
        received('2024-02-20', '1500000'),
      ],
    }),
    packages: [
      {
        ...SEPTEMBER,
        // 14.0 + 0 - 13.0 + 0.4 = 1.4
        line: ['14000000', '0', '13000000', '400000', '1400000', '2023-09-30', '2023-09-28'],
      },
      {
        ...DECEMBER,
        line: ['1400000', '0', '0', '0', '1400000', '2023-09-30', '2023-09-28'],
      },
      {
        ...MARCH,
        // 1.4 + 0 - 1.5 + 0.1 = 0
        line: ['1400000', '0', '1500000', '100000', '0', '2024-03-31', null],
      },
      { ...JUNE, line: null },
    ],
  },
  {
    name: 'what the sale brought is not on record: open once ninety days are over, never a loss',
    position: sold(),
    packages: [
      { ...SEPTEMBER, line: STANDS },
      {
        ...DECEMBER,
        line: ['14000000', '0', null, null, '0', '2023-12-31', null],
        failed: ['QA-RF-01', 'QA-SIGN-01'],
      },
      { ...MARCH, line: null },
    ],
  },
  {
    name: 'the last of a refund comes after a sale nobody recorded: no gain while the price is open',
    position: sold({
      statements: [totals('2024-03-31', '10000000', '500000', ['2024-01-01', '0', '500000'])],
    }),
    packages: [
      { ...SEPTEMBER, line: STANDS },
      {
        ...DECEMBER,
        line: ['14000000', '0', null, null, '0', '2023-12-31', null],
        failed: ['QA-RF-01', 'QA-SIGN-01'],
      },
      {
        ...MARCH,
        line: [null, '0', '500000', null, '0', '2024-03-31', null],
        failed: ['QA-QTD-01', 'QA-RF-01', 'QA-SIGN-01'],
      },
      { ...JUNE, line: null },
    ],
  },
  {
    name: 'more came in after a sale that was paid, and only a later total has it: open, not lost',
    position: sold({
      flows: [],
      statements: [
        totals('2023-06-30', '10000000', '0'),
        totals('2023-09-30', '10000000', '14400000'),
        totals('2024-03-31', '10000000', '15300000'),
      ],
    }),
    packages: [
      {
        ...SEPTEMBER,
        // 14.0 + 0 - 14.4 + 0.4 = 0
        line: ['14000000', '0', '14400000', '400000', '0', '2023-09-30', null],
      },
      { ...DECEMBER, line: null },
      {
        ...MARCH,
        // 0.9 more than was known in December: in this quarter or in the one before it.
        line: ['0', '0', null, null, '0', '2024-03-31', null],
        failed: ['QA-RF-01', 'QA-SIGN-01'],
      },
      { ...JUNE, line: null },
    ],
  },
  {
    name: 'the same, once a total of the start of the quarter says that it came in this one',
    position: sold({
      flows: [],
      statements: [
        totals('2023-06-30', '10000000', '0'),
        totals('2023-09-30', '10000000', '14400000'),
        totals('2023-12-31', '10000000', '14400000'),
        totals('2024-03-31', '10000000', '15300000'),
      ],
    }),
    packages: [
      { ...DECEMBER, line: null },
      {
        ...MARCH,
        // 0 + 0 - 0.9 + 0.9 = 0
        line: ['0', '0', '900000', '900000', '0', '2024-03-31', null],
      },
      { ...JUNE, line: null },
    ],
  },
  {
    name: 'more is stated than the payments on record of a sale that was paid: open as well',
    position: sold({ flows: PAID_FOR, statements: [totals('2024-03-31', '10000000', '15300000')] }),
    packages: [
      { ...SEPTEMBER, line: STANDS },
      {
        ...DECEMBER,
        line: ['14000000', '0', '14400000', '400000', '0', '2023-12-31', null],
      },
      {
        ...MARCH,
        line: ['0', '0', null, null, '0', '2024-03-31', null],
        failed: ['QA-RF-01', 'QA-SIGN-01'],
      },
      { ...JUNE, line: null },
    ],
  },
  {
    name: 'a book that opens years after a sale does not say that it was paid just now',
    position: sold({
      flows: [],
      statements: [totals('2024-03-31', '10000000', '14400000')],
    }),
    packages: [
      { ...MARCH, line: null },
      { ...JUNE, line: null },
    ],
  },
  {
    name: 'a value of zero says that nothing was received, and then it is a loss',
    position: sold({ marks: [mark('2023-06-30', '14000000'), mark('2023-12-31', '0')] }),
    packages: [
      { ...SEPTEMBER, line: STANDS },
      {
        ...DECEMBER,
        // 14.0 + 0 - 0 - 14.0 = 0
        line: ['14000000', '0', '0', '-14000000', '0', '2023-12-31', null],
      },
      { ...MARCH, line: null },
    ],
  },
  {
    name: 'a statement of the quarter gives what the sale brought in it',
    position: sold({
      flows: [],
      statements: [
        totals('2023-06-30', '10000000', '0'),
        totals('2023-12-31', '10000000', '14400000', ['2023-10-01', '0', '14400000']),
      ],
    }),
    packages: [
      { ...SEPTEMBER, line: STANDS },
      {
        ...DECEMBER,
        line: ['14000000', '0', '14400000', '400000', '0', '2023-12-31', null],
      },
      { ...MARCH, line: null },
    ],
  },
];

/** Worth 25.0 at the end of March and 28.0 at the end of June. */
const byTotals = (over: Partial<PositionRecord>): PositionRecord =>
  position({
    marks: [mark('2025-03-31', '25000000'), mark('2025-06-30', '28000000')],
    ...over,
  });
const QUARTER = { periodEnd: '2025-06-30', asOf: '2025-08-09' };
/** 25.0 + 2.0 - 0.5 + 1.5 = 28.0 */
const MOVED: LineByHand = [
  '25000000',
  '2000000',
  '500000',
  '1500000',
  '28000000',
  '2025-06-30',
  '2025-06-30',
];
const UNKNOWN: LineByHand = ['25000000', null, null, null, '28000000', '2025-06-30', '2025-06-30'];
const STOPPED = ['QA-RF-01', 'QA-SIGN-01'];

export const KNOWN_BY_TOTALS: readonly PackageCase[] = [
  {
    name: 'the totals of both quarter ends say what moved between them',
    position: byTotals({
      statements: [
        totals('2025-03-31', '20000000', '1000000'),
        totals('2025-06-30', '22000000', '1500000'),
      ],
    }),
    packages: [{ ...QUARTER, line: MOVED }],
  },
  {
    name: 'one statement that gives its own quarter is enough',
    position: byTotals({
      statements: [
        totals('2025-06-30', '22000000', '1500000', ['2025-04-01', '2000000', '500000']),
      ],
    }),
    packages: [{ ...QUARTER, line: MOVED }],
  },
  {
    name: 'one statement of the end of the quarter does not say what moved in it',
    position: byTotals({ statements: [totals('2025-06-30', '22000000', '1500000')] }),
    packages: [{ ...QUARTER, line: UNKNOWN, failed: STOPPED }],
  },
  {
    name: 'a book that opens with its totals, and no word on the entry: not entered in that quarter',
    position: byTotals({
      entryDate: '2025-03-31',
      entryDateKnown: false,
      statements: [
        totals('2025-03-31', '20000000', '1000000'),
        totals('2025-06-30', '22000000', '1500000'),
      ],
    }),
    packages: [
      {
        periodEnd: '2025-03-31',
        asOf: '2025-05-15',
        // Not 0 + 20.0 - 1.0 + 6.0 = 25.0: nobody says that this is what one quarter brought.
        line: [null, null, null, null, '25000000', '2025-03-31', '2025-03-31'],
        failed: ['QA-QTD-01', ...STOPPED],
      },
      { ...QUARTER, line: MOVED },
    ],
  },
  {
    name: 'totals that leave out what was received leave the gain open',
    position: byTotals({
      statements: [totals('2025-03-31', '20000000', null), totals('2025-06-30', '22000000', null)],
    }),
    packages: [
      {
        ...QUARTER,
        line: ['25000000', '2000000', null, null, '28000000', '2025-06-30', '2025-06-30'],
        failed: STOPPED,
      },
    ],
  },
  {
    name: 'a call on record is not the whole quarter while the payments before it are missing',
    position: byTotals({ flows: [paid('2025-05-10', '2000000')] }),
    packages: [{ ...QUARTER, line: UNKNOWN, failed: STOPPED }],
  },
  {
    name: 'entered in the quarter: everything stated by its end was paid in it',
    position: byTotals({
      entryDate: '2025-04-15',
      marks: [mark('2025-06-30', '23000000')],
      statements: [totals('2025-06-30', '22000000', '0')],
    }),
    packages: [
      {
        ...QUARTER,
        // 0 + 22.0 - 0 + 1.0 = 23.0
        line: [null, '22000000', '0', '1000000', '23000000', '2025-06-30', '2025-06-30'],
      },
    ],
  },
  {
    name: 'entered in the quarter and paid for just before it: no earlier line holds the payment',
    position: byTotals({
      entryDate: '2025-04-02',
      marks: [mark('2025-06-30', '23000000')],
      flows: [paid('2025-03-28', '22000000')],
    }),
    packages: [
      {
        ...QUARTER,
        line: [null, '22000000', '0', '1000000', '23000000', '2025-06-30', '2025-06-30'],
      },
    ],
  },
];
