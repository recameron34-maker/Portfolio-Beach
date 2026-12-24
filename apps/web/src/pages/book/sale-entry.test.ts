import { describe, expect, it } from 'vitest';
import type { BookRow, BookSaleStart } from '@pb/contracts';
import {
  costOffered,
  noticeChoices,
  partMade,
  paymentChoices,
  readSale,
  saleBody,
  saleFields,
  saleHint,
  saleNeeds,
  saleNotes,
  saleText,
  soldWords,
} from './sale-entry.js';
import type { SaleNow } from './sale-entry.js';

const PAYMENT = '10000000-0000-4000-8000-000000000001';
const NOTICE = '20000000-0000-4000-8000-000000000001';

/** 10,000,000 at cost, worth 14,000,000 at the last quarter end, and nothing of the sale on record. */
const start = (more: Partial<BookSaleStart> = {}): BookSaleStart => ({
  investmentId: '30000000-0000-4000-8000-000000000001',
  investmentNumber: 'INV-0101',
  companyName: 'Trial Lagoon Holdings',
  vehicleName: 'Sample Beach Co-Invest I',
  currency: 'USD',
  soldOn: '2026-11-16',
  entryDate: '2022-05-31',
  exitDate: null,
  costHeld: '10000000',
  costStatedOn: null,
  valueBefore: { asOf: '2026-09-30', amount: '14000000' },
  valueOnDay: null,
  valueAfter: null,
  payments: [],
  notices: [],
  partsSold: [],
  hasClasses: false,
  ...more,
});
const whole = (typed: SaleNow['typed'] = {}, more: Partial<SaleNow> = {}): SaleNow => ({
  sort: 'whole',
  typed,
  start: start(),
  ...more,
});
const part = (typed: SaleNow['typed'] = {}, more: Partial<SaleNow> = {}): SaleNow => ({
  ...whole(typed, more),
  sort: 'part',
});
const keysOf = (now: SaleNow): string[][] =>
  saleFields(now).map((fields) => fields.map(({ key }) => key));

describe('what the form of a sale asks', () => {
  it('has the day first, and each amount beside its day', () => {
    expect(keysOf(whole())).toEqual([
      ['soldOn'],
      ['received', 'receivedOn'],
      ['toCome', 'expectedOn'],
    ]);
    expect(keysOf(part())).toEqual([
      ['soldOn', 'shareSold'],
      ['costSold'],
      ['received', 'receivedOn'],
      ['toCome', 'expectedOn'],
      ['valueLeft'],
    ]);
    expect(keysOf({ ...whole(), sort: 'write_off' })).toEqual([['soldOn']]);
  });

  it('asks the cost of what is left only where the record does not say what was invested', () => {
    const now = part({}, { start: start({ costHeld: null }) });
    expect(keysOf(now)[1]).toEqual(['costSold', 'costLeft']);
    expect(saleNeeds(now)).toContain('costLeft');
  });

  it('does not ask for money that is on record and was chosen', () => {
    expect(keysOf(whole({}, { paymentId: PAYMENT }))).toEqual([
      ['soldOn'],
      ['toCome', 'expectedOn'],
    ]);
    expect(keysOf(whole({}, { noticeId: NOTICE }))).toEqual([
      ['soldOn'],
      ['received', 'receivedOn'],
    ]);
  });

  it('needs a day for the rest once there is one, and a value of what is left where one is locked', () => {
    expect([...saleNeeds(whole())]).toEqual(['soldOn', 'received']);
    expect(saleNeeds(whole({ toCome: '1,000,000' }))).toContain('expectedOn');
    // Nothing to come is an answer as well: it takes no day.
    expect(saleNeeds(whole({ toCome: '0' }))).not.toContain('expectedOn');
    expect(saleNeeds(part())).not.toContain('valueLeft');
    expect(saleNeeds(part({}, { start: start({ valueOnDay: '14500000' }) }))).toContain(
      'valueLeft',
    );
  });
});

describe('the cost of a part', () => {
  it('is offered in proportion, stands in its field, and gives way to what is typed', () => {
    const now = part({ shareSold: '50' });
    expect(costOffered(now)).toBe('5000000');
    expect(saleText('costSold', now)).toBe('5,000,000');
    expect(saleHint('costSold', now)).toBe(
      'Offered in proportion: 50% of the $10,000,000 at cost. Change it if your records say otherwise.',
    );
    const own = part({ shareSold: '50', costSold: '4,800,000' });
    expect(saleText('costSold', own)).toBe('4,800,000');
    expect(saleHint('costSold', own)).toBe('In proportion it would be $5,000,000.');
    expect(readSale(now).values.costSold).toBe('5000000');
    expect(readSale(own).values.costSold).toBe('4800000');
    // Emptied by hand, it is asked for: the offer does not come back over it.
    expect(readSale(part({ shareSold: '50', costSold: '' })).problems.costSold).toBe(
      'This is needed.',
    );
  });

  it('is offered to the cent, and not for a share that is none', () => {
    const third = part({ shareSold: '33.3333' }, { start: start({ costHeld: '1000000.01' }) });
    expect(costOffered(third)).toBe('333333');
    for (const shareSold of ['', '0', '100', '120', '-5', 'half'])
      expect(costOffered(part({ shareSold })), shareSold).toBeNull();
    expect(costOffered(part({ shareSold: '50' }, { start: start({ costHeld: null }) }))).toBeNull();
    expect(costOffered(part({ shareSold: '50' }, { start: undefined }))).toBeNull();
    expect(costOffered(whole({ shareSold: '50' }))).toBeNull();
  });
});

describe('what was typed of a sale', () => {
  it('is read as every form reads it, and says what is wrong by its field', () => {
    expect(
      readSale(
        whole({
          soldOn: '2026-11-16',
          received: '14,600,000',
          receivedOn: '2026-11-18',
          toCome: '(1,400)',
        }),
      ),
    ).toEqual({
      values: { soldOn: '2026-11-16', received: '14600000', receivedOn: '2026-11-18' },
      problems: { toCome: expect.any(String) as string },
    });
    expect(readSale(whole({ toCome: '1' })).problems).toEqual({
      soldOn: 'This is needed.',
      received: 'This is needed.',
      expectedOn: 'This is needed.',
    });
  });

  it('leaves out what is not asked: a field of another sort, and money that is on record', () => {
    const typed = {
      soldOn: '2026-11-16',
      shareSold: '50',
      received: '7,000,000',
      valueLeft: '8,000,000',
    };
    expect(readSale(whole(typed)).values).toEqual({ soldOn: '2026-11-16', received: '7000000' });
    expect(readSale({ ...whole(typed), sort: 'write_off' }).values).toEqual({
      soldOn: '2026-11-16',
    });
    expect(readSale(whole(typed, { paymentId: PAYMENT })).values).toEqual({ soldOn: '2026-11-16' });
  });

  it('is sent with what was at cost when the form was opened, for a part alone', () => {
    const id = start().investmentId;
    const typed = { soldOn: '2026-11-16', shareSold: '50', received: '7,000,000' };
    expect(saleBody(id, part(typed), readSale(part(typed)), null)).toEqual({
      investmentId: id,
      sort: 'part',
      values: {
        soldOn: '2026-11-16',
        shareSold: '0.5',
        costSold: '5000000',
        received: '7000000',
      },
      costShown: '10000000',
    });
    const chosen = whole({ soldOn: '2026-11-16' }, { paymentId: PAYMENT, noticeId: NOTICE });
    expect(saleBody(id, chosen, readSale(chosen), 'Sold on the day of its value')).toEqual({
      investmentId: id,
      sort: 'whole',
      values: { soldOn: '2026-11-16' },
      paymentId: PAYMENT,
      noticeId: NOTICE,
      reason: 'Sold on the day of its value',
    });
    // A write-off has no money, whatever was chosen before it.
    const writeOff: SaleNow = { ...chosen, sort: 'write_off' };
    expect(saleBody(id, writeOff, readSale(writeOff), 'It was wound up')).toEqual({
      investmentId: id,
      sort: 'write_off',
      values: { soldOn: '2026-11-16' },
      reason: 'It was wound up',
    });
  });
});

describe('what the form says of the record', () => {
  it('names the last value beside the value of what is left, and the one of the day before all', () => {
    expect(saleHint('valueLeft', part())).toBe(
      'Without what is still to come. The last value of all of it was $14,000,000 at Sep 30, 2026.',
    );
    expect(saleHint('valueLeft', part({}, { start: start({ valueOnDay: '14500000' }) }))).toBe(
      'A value of $14,500,000 is on record for this day. This takes its place, with a reason. Leave out what is still to come.',
    );
    // With no value on record the field's own words are enough.
    expect(
      saleHint('valueLeft', part({}, { start: start({ valueBefore: null }) })),
    ).toBeUndefined();
    expect(saleHint('soldOn', whole({}, { start: start({ exitDate: '2026-10-01' }) }))).toBe(
      'On record as sold on Oct 1, 2026.',
    );
    expect(saleHint('costSold', part())).toBe('Of the $10,000,000 at cost just before.');
  });

  it('says what was sold before, what a later value leaves out, and that shares are kept elsewhere', () => {
    expect(saleNotes(whole())).toEqual([]);
    const told = start({
      partsSold: [
        {
          id: PAYMENT,
          soldOn: '2026-10-16',
          shareSold: '0.25',
          costSold: '2500000',
          costLeft: '7500000',
          received: '4000000',
          toCome: '0',
          proceeds: '4000000',
          gain: '1500000',
          multiple: '1.6',
          noMultiple: null,
        },
      ],
      valueAfter: { asOf: '2026-12-31', amount: '9000000' },
      hasClasses: true,
    });
    expect(saleNotes(part({}, { start: told }))).toEqual([
      'Sold before: 25% on Oct 16, 2026.',
      'A value of $9,000,000 at Dec 31, 2026 is on record, after this day, and counts from then on. Correct it if it leaves this out.',
      'The number of its shares stays as it is on the Securities tab. Change it there too.',
    ]);
    expect(saleNotes({ ...whole({}, { start: told }), sort: 'write_off' })).toHaveLength(2);
  });

  it('offers the money that is on record by its amount and its day', () => {
    const now = whole(
      {},
      {
        start: start({
          payments: [
            {
              id: PAYMENT,
              date: '2026-11-18',
              flowType: 'flow_type.distribution',
              amount: '7000000.5',
            },
          ],
          notices: [
            { id: NOTICE, issueDate: '2026-11-17', dueDate: '2026-12-15', amount: '1000000' },
          ],
        }),
      },
    );
    expect(paymentChoices(now)).toEqual([
      { value: PAYMENT, words: '$7,000,000.50 on Nov 18, 2026, distribution' },
    ]);
    expect(noticeChoices(now)).toEqual([{ value: NOTICE, words: '$1,000,000 due Dec 15, 2026' }]);
  });
});

describe('what a part makes', () => {
  it('is said once its share and its money are known, with what is still to come in it', () => {
    expect(partMade(part({ shareSold: '50', received: '7,000,000', toCome: '1,000,000' }))).toBe(
      'The part brings $8,000,000 for what had cost $5,000,000: a gain of $3,000,000, 1.60x its cost.',
    );
    expect(partMade(part({ shareSold: '50', received: '4,000,000' }))).toBe(
      'The part brings $4,000,000 for what had cost $5,000,000: a loss of $1,000,000, 0.80x its cost.',
    );
    // What had cost nothing has no multiple.
    expect(partMade(part({ shareSold: '50', costSold: '0', received: '4,000,000' }))).toBe(
      'The part brings $4,000,000 for what had cost $0: a gain of $4,000,000.',
    );
  });

  it('counts the payment and the notice that were chosen on record', () => {
    const now = part(
      { shareSold: '50' },
      {
        paymentId: PAYMENT,
        noticeId: NOTICE,
        start: start({
          payments: [
            {
              id: PAYMENT,
              date: '2026-11-18',
              flowType: 'flow_type.distribution',
              amount: '6000000',
            },
          ],
          notices: [
            { id: NOTICE, issueDate: '2026-11-17', dueDate: '2026-12-15', amount: '1500000' },
          ],
        }),
      },
    );
    expect(partMade(now)).toMatch(/^The part brings \$7,500,000 for what had cost \$5,000,000/);
  });

  it('is not said of an answer that is missing or cannot be', () => {
    expect(partMade(part({ shareSold: '50' }))).toBeNull();
    expect(partMade(part({ received: '7,000,000' }))).toBeNull();
    expect(
      partMade(part({ shareSold: '50', costSold: '11,000,000', received: '7,000,000' })),
    ).toBeNull();
    expect(partMade(whole({ shareSold: '50', received: '7,000,000' }))).toBeNull();
  });
});

describe('what became of a sale', () => {
  const row = (more: Partial<BookRow> = {}): BookRow =>
    ({ status: 'promoted', effect: 'new', findings: [], ...more }) as unknown as BookRow;
  const about = 'Trial Lagoon Holdings in Sample Beach Co-Invest I';

  it('is said from the answer: what was recorded, and what the record says beside it', () => {
    const later = {
      code: 'later_total',
      severity: 'warning' as const,
      message: 'A later schedule says less',
      field: null,
      cell: null,
    };
    expect(soldWords('whole', about, { rows: [row({ effect: 'changed' }), row()] })).toBe(
      `Sale recorded: ${about}.`,
    );
    expect(soldWords('part', about, { rows: [row({ findings: [later] }), row()] })).toBe(
      `Sale of a part recorded: ${about}. A later schedule says less.`,
    );
    expect(soldWords('write_off', about, { rows: [row()] })).toBe(`Written off to zero: ${about}.`);
  });

  it('claims nothing that did not happen', () => {
    expect(
      soldWords('whole', about, {
        rows: [row({ effect: 'unchanged' }), row({ effect: 'unchanged' })],
      }),
    ).toBe(`Nothing changed: ${about} is on record as you entered it.`);
    expect(soldWords('whole', about, { rows: [row({ status: 'validated' }), row()] })).toMatch(
      /waits for someone who may approve it/,
    );
  });
});
