import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { D, STATEMENT_LINES, linesThatDiffer, statementAgainstRecord } from './index.js';
import type {
  AccountOnRecord,
  LineCheck,
  LineTolerances,
  StatedAccount,
  StatementLine,
  TypedCashFlow,
} from './index.js';

/*
 * A statement against our record, line by line (docs/08 section 28), by hand. The account: 10m
 * committed; called 4m on 2025-02-10, 2m on 2025-08-20 and 1m on 2025-11-14; 500,000 paid out on
 * 2025-12-10, of which nothing may be called again. The statement is for the last quarter of 2025.
 */

const TOLERANCES: LineTolerances = { tieToleranceUsd: '1', contributionsTolerancePct: '0.02' };
const paid = (date: string, amount: string): TypedCashFlow => ({
  date,
  amount: `-${amount}`,
  kind: 'contribution',
});
const back = (date: string, amount: string): TypedCashFlow => ({
  date,
  amount,
  kind: 'distribution',
});
const again = (date: string, amount: string): TypedCashFlow => ({
  date,
  amount,
  kind: 'recallable',
});
const fee = (date: string, amount: string): TypedCashFlow => ({
  date,
  amount: `-${amount}`,
  kind: 'fee',
});

const RECORD: AccountOnRecord = {
  committed: '10000000',
  began: null,
  flows: [
    paid('2025-02-10', '4000000'),
    paid('2025-08-20', '2000000'),
    paid('2025-11-14', '1000000'),
    back('2025-12-10', '500000'),
  ],
  notices: [],
  statements: [
    {
      asOf: '2025-09-30',
      source: 'capital_account',
      paidIn: '6000000',
      cost: null,
      distributions: '0',
      recallable: null,
      unfunded: null,
      value: '6400000',
    },
  ],
  marks: [{ asOf: '2025-12-31', value: '7150000' }],
};
const SAID: StatedAccount = {
  asOf: '2025-12-31',
  periodStart: '2025-10-01',
  committed: '10000000',
  opening: '6400000',
  contributionsInPeriod: '1000000',
  distributionsInPeriod: '500000',
  paidIn: '7000000',
  distributions: '500000',
  recallable: null,
  unfunded: '3000000',
  value: '7150000',
};

const check = (
  said: Partial<StatedAccount> = {},
  record: Partial<AccountOnRecord> = {},
  tolerances: LineTolerances = TOLERANCES,
): LineCheck[] =>
  statementAgainstRecord({ ...SAID, ...said }, { ...RECORD, ...record }, tolerances);
const line = (checks: readonly LineCheck[], name: StatementLine): LineCheck => {
  const found = checks.find((one) => one.line === name);
  if (found === undefined) throw new Error(`no line ${name}`);
  return found;
};
/** Each line in short: what it answers, and why where the two amounts do not say it. */
const short = (checks: readonly LineCheck[]): string[] =>
  checks.map(({ line: name, answer, because }) =>
    because === null ? `${name} ${answer}` : `${name} ${answer}: ${because}`,
  );

describe('an account whose older payments are known as totals only', () => {
  const [before] = RECORD.statements;
  if (before === undefined) throw new Error('no statement before');
  const since = [paid('2025-11-14', '1000000'), back('2025-12-10', '500000')];

  it('is what the statement before gave, with the payments since', () => {
    const checks = check({}, { flows: since });
    expect(linesThatDiffer(checks)).toEqual([]);
    expect(line(checks, 'paid_in')).toMatchObject({
      ours: '7000000',
      answer: 'agrees',
      because: null,
      from: '2025-09-30',
      to: '2025-12-31',
      basis: 'statement_and_payments',
    });
    expect(line(checks, 'unfunded')).toMatchObject({ ours: '3000000', answer: 'agrees' });
    // What the statement before said may still be called counts before what the commitment leaves.
    const said = check({}, { flows: since, statements: [{ ...before, unfunded: '4500000' }] });
    expect(line(said, 'unfunded')).toMatchObject({ ours: '3500000', difference: '-500000' });
  });

  it('is short of a payment made since, and tells it once', () => {
    expect(short(check({}, { flows: since.slice(1) }))).toEqual([
      'committed agrees',
      'opening agrees',
      'contributions differs',
      'distributions agrees',
      'paid_in differs: same_difference',
      'received agrees',
      'unfunded differs: same_difference',
      'closing agrees',
    ]);
  });

  it('counts the fees since, a payment made after its date, and what was returned since', () => {
    const withFee = [...since, fee('2025-11-14', '200000')];
    const more = check({ paidIn: '7200000', contributionsInPeriod: '1200000' }, { flows: withFee });
    expect(line(more, 'paid_in')).toMatchObject({ ours: '7200000', because: 'with_fees' });
    const later = [...since, paid('2026-01-12', '1000000')];
    const ahead = check({ paidIn: '8000000', contributionsInPeriod: null }, { flows: later });
    expect(line(ahead, 'paid_in')).toMatchObject({
      ours: '8000000',
      because: 'counted_ahead',
      from: '2025-09-30',
      to: '2026-01-12',
    });
    const returned = [paid('2025-11-14', '1000000'), again('2025-12-10', '500000')];
    const net = check(
      { paidIn: '6500000', distributions: '0', contributionsInPeriod: null },
      { flows: returned },
    );
    expect(line(net, 'paid_in')).toMatchObject({ ours: '7000000', because: 'net_of_returned' });
    expect(line(net, 'received')).toMatchObject({ ours: '500000', because: 'net_of_returned' });
  });

  it('is no difference where no statement before it says what is missing', () => {
    const checks = check({}, { flows: since, statements: [] });
    expect(short(checks)).toEqual([
      'committed agrees',
      'opening not_compared: no_closing',
      'contributions agrees',
      'distributions agrees',
      'paid_in not_compared: older_payments',
      'received agrees',
      'unfunded not_compared: older_payments',
      'closing agrees',
    ]);
    expect(line(checks, 'paid_in')).toMatchObject({ ours: '1000000', difference: '6000000' });
    // Silent on what had come back, it leaves nothing to add what came back since to.
    const silent = check({}, { flows: since, statements: [{ ...before, distributions: null }] });
    expect(line(silent, 'received')).toMatchObject({
      ours: null,
      answer: 'not_compared',
      because: 'older_payments',
    });
  });

  it('is one where the payment of the day we first invested is on record: nothing is older', () => {
    const [first] = since;
    if (first === undefined) throw new Error('a first payment');
    const from = (began: string | null): string[] =>
      short(check({}, { flows: since, statements: [], began })).filter((one) =>
        /^(paid_in|unfunded)/.test(one),
      );
    expect(from(first.date)).toEqual(['paid_in differs', 'unfunded differs: same_difference']);
    // It is on record that we invested before our first payment, or not on record when we did.
    const isOpen = [
      'paid_in not_compared: older_payments',
      'unfunded not_compared: older_payments',
    ];
    expect(from('2025-02-10')).toEqual(isOpen);
    expect(from(null)).toEqual(isOpen);
    // Money that came back on that day is no payment of ours.
    const back_ = [
      back(first.date, '1'),
      ...since.map((flow) => ({ ...flow, date: '2025-12-01' })),
    ];
    expect(
      short(check({ paidIn: '7000000' }, { flows: back_, statements: [], began: first.date })),
    ).toContain('paid_in not_compared: older_payments');
  });

  it('is one where the payments on record are more than it states, or its own period is short', () => {
    const more = [...RECORD.flows, paid('2025-07-01', '1000000')];
    expect(line(check({}, { flows: more, statements: [] }), 'paid_in')).toMatchObject({
      ours: '8000000',
      answer: 'differs',
    });
    const missing = RECORD.flows.filter(({ date }) => date !== '2025-11-14');
    const checks = check({}, { flows: missing, statements: [] });
    expect(line(checks, 'paid_in').because).toBe('same_difference');
    expect(line(checks, 'unfunded').because).toBe('same_difference');
    expect(linesThatDiffer(checks).map((one) => one.line)).toEqual(['contributions']);
  });

  it('has no payment to be compared with where the first on record was made later', () => {
    const later = [paid('2026-05-01', '1000000')];
    const checks = check({}, { flows: later });
    for (const name of ['contributions', 'paid_in', 'received', 'unfunded'] as const)
      expect(line(checks, name)).toMatchObject({ ours: null, because: 'no_payments' });
  });
});

describe('a statement that agrees with the record', () => {
  it('has a line for each figure it states, in the order they are shown, and each agrees', () => {
    const checks = check();
    expect(short(checks)).toEqual([
      'committed agrees',
      'opening agrees',
      'contributions agrees',
      'distributions agrees',
      'paid_in agrees',
      'received agrees',
      'unfunded agrees',
      'closing agrees',
    ]);
    expect(linesThatDiffer(checks)).toEqual([]);
    expect(line(checks, 'opening')).toEqual({
      line: 'opening',
      stated: '6400000',
      ours: '6400000',
      difference: '0',
      answer: 'agrees',
      because: null,
      noticed: null,
      from: null,
      to: '2025-09-30',
      basis: 'statement',
    });
    expect(line(checks, 'contributions')).toMatchObject({
      ours: '1000000',
      from: '2025-10-01',
      to: '2025-12-31',
      basis: 'payments',
    });
  });

  it('leaves out a line the statement does not state', () => {
    const none = check({
      committed: null,
      opening: null,
      contributionsInPeriod: null,
      distributionsInPeriod: null,
      distributions: null,
      unfunded: null,
      value: null,
    });
    expect(none.map((one) => one.line)).toEqual(['paid_in']);
  });

  it('is within the rounding of its unit, and beyond it differs', () => {
    const inThousands = { ...TOLERANCES, tieToleranceUsd: '2500' };
    const said = { opening: '6402000', contributionsInPeriod: '1002000' };
    expect(linesThatDiffer(check(said, {}, inThousands))).toEqual([]);
    expect(linesThatDiffer(check(said)).map((one) => one.line)).toEqual([
      'opening',
      'contributions',
    ]);
  });
});

describe('the balance it opens with', () => {
  it('is set against what the statement before closed on, and says by how much it is off', () => {
    const opening = line(check({ opening: '6350000' }), 'opening');
    expect(opening).toMatchObject({ answer: 'differs', difference: '-50000', because: null });
  });

  it('is set against the Locked value of that day where no statement gives one', () => {
    const marks = [...RECORD.marks, { asOf: '2025-09-30', value: '6380000' }];
    const opening = line(check({}, { statements: [], marks }), 'opening');
    expect(opening).toMatchObject({ ours: '6380000', basis: 'mark', answer: 'differs' });
  });

  it('prefers the statement of that day to the value Locked for it', () => {
    const marks = [...RECORD.marks, { asOf: '2025-09-30', value: '6380000' }];
    expect(line(check({}, { marks }), 'opening')).toMatchObject({ basis: 'statement' });
  });

  it('takes the account statement before a schedule of the same day', () => {
    const schedule = { ...RECORD.statements[0]!, source: 'schedule' as const, value: '6100000' };
    const statements = [schedule, ...RECORD.statements];
    expect(line(check({}, { statements }), 'opening')).toMatchObject({ ours: '6400000' });
  });

  it('finds the closing of the day the period opens on, where a paper prints that day', () => {
    expect(line(check({ periodStart: '2025-09-30' }), 'opening')).toMatchObject({
      answer: 'agrees',
      to: '2025-09-30',
    });
  });

  it('is not compared where nothing says what the account was worth on that day', () => {
    expect(line(check({}, { statements: [] }), 'opening')).toMatchObject({
      ours: null,
      difference: null,
      answer: 'not_compared',
      because: 'no_closing',
      to: '2025-09-30',
    });
  });

  it('opens a year where the period is one', () => {
    const statements = [{ ...RECORD.statements[0]!, asOf: '2024-12-31', value: '3900000' }];
    const opening = line(
      check({ periodStart: '2025-01-01', opening: '3900000' }, { statements }),
      'opening',
    );
    expect(opening).toMatchObject({ answer: 'agrees', to: '2024-12-31' });
  });
});

describe('what moved in its period', () => {
  it('names a payment that is not on record, and what the notices of the period say', () => {
    const notices = [
      { date: '2025-11-14', way: 'called' as const, amount: '1000000' },
      { date: '2025-12-20', way: 'called' as const, amount: '250000' },
      { date: '2026-02-01', way: 'called' as const, amount: '900000' },
    ];
    const checks = check(
      { contributionsInPeriod: '1250000', paidIn: '7250000', unfunded: '2750000' },
      { notices },
    );
    expect(line(checks, 'contributions')).toMatchObject({
      ours: '1000000',
      difference: '250000',
      answer: 'differs',
      because: 'as_noticed',
      noticed: '1250000',
    });
    // The same payment is behind the total and behind what may still be called: it is told once.
    expect(short(checks).slice(4)).toEqual([
      'paid_in differs: same_difference',
      'received agrees',
      'unfunded differs: same_difference',
      'closing agrees',
    ]);
    expect(linesThatDiffer(checks).map((one) => one.line)).toEqual(['contributions']);
  });

  it('says nothing of the notices where there are none in the period', () => {
    const notices = [{ date: '2026-01-05', way: 'called' as const, amount: '900000' }];
    expect(line(check({}, { notices }), 'contributions').noticed).toBeNull();
    expect(line(check({}, { notices }), 'paid_in').noticed).toBeNull();
  });

  it('keeps calls and distributions apart in the notices too', () => {
    const notices = [
      { date: '2025-12-10', way: 'paid_out' as const, amount: '500000' },
      { date: '2025-11-14', way: 'called' as const, amount: '1000000' },
    ];
    const checks = check({}, { notices });
    expect(line(checks, 'contributions').noticed).toBe('1000000');
    expect(line(checks, 'distributions').noticed).toBe('500000');
  });

  it('agrees with a call paid after its date that it counted already', () => {
    const flows = [...RECORD.flows, paid('2026-01-08', '300000')];
    const checks = check(
      { contributionsInPeriod: '1300000', paidIn: '7300000', unfunded: '2700000' },
      { flows },
    );
    for (const name of ['contributions', 'paid_in', 'unfunded'] as const)
      expect(line(checks, name)).toMatchObject({
        answer: 'agrees',
        because: 'counted_ahead',
        to: '2026-01-08',
      });
    expect(line(checks, 'contributions')).toMatchObject({ ours: '1300000', difference: '0' });
  });

  it('does not take a payment of more than 30 days later for one it counted', () => {
    const flows = [...RECORD.flows, paid('2026-02-10', '300000')];
    expect(line(check({ contributionsInPeriod: '1300000' }, { flows }), 'contributions')).toEqual(
      expect.objectContaining({ answer: 'differs', ours: '1000000', to: '2025-12-31' }),
    );
  });

  it('leaves out a payment the statement before had counted already', () => {
    // 2m paid on 2025-10-03 stood in the totals of 30 September.
    const flows = [
      paid('2025-02-10', '4000000'),
      paid('2025-10-03', '2000000'),
      paid('2025-11-14', '1000000'),
      back('2025-12-10', '500000'),
    ];
    expect(line(check({}, { flows }), 'contributions')).toMatchObject({
      answer: 'agrees',
      ours: '1000000',
      from: '2025-10-04',
    });
    // Nothing says so where the statement before gives no total: the payment is of the period.
    const statements = [{ ...RECORD.statements[0]!, paidIn: null }];
    expect(line(check({}, { flows, statements }), 'contributions')).toMatchObject({
      answer: 'differs',
      ours: '3000000',
    });
  });

  it('agrees with what was paid in once the fees on record are counted', () => {
    const flows = [...RECORD.flows, fee('2025-11-14', '40000')];
    const checks = check(
      { contributionsInPeriod: '1040000', paidIn: '7040000', unfunded: '2960000' },
      { flows },
    );
    expect(line(checks, 'contributions')).toMatchObject({
      answer: 'agrees',
      because: 'with_fees',
      ours: '1040000',
    });
    expect(line(checks, 'unfunded')).toMatchObject({ answer: 'agrees' });
  });

  it('agrees with a manager that nets returned capital from both lines', () => {
    const flows = [
      paid('2025-02-10', '4000000'),
      paid('2025-10-20', '3000000'),
      again('2025-12-10', '800000'),
      back('2025-12-10', '500000'),
    ];
    const statements = [{ ...RECORD.statements[0]!, paidIn: '4000000' }];
    const checks = check(
      {
        contributionsInPeriod: '2200000',
        distributionsInPeriod: '500000',
        paidIn: '6200000',
        distributions: '500000',
        unfunded: '3800000',
      },
      { flows, statements },
    );
    for (const name of ['contributions', 'distributions', 'paid_in', 'received'] as const)
      expect(line(checks, name)).toMatchObject({ answer: 'agrees', because: 'net_of_returned' });
    expect(line(checks, 'unfunded')).toMatchObject({ answer: 'agrees', because: null });
    expect(linesThatDiffer(checks)).toEqual([]);
  });

  it('is the quarter that ends on its date where it does not say when its period began', () => {
    expect(line(check({ periodStart: null }), 'contributions')).toMatchObject({
      answer: 'agrees',
      from: '2025-10-01',
      because: null,
    });
  });

  it('is the year to date, without a first day, where that is what it comes to', () => {
    const checks = check({ periodStart: null, contributionsInPeriod: '7000000' });
    expect(line(checks, 'contributions')).toMatchObject({
      answer: 'agrees',
      because: 'year_to_date',
      ours: '7000000',
      from: '2025-01-01',
    });
  });

  it('is not said to differ where nobody knows which days it is for', () => {
    const checks = check({ periodStart: null, contributionsInPeriod: '1700000' });
    expect(line(checks, 'contributions')).toMatchObject({
      answer: 'not_compared',
      because: 'no_period',
      ours: '1000000',
      from: '2025-10-01',
    });
    const odd = check({ asOf: '2025-12-15', periodStart: null });
    expect(line(odd, 'contributions')).toMatchObject({
      answer: 'not_compared',
      because: 'no_period',
      ours: null,
      from: null,
    });
    expect(line(odd, 'opening')).toMatchObject({ answer: 'not_compared', because: 'no_period' });
  });
});

describe('the totals to its date', () => {
  it('names one that is not what the payments add up to', () => {
    const checks = check({ distributions: '900000' });
    expect(line(checks, 'received')).toMatchObject({
      answer: 'differs',
      ours: '500000',
      difference: '400000',
      to: '2025-12-31',
    });
  });

  it('lets a total be off by the share config gives', () => {
    expect(line(check({ paidIn: '7100000' }), 'paid_in').answer).toBe('agrees');
    expect(line(check({ paidIn: '7200000' }), 'paid_in').answer).toBe('differs');
  });

  it('sets what may be called again beside what came back so', () => {
    const flows = [...RECORD.flows, again('2025-12-10', '200000')];
    expect(line(check({ recallable: '200000' }, { flows }), 'recallable').answer).toBe('agrees');
    expect(line(check({ recallable: '200000' }), 'recallable')).toMatchObject({
      answer: 'differs',
      ours: '0',
    });
  });

  it('tells a commitment that differs once, and not again as what may still be called', () => {
    const checks = check({ committed: '12000000', unfunded: '5000000' });
    expect(linesThatDiffer(checks).map((one) => one.line)).toEqual(['committed']);
    expect(line(checks, 'unfunded')).toMatchObject({
      answer: 'differs',
      because: 'same_difference',
      ours: '3000000',
    });
  });

  it('tells what may still be called where no other line explains it', () => {
    const checks = check({ unfunded: '2000000' });
    expect(linesThatDiffer(checks).map((one) => one.line)).toEqual(['unfunded']);
  });
});

describe('a record that cannot say', () => {
  it('compares no payment where none is on record', () => {
    const checks = check({}, { flows: [] });
    for (const name of [
      'contributions',
      'distributions',
      'paid_in',
      'received',
      'unfunded',
    ] as const)
      expect(line(checks, name)).toMatchObject({
        answer: 'not_compared',
        because: 'no_payments',
        ours: null,
        difference: null,
      });
    expect(linesThatDiffer(checks)).toEqual([]);
  });

  it('still says what the notices of the period come to', () => {
    const notices = [{ date: '2025-11-14', way: 'called' as const, amount: '1000000' }];
    expect(line(check({}, { flows: [], notices }), 'contributions')).toMatchObject({
      answer: 'not_compared',
      noticed: '1000000',
    });
  });

  it('compares nothing with a commitment or a value that is not on record', () => {
    const checks = check({}, { committed: null, marks: [] });
    expect(line(checks, 'committed')).toMatchObject({ because: 'no_commitment', ours: null });
    expect(line(checks, 'unfunded')).toMatchObject({ because: 'no_commitment', ours: null });
    expect(line(checks, 'closing')).toMatchObject({ because: 'no_value', ours: null });
  });
});

it('refuses a period that starts after its date, and a tolerance below zero', () => {
  expect(() => check({ periodStart: '2026-01-01' })).toThrow('starts after');
  expect(() => check({}, {}, { ...TOLERANCES, tieToleranceUsd: '-1' })).toThrow('tolerance');
});

describe('whatever is stated', () => {
  const amount = fc.integer({ min: 0, max: 9_000_000 }).map(String);
  const day = fc
    .integer({ min: 0, max: 730 })
    .map((n) => new Date(Date.UTC(2025, 0, 1 + n)).toISOString().slice(0, 10));
  const kind = fc.constantFrom('contribution', 'distribution', 'recallable', 'fee', 'interest');
  const flows = fc.array(fc.record({ date: day, amount, kind }), { maxLength: 8 });

  it('gives each line at most once, a difference that is stated less ours, and no verdict without ours', () => {
    fc.assert(
      fc.property(flows, amount, amount, amount, (of, paidIn, inPeriod, unfunded) => {
        const checks = check({ paidIn, contributionsInPeriod: inPeriod, unfunded }, { flows: of });
        const names = checks.map((one) => one.line);
        expect(names).toEqual(STATEMENT_LINES.filter((name) => names.includes(name)));
        for (const { stated, ours, difference, answer } of checks) {
          if (ours === null) expect([difference, answer]).toEqual([null, 'not_compared']);
          else
            expect(
              D(stated)
                .minus(ours)
                .equals(difference ?? 'NaN'),
            ).toBe(true);
        }
      }),
    );
  });

  it('agrees with a statement written from the record itself', () => {
    fc.assert(
      fc.property(flows, (of) => {
        const list = of as TypedCashFlow[];
        const sum = (kinds: readonly string[], from: string): string =>
          list
            .filter((f) => kinds.includes(f.kind) && f.date >= from && f.date <= '2025-12-31')
            .reduce((total, f) => total.plus(D(f.amount).abs()), D('0'))
            .toFixed();
        const received = ['distribution', 'recallable', 'interest'];
        const paidIn = sum(['contribution'], '2025-01-01');
        const recallable = sum(['recallable'], '2025-01-01');
        const checks = check(
          {
            contributionsInPeriod: sum(['contribution'], '2025-10-01'),
            distributionsInPeriod: sum(received, '2025-10-01'),
            paidIn,
            distributions: sum(received, '2025-01-01'),
            recallable,
            unfunded: D('10000000').minus(paidIn).plus(recallable).toFixed(),
          },
          // Its opening is its own, so no statement before it says what it had counted.
          { flows: list, statements: [{ ...RECORD.statements[0]!, paidIn: null }] },
        );
        expect(linesThatDiffer(checks)).toEqual([]);
      }),
    );
  });
});
