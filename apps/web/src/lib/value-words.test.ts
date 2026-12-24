import { describe, expect, it } from 'vitest';
import type { PoolCoverage, ReportedValue, StatedPayments } from '@pb/contracts';
import {
  coverageNotes,
  irrBasis,
  leftOutNote,
  NAV_BASIS,
  navBasis,
  noMoicReason,
  openReasons,
  openTotals,
  owedOn,
  paidInBasis,
  paymentsBasis,
  POOLED_IRR_BASIS,
  pooledNavWords,
  saleBasis,
  salesAmong,
  stillOwed,
  valueBasis,
} from './value-words.js';

const reported = (overrides: Partial<ReportedValue> = {}): ReportedValue => ({
  amount: '26886145.89',
  date: '2025-03-31',
  countedFrom: '2025-03-31',
  paidInSince: '0',
  receivedSince: '0',
  usedUp: false,
  ...overrides,
});

describe('the line under a value (docs/08 section 2, "Value on a date")', () => {
  it('names the date of the Locked valuation while no cash has moved since', () => {
    expect(valueBasis(reported())).toBe('Locked Mar 31, 2025');
  });

  it('says what was Locked and what was added or taken off since', () => {
    expect(valueBasis(reported({ receivedSince: '3000000' }))).toBe(
      '$26.9M Locked Mar 31, 2025, less $3.0M received since',
    );
    expect(valueBasis(reported({ paidInSince: '1250000' }))).toBe(
      '$26.9M Locked Mar 31, 2025, plus $1.3M paid in since',
    );
    expect(valueBasis(reported({ paidInSince: '1250000', receivedSince: '3000000' }))).toBe(
      '$26.9M Locked Mar 31, 2025, plus $1.3M paid in and less $3.0M received since',
    );
  });

  it('leaves out an amount the page would show as nothing', () => {
    expect(valueBasis(reported({ receivedSince: '40000' }))).toBe('Locked Mar 31, 2025');
    expect(valueBasis(reported({ paidInSince: '40000', receivedSince: '3000000' }))).toBe(
      '$26.9M Locked Mar 31, 2025, less $3.0M received since',
    );
  });

  it('says why nothing is left of a value the cash used up', () => {
    expect(valueBasis(reported({ receivedSince: '30000000', usedUp: true }))).toBe(
      'No value left: $30.0M received since the $26.9M Locked Mar 31, 2025',
    );
  });

  it('says when no valuation is Locked', () => {
    expect(valueBasis(null)).toBe('No Locked valuation');
  });
});

/** A position sold on a day, paid for and with nothing still owed. */
const sold = {
  isActive: false,
  exitDate: '2023-09-28',
  nav: '0' as string | null,
  reported: null as ReportedValue | null,
  payments: 'dated' as const,
  invested: '10000000' as string | null,
};
const held = { ...sold, isActive: true, exitDate: null };

describe('what a position of a list says of its NAV', () => {
  it('says what a held position rests on, and that nothing is Locked when it has no value', () => {
    expect(navBasis({ ...held, nav: '26886145.89', reported: reported() })).toBe(
      'Locked Mar 31, 2025',
    );
    expect(navBasis({ ...held, nav: null })).toBe('No Locked valuation');
  });

  it('says nothing of a sale that is settled, or of a value that came without its mark', () => {
    expect(navBasis(sold)).toBeNull();
    expect(navBasis({ ...held, nav: '26886145.89' })).toBeNull();
  });

  it('says what a sale still owes, and what is missing of it', () => {
    const owed = {
      ...sold,
      nav: '1400000.00',
      reported: reported({ amount: '1400000.00', date: '2023-12-31' }),
    };
    expect(navBasis(owed)).toBe(saleBasis(owed));
    expect(navBasis({ ...sold, nav: null })).toBe(saleBasis({ ...sold, nav: null }));
    const missing = { ...sold, payments: 'missing' as const };
    expect(navBasis(missing)).toBe(saleBasis(missing));
  });
});

describe('what is owed for one sale', () => {
  it('is what the position is worth, and nothing once it is settled', () => {
    expect(owedOn({ ...sold, nav: '1400000.00' })).toBe('1400000.00');
    expect(owedOn(sold)).toBe('0');
  });

  it('is not known while nobody says what came of the sale, or what it is worth', () => {
    expect(owedOn({ ...sold, payments: 'missing' })).toBeNull();
    expect(owedOn({ ...sold, nav: null })).toBeNull();
  });
});

describe('what a NAV says of the sales among the positions listed beside it', () => {
  const position = (isActive: boolean, nav: string | null) => ({ isActive, nav });

  it('adds up what the sales still owe, whatever the positions held are worth', () => {
    const sales = [position(false, '1000000.40'), position(false, '399999.60')];
    expect(salesAmong([position(true, '8746412.16'), ...sales])).toBe('$1.4M still owed on sales');
    expect(salesAmong([position(true, null), ...sales])).toBe('$1.4M still owed on sales');
  });

  it('says nothing when no sale owes anything', () => {
    expect(salesAmong([position(true, '8746412.16'), position(false, '0')])).toBeNull();
    expect(salesAmong([position(true, null)])).toBeNull();
    expect(salesAmong([])).toBeNull();
  });

  it('names the sale with no value that leaves the NAV open', () => {
    expect(salesAmong([position(true, '8746412.16'), position(false, null)])).toBe(
      'a sale with no value on record yet',
    );
  });

  it('gives the basis of the NAV, or what the sales add with the basis under the pointer', () => {
    expect(pooledNavWords(null)).toEqual({ hint: NAV_BASIS });
    expect(pooledNavWords('$1.4M still owed on sales')).toEqual({
      hint: 'Includes $1.4M still owed on sales',
      title: NAV_BASIS,
    });
  });
});

describe('what the value of a sold position is (docs/08 section 2, "After a sale")', () => {
  const owed = (overrides: Partial<ReportedValue> = {}) =>
    reported({
      amount: '1400000.00',
      date: '2023-12-31',
      countedFrom: '2023-12-31',
      ...overrides,
    });

  it('says what is still owed, and when it was valued', () => {
    expect(saleBasis({ ...sold, nav: '1400000.00', reported: owed() })).toBe(
      'Sold on Sep 28, 2023. $1,400,000 is still owed, valued on Dec 31, 2023.',
    );
  });

  it('says what moved since that value, so the two amounts add up', () => {
    expect(
      saleBasis({ ...sold, nav: '900000', reported: owed({ receivedSince: '500000.00' }) }),
    ).toBe(
      'Sold on Sep 28, 2023. $900,000 is still owed: $1,400,000 valued on Dec 31, 2023, less $500,000 received since.',
    );
    expect(
      saleBasis({
        ...sold,
        nav: '950000',
        reported: owed({ paidInSince: '50000', receivedSince: '500000.00' }),
      }),
    ).toBe(
      'Sold on Sep 28, 2023. $950,000 is still owed: $1,400,000 valued on Dec 31, 2023, plus $50,000 paid in and less $500,000 received since.',
    );
  });

  it('says that the last value from before the sale stands until the money is on record', () => {
    expect(
      saleBasis({
        ...sold,
        nav: '14000000',
        reported: owed({ amount: '14000000', date: '2023-06-30', countedFrom: '2023-06-30' }),
      }),
    ).toBe('Sold on Sep 28, 2023. Its last value stands until the money is on record.');
  });

  it('says that what was received is missing, and what to add', () => {
    expect(saleBasis({ ...sold, payments: 'missing' })).toBe(
      'Sold on Sep 28, 2023. What was received is not on record: add the payment, or a value of zero if nothing was.',
    );
  });

  it('says that no value stands for a sale just made', () => {
    expect(saleBasis({ ...sold, nav: null })).toBe(
      'Sold on Sep 28, 2023. No value is on record: add the payment, or a value for what is still owed.',
    );
  });

  it('says when it was sold and no more once the sale is settled', () => {
    expect(saleBasis(sold)).toBe('Realized Sep 28, 2023');
    expect(saleBasis({ ...sold, reported: owed({ usedUp: true }) })).toBe('Realized Sep 28, 2023');
    // Payments that are missing for another reason are said where the payments are.
    expect(saleBasis({ ...sold, payments: 'missing', invested: null })).toBe(
      'Realized Sep 28, 2023',
    );
  });

  it('says what is owed on the sales of a set, and nothing when nothing is', () => {
    expect(stillOwed('1400000.00')).toBe('$1.4M still owed on sales');
    expect(stillOwed('0')).toBeNull();
    expect(stillOwed('40000')).toBeNull();
    expect(stillOwed(null)).toBeNull();
  });
});

describe('the line under a gross IRR (docs/08 section 2, "What the IRR runs over")', () => {
  it('names the date the value is counted from, the day the flows end', () => {
    expect(irrBasis(reported())).toBe('Position cash flows to Mar 31, 2025, XIRR');
    // A deal valued at closing and paid for days later: the value is counted from the payment.
    expect(irrBasis(reported({ countedFrom: '2025-04-08' }))).toBe(
      'Position cash flows to Apr 8, 2025, XIRR',
    );
  });

  it('names no date when every flow counts: realized, or a value the cash used up', () => {
    expect(irrBasis(null)).toBe('Position cash flows, XIRR');
    expect(irrBasis(reported({ receivedSince: '30000000', usedUp: true }))).toBe(
      'Position cash flows, XIRR',
    );
  });

  it('gives pooled figures one wording each', () => {
    expect(NAV_BASIS).toBe('Locked marks, with cash since');
    expect(POOLED_IRR_BASIS).toBe('Pooled cash flows to each Locked mark, XIRR');
  });
});

describe('where what was paid in is known from (docs/08 section 18)', () => {
  const stated: StatedPayments = {
    asOf: '2025-03-31',
    source: 'schedule',
    paidIn: '8000000',
    distributions: '0',
  };

  it('says nothing while every payment is on record, whatever a statement says beside it', () => {
    expect(paymentsBasis({ payments: 'dated', stated: null }, ['8000000', '0'])).toBeNull();
    expect(paymentsBasis({ payments: 'dated', stated }, ['8000000', '0'])).toBeNull();
  });

  it('names the date of the totals, and that payments since are added', () => {
    expect(paymentsBasis({ payments: 'stated', stated }, ['8000000', '0'])).toBe(
      'Stated for Mar 31, 2025',
    );
    for (const totals of [
      ['8500000', '0'],
      ['8000000', '250000'],
    ] as const)
      expect(paymentsBasis({ payments: 'stated', stated }, totals)).toBe(
        'Stated for Mar 31, 2025, with the payments since',
      );
  });

  it('says that payments are missing', () => {
    expect(paymentsBasis({ payments: 'missing', stated: null }, [null, null])).toBe(
      'Payments missing from the record',
    );
  });

  it('says that only what was received is missing when what was paid in is known', () => {
    expect(paymentsBasis({ payments: 'missing', stated: null }, ['10000000', null])).toBe(
      'What was received is not on record',
    );
  });

  it('says nothing of that beside what was paid in, which is right as it stands', () => {
    expect(paidInBasis({ payments: 'missing', stated: null }, ['10000000', null])).toBeNull();
    expect(paidInBasis({ payments: 'missing', stated: null }, [null, null])).toBe(
      'Payments missing from the record',
    );
    expect(paidInBasis({ payments: 'stated', stated }, ['8000000', '0'])).toBe(
      'Stated for Mar 31, 2025',
    );
  });
});

describe('why a position has no MOIC', () => {
  const held = {
    payments: 'dated' as const,
    invested: '8000000',
    distributions: '0',
    grossMoic: '1.2' as string | null,
  };

  it('says nothing beside a MOIC, or where the value is what is missing', () => {
    expect(noMoicReason(held)).toBeNull();
    expect(noMoicReason({ ...held, grossMoic: null })).toBeNull();
  });

  it('names payments that are missing, and what was received when nobody states it', () => {
    expect(
      noMoicReason({ payments: 'missing', invested: null, distributions: null, grossMoic: null }),
    ).toBe('Payments missing from the record');
    expect(
      noMoicReason({ ...held, payments: 'stated', distributions: null, grossMoic: null }),
    ).toBe('What was received is not on record');
    // A sale whose money is not on record: what was paid in is known all the same.
    expect(
      noMoicReason({ ...held, payments: 'missing', distributions: null, grossMoic: null }),
    ).toBe('What was received is not on record');
  });
});

describe('why each figure of a row is open', () => {
  const whole = {
    payments: 'dated',
    invested: '10000000',
    distributions: '0',
    nav: '12000000',
    grossMoic: '1.2',
    irrFlag: null,
  } as const;
  const nothing = {
    invested: undefined,
    distributions: undefined,
    nav: undefined,
    grossMoic: undefined,
    grossIrr: undefined,
  };

  it('says nothing over a figure that is there', () => {
    expect(openReasons(whole)).toEqual(nothing);
    expect(
      openTotals({ count: 40, coverage: null, invested: '1', nav: '1', irrFlag: null }),
    ).toEqual(nothing);
  });

  it('names what a position lacks, and for its multiple the first thing that keeps it from one', () => {
    const open = { ...whole, invested: null, distributions: null, grossMoic: null } as const;
    expect(openReasons({ ...open, payments: 'missing', irrFlag: 'payments_missing' })).toEqual({
      invested: 'Payments missing from the record',
      distributions: 'Payments missing from the record',
      nav: undefined,
      grossMoic: 'Payments missing from the record',
      grossIrr: 'Not calculable: payments are missing from the record',
    });
    // Nothing paid in yet is not a payment that is missing.
    expect(openReasons({ ...open, nav: null, irrFlag: 'no_valuation' })).toMatchObject({
      invested: 'No contribution on record',
      grossMoic: 'No contribution on record',
      nav: 'No Locked valuation',
    });
    expect(
      openReasons({ ...whole, payments: 'stated', distributions: null, grossMoic: null }),
    ).toMatchObject({
      invested: undefined,
      distributions: 'What was received is not on record',
      grossMoic: 'What was received is not on record',
    });
    expect(openReasons({ ...whole, nav: null, grossMoic: null }).grossMoic).toBe(
      'No Locked valuation',
    );
    expect(openReasons({ ...whole, invested: '0', grossMoic: null }).grossMoic).toBe(
      'Nothing was paid in',
    );
  });

  it('counts for a total only the positions that leave that figure open', () => {
    const coverage = {
      withoutValue: 2,
      withoutPayments: 1,
      withoutDistributions: 3,
      withoutDates: 5,
      multiplesOver: null,
      irrOver: null,
    };
    const pool = { coverage, invested: null, nav: null, irrFlag: 'no_valuation' } as const;
    expect(openTotals({ count: 40, ...pool })).toEqual({
      invested: 'Not calculable: 1 of 40 positions has payments missing from the record',
      distributions:
        'Not calculable: 1 of 40 positions has payments missing from the record and 3 have no figure for what was received',
      nav: 'Not calculable: 2 of 40 positions have no Locked valuation',
      grossMoic:
        'Not calculable: 2 of 40 positions have no Locked valuation, 1 has payments missing from the record and 3 have no figure for what was received',
      grossIrr: 'Not calculable: a position has no Locked valuation',
    });
    expect(openTotals({ count: 1, ...pool }).invested).toBe(
      'Not calculable: the one position has payments missing from the record',
    );
    // Signed, and nothing paid in yet: that is said, and not that a payment is missing.
    const signed = { ...coverage, withoutPayments: 0, withoutDistributions: 0 };
    const unpaid = 'Not calculable: 2 of 2 positions have no contribution on record';
    expect(openTotals({ count: 2, ...pool, coverage: signed })).toMatchObject({
      invested: unpaid,
      distributions: unpaid,
      nav: 'Not calculable: 2 of 2 positions have no Locked valuation',
      grossMoic:
        'Not calculable: 2 of 2 positions have no Locked valuation and 2 have no contribution on record',
    });
  });
});

describe('figures that wait for an exchange rate (docs/08 section 19)', () => {
  const ratesMissing = [{ currency: 'EUR', days: ['2022-06-30'] }];
  const noRate = 'No exchange rate for EUR on Jun 30, 2022';
  const whole = {
    payments: 'dated',
    invested: '12000000',
    distributions: '2100000',
    nav: '13200000',
    grossMoic: '1.275',
    irrFlag: null,
  } as const;

  it('says so of the figures that wait, and of the multiple and the return with them', () => {
    const received = {
      ...whole,
      distributions: null,
      grossMoic: null,
      irrFlag: 'rate_missing',
      converted: { from: 'EUR', open: ['received', 'irr'], ratesMissing },
    } as const;
    expect(
      openReasons({ ...received, converted: { ...received.converted, open: ['received', 'irr'] } }),
    ).toEqual({
      invested: undefined,
      distributions: noRate,
      nav: undefined,
      grossMoic: noRate,
      grossIrr: noRate,
    });
    expect(
      noMoicReason({
        ...received,
        converted: { from: 'EUR', open: ['received', 'irr'], ratesMissing },
      }),
    ).toBe(noRate);
  });

  it('says of a value that waits which rate, and not that no valuation is Locked', () => {
    const converted = { from: 'EUR', open: ['value' as const, 'irr' as const], ratesMissing };
    const p = { ...whole, nav: null, grossMoic: null, irrFlag: 'rate_missing' as const, converted };
    expect(openReasons(p)).toMatchObject({ nav: noRate, grossMoic: noRate, grossIrr: noRate });
    expect(navBasis({ ...held, nav: null, converted })).toBe(noRate);
    expect(saleBasis({ ...sold, nav: null, converted })).toBe(`Sold on Sep 28, 2023. ${noRate}.`);
  });

  it('says of totals without days that they are known in their own currency only', () => {
    const converted = {
      from: 'EUR',
      open: ['paid_in' as const, 'received' as const],
      withoutDay: true as const,
    };
    const p = {
      ...whole,
      payments: 'stated' as const,
      invested: null,
      distributions: null,
      grossMoic: null,
      irrFlag: 'undated_flows' as const,
      converted,
    };
    const words = 'Known in EUR only, as a total without its dates';
    expect(openReasons(p)).toEqual({
      invested: words,
      distributions: words,
      nav: undefined,
      grossMoic: words,
      grossIrr: 'Not calculable: payments are known only as totals, without their dates',
    });
  });

  const coverage = {
    withoutValue: 0,
    withoutPayments: 0,
    withoutDistributions: 0,
    withoutDates: 0,
    withoutRate: 1,
    ratesMissing,
    multiplesOver: null,
    irrOver: null,
  };
  const waits = 'Not calculable: 1 of 3 positions has no exchange rate for EUR on Jun 30, 2022';

  it('names the rate over each total it leaves open, and over no other', () => {
    const pool = { count: 3, coverage, irrFlag: 'rate_missing' as const };
    expect(openTotals({ ...pool, invested: null, nav: '9' })).toEqual({
      invested: waits,
      distributions: waits,
      nav: undefined,
      grossMoic: waits,
      grossIrr: waits,
    });
    expect(openTotals({ ...pool, invested: '9', nav: null })).toMatchObject({
      invested: undefined,
      distributions: undefined,
      nav: waits,
      grossMoic: waits,
    });
  });

  it('names first what else leaves a total open: the line under it names both', () => {
    const both = { ...coverage, withoutValue: 1, withoutDay: 1 };
    const set = {
      count: 3,
      coverage: both,
      invested: null,
      nav: null,
      irrFlag: 'no_valuation' as const,
    };
    expect(openTotals(set)).toMatchObject({
      invested:
        'Not calculable: 1 of 3 positions has totals in another currency without their dates',
      nav: 'Not calculable: 1 of 3 positions has no Locked valuation',
    });
    expect(coverageNotes(set, false)).toEqual([
      '1 of 3 positions has no Locked valuation, 1 has totals in another currency without their dates and 1 has no exchange rate for EUR on Jun 30, 2022.',
    ]);
  });

  it('says of the sales which of them waits, in words of its own', () => {
    const converted = { from: 'EUR', open: ['value' as const, 'irr' as const], ratesMissing };
    const listed = [
      { isActive: true, nav: '8746412.16' },
      { isActive: false, nav: null, converted },
    ];
    expect(salesAmong(listed)).toBe('a sale whose value waits for an exchange rate');
    expect(salesAmong([...listed, { isActive: false, nav: null }])).toBe(
      'a sale with no value on record yet',
    );
  });

  it('says of a group which of its positions is not in which sum', () => {
    const groups = [
      { withoutValue: 0, withoutPayments: 0, withoutRate: 1 },
      { withoutValue: 0, withoutPayments: 0, investedWithoutRate: 2 },
      { withoutValue: 0, withoutPayments: 0 },
    ];
    const value =
      '1 active position has a value in another currency with no exchange rate, so it is in no NAV here.';
    expect(leftOutNote(groups)).toBe(
      `${value} 2 active positions have payments in another currency with no exchange rate, so they are in no invested figure here.`,
    );
    // Where the page shows the values alone, what was paid in is nobody's question.
    expect(leftOutNote(groups, false)).toBe(value);
    expect(leftOutNote(groups.slice(1), false)).toBeNull();
  });
});

describe('what a pool leaves open and what the rest comes to (docs/08 section 18)', () => {
  const none: PoolCoverage = {
    withoutValue: 0,
    withoutPayments: 0,
    withoutDistributions: 0,
    withoutDates: 0,
    multiplesOver: null,
    irrOver: null,
  };
  const rest = {
    count: 35,
    invested: '500000000',
    distributions: '120000000',
    nav: '610000000',
    dpi: '0.24',
    rvpi: '1.22',
    tvpi: '1.46',
    grossMoic: '1.46',
  };
  const notes = (count: number, coverage: Partial<PoolCoverage> | null) =>
    coverageNotes({ count, coverage: coverage === null ? null : { ...none, ...coverage } });

  it('says nothing when every position has all of it', () => {
    expect(notes(40, null)).toEqual([]);
  });

  it('counts what is missing by kind, and gives the figures of the others', () => {
    expect(
      notes(40, {
        withoutValue: 2,
        withoutPayments: 3,
        multiplesOver: rest,
        irrOver: { count: 35, grossIrr: '0.152', irrFlag: null },
      }),
    ).toEqual([
      '2 of 40 positions have no Locked valuation and 3 have payments missing from the record. The other 35: $500.0M invested, $120.0M distributed, NAV of $610.0M, gross MOIC of 1.46x and gross IRR of 15.2%.',
    ]);
    // Nothing is left to add up.
    expect(notes(1, { withoutPayments: 1 })).toEqual([
      'The one position has payments missing from the record.',
    ]);
    expect(notes(3, { withoutDistributions: 1, multiplesOver: { ...rest, count: 2 } })[0]).toMatch(
      /^1 of 3 positions has no figure for what was received\. The other 2: /,
    );
  });

  it('names in one sentence all that the one position of a set lacks', () => {
    expect(notes(1, { withoutValue: 1, withoutDistributions: 1 })).toEqual([
      'The one position has no Locked valuation and no figure for what was received.',
    ]);
  });

  it('gives of the others only the figures there are', () => {
    // Sold, with nothing on record of what was paid in or received.
    const multiples = { dpi: null, rvpi: null, tvpi: null, grossMoic: null };
    const nothing = { count: 1, invested: null, distributions: null, nav: '0', ...multiples };
    expect(notes(6, { withoutPayments: 5, multiplesOver: nothing })).toEqual([
      '5 of 6 positions have payments missing from the record. The other one has no contribution on record.',
    ]);
    expect(notes(7, { withoutPayments: 5, multiplesOver: { ...nothing, count: 2 } })).toEqual([
      '5 of 7 positions have payments missing from the record. The other 2 have no contribution on record.',
    ]);
    // Bought, and nothing paid in yet: there is no multiple, and the rest is known.
    const unpaid = { ...nothing, invested: '0', distributions: '0' };
    expect(notes(6, { withoutPayments: 5, multiplesOver: unpaid })).toEqual([
      '5 of 6 positions have payments missing from the record. The other one: $0.0M invested, $0.0M distributed and NAV of $0.0M.',
    ]);
  });

  it('says once of a set nobody has paid into yet that no contribution is on record', () => {
    const signed = { ...none, withoutValue: 5 };
    expect(coverageNotes({ count: 5, coverage: signed, invested: null })).toEqual([
      '5 of 5 positions have no Locked valuation and 5 have no contribution on record.',
    ]);
    // One of them is sold and so has a value, of nothing.
    const multiples = { dpi: null, rvpi: null, tvpi: null, grossMoic: null };
    const sold = { count: 1, invested: null, distributions: null, nav: '0', ...multiples };
    const coverage = { ...none, withoutValue: 4, multiplesOver: sold };
    expect(coverageNotes({ count: 5, coverage, invested: null })).toEqual([
      '4 of 5 positions have no Locked valuation and 5 have no contribution on record.',
    ]);
    expect(coverageNotes({ count: 1, coverage: null, invested: null })).toEqual([
      'The one position has no contribution on record.',
    ]);
    // Of no position there is nothing to say, nor where nobody says what was paid in.
    expect(coverageNotes({ count: 0, coverage: null, invested: null })).toEqual([]);
    expect(coverageNotes({ count: 2, coverage: null })).toEqual([]);
  });

  it('says why no IRR covers positions whose payments have no dates, and what it is over the rest', () => {
    expect(
      notes(40, { withoutDates: 30, irrOver: { count: 10, grossIrr: '0.182', irrFlag: null } }),
    ).toEqual([
      '30 of 40 positions have payments known only as totals, without their dates, so no gross IRR covers them all. Over the 10 with dated payments it is 18.2%.',
    ]);
    expect(notes(40, { withoutDates: 40 })).toEqual([
      'Payments are known only as totals, without their dates, so there is no gross IRR. The dated cash flows would give one.',
    ]);
    // An IRR needs a value of each position too.
    expect(notes(6, { withoutDates: 6, withoutValue: 5, withoutDistributions: 6 })[1]).toBe(
      'Payments are known only as totals, without their dates, so there is no gross IRR. The dated cash flows and a Locked valuation of each position would give one.',
    );
    expect(
      notes(2, { withoutDates: 1, irrOver: { count: 1, grossIrr: '0.1', irrFlag: null } })[0],
    ).toMatch(/ Over the one with dated payments it is 10\.0%\.$/);
    // A rate that is not meaningful is not given as one.
    expect(
      notes(2, {
        withoutDates: 1,
        irrOver: { count: 1, grossIrr: '4.1', irrFlag: 'short_period' },
      }),
    ).toEqual([
      '1 of 2 positions has payments known only as totals, without their dates, so no gross IRR covers them all.',
    ]);
  });

  it('says both, one after the other', () => {
    const both = notes(40, {
      withoutValue: 1,
      withoutDates: 30,
      multiplesOver: { ...rest, count: 39 },
      irrOver: { count: 9, grossIrr: '0.1', irrFlag: null },
    });
    expect(both).toEqual([
      '1 of 40 positions has no Locked valuation. The other 39: $500.0M invested, $120.0M distributed, NAV of $610.0M and gross MOIC of 1.46x.',
      '30 of 40 positions have payments known only as totals, without their dates, so no gross IRR covers them all. Over the 9 with a value and dated payments it is 10.0%.',
    ]);
  });
});
