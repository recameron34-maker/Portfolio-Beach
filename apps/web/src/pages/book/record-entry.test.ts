import { describe, expect, it } from 'vitest';
import type { BookFile, BookKind, BookRecord, BookRow } from '@pb/contracts';
import { BOOK_KIND_ORDER } from '@pb/validation';
import { ApiError } from '../../api/client.js';
import {
  candidatesIn,
  enteredWords,
  fieldsNeeded,
  fieldsShown,
  groupsAsked,
  isTouched,
  namesSaid,
  notEnteredWords,
  readForm,
  refusalOf,
  saysTheSame,
  standingAt,
  startOf,
} from './record-entry.js';
import type { Facts, Typed } from './record-entry.js';
import { nameKey } from './book.js';

const NONE = {};

const fund: BookRecord = {
  id: '00000000-0000-4000-8000-000000000001',
  title: 'Example Growth Partners III',
  values: {
    fund: 'Example Growth Partners III',
    sponsor: 'Example Growth Partners',
    vintage: '2021',
    strategy: 'strategy.growth',
    sizeTarget: '750000000.00',
    sizeHardCap: null,
    sizeFinal: '812500000.50',
    currency: 'USD',
  },
  source: 'Entered in the Sponsor fund form',
  updatedAt: '2026-12-21T09:30:00.000Z',
};

const refused = (status: number, detail: string, errors?: { path: string; message: string }[]) =>
  new ApiError({
    type: 'about:blank',
    title: 'Refused',
    status,
    detail,
    request_id: 'test',
    ...(errors === undefined ? {} : { errors }),
  });

describe('a new record in a form', () => {
  it('sends what was typed as the record keeps it, and says nothing of what was left empty', () => {
    const { values, problems } = readForm({
      kind: 'fund',
      record: null,
      fixed: NONE,
      typed: {
        fund: ' Example Growth Partners IV ',
        sponsor: 'Example Growth Partners',
        sizeTarget: '1,000,000,000',
        vintage: '',
      },
    });
    expect(problems).toEqual({});
    expect(values).toEqual({
      fund: 'Example Growth Partners IV',
      sponsor: 'Example Growth Partners',
      sizeTarget: '1000000000',
    });
  });

  it('says beside its field what is needed and what cannot be read', () => {
    const { problems } = readForm({
      kind: 'fund',
      record: null,
      fixed: NONE,
      typed: { fund: 'Example Growth Partners IV', sizeTarget: '1.000.000' },
    });
    expect(problems.sponsor).toBe('This is needed.');
    expect(problems.sizeTarget).toMatch(/^Type the whole amount/);
    expect(Object.keys(problems)).toHaveLength(2);
  });

  it('asks for one of a group on the first field of it', () => {
    const { problems } = readForm({
      kind: 'holding',
      record: null,
      fixed: NONE,
      typed: {
        company: 'Trial Cedar Holdings',
        vehicle: 'Sample Beach Co-Invest I',
        asOf: '2026-09-30',
      },
    });
    expect(problems).toEqual({
      cost: 'Give at least one of Cost, Paid in to date, Value or Commitment.',
    });
  });

  it('takes an investment alone, with a day it began or ended and neither a figure nor its date', () => {
    const sold = {
      company: 'Trial Cedar Holdings',
      vehicle: 'Sample Beach Co-Invest I',
      exitDate: '2024-06-28',
    };
    const form = (typed: Typed, fixed: Facts = NONE) =>
      ({ kind: 'holding', record: null, fixed, typed }) as const;
    expect(fieldsNeeded('holding', NONE, null, sold)).toEqual(new Set(['company', 'vehicle']));
    expect(readForm(form(sold))).toEqual({ values: sold, problems: {} });
    // With one figure it needs the date, and what the page has settled is nothing the form gives.
    expect(readForm(form({ ...sold, distributions: '22,000,000' })).problems).toEqual({
      asOf: 'This is needed.',
      cost: 'Give at least one of Cost, Paid in to date, Value or Commitment.',
    });
    expect(readForm(form({}, { investmentNumber: 'INV-0012' })).problems).toHaveProperty('asOf');
    // A date of figures is there for one, so the form asks for it.
    expect(readForm(form({ ...sold, asOf: '2026-09-30' })).problems).toEqual({
      cost: 'Give at least one of Cost, Paid in to date, Value or Commitment.',
    });
    expect(groupsAsked('holding', NONE)).toEqual([
      'Give at least one of Cost, Paid in to date, Value or Commitment. To add its payments and values later, give its investment date or its exit date instead, and leave As of empty.',
    ]);
  });

  it('counts what the page it opened from has settled, and sends it with the rest', () => {
    const fixed = { investmentNumber: 'INV-0012', vehicle: 'Sample Beach Co-Invest I' };
    expect(fieldsShown('mark', fixed, null).map((field) => field.key)).toEqual([
      'company',
      'fund',
      'asOf',
      'value',
      'currency',
      'method',
      'note',
    ]);
    const { values, problems } = readForm({
      kind: 'mark',
      record: null,
      fixed,
      typed: { asOf: '2026-09-30', value: '(250)' },
    });
    expect(problems).toEqual({});
    expect(values).toEqual({ ...fixed, asOf: '2026-09-30', value: '-250' });
  });

  it('neither asks for nor sends what another fact of the page has settled', () => {
    const fixed = { investmentNumber: 'INV-0012', company: null, fund: null, vehicle: null };
    expect(fieldsShown('mark', fixed, null).map((field) => field.key)).toEqual([
      'asOf',
      'value',
      'currency',
      'method',
      'note',
    ]);
    expect(groupsAsked('mark', fixed)).toEqual([]);
    const { values, problems } = readForm({
      kind: 'mark',
      record: null,
      fixed,
      typed: { asOf: '2026-09-30', value: '250' },
    });
    expect(problems).toEqual({});
    expect(values).toEqual({ investmentNumber: 'INV-0012', asOf: '2026-09-30', value: '250' });
  });

  it('asks a new deal at which stage it is, and one on record no more: the pipeline moves it', () => {
    const keysOf = (record: BookRecord | null): string[] =>
      fieldsShown('deal', NONE, record).map((field) => field.key);
    const asked = keysOf(null);
    expect(asked).toEqual(expect.arrayContaining(['stage', 'note', 'outcome', 'decidedOn']));
    const deal: BookRecord = {
      id: '00000000-0000-4000-8000-0000000000d1',
      title: 'Trial Larch',
      values: { name: 'Trial Larch', stage: 'deal_stage.ic', note: 'Priced too high' },
      source: null,
      updatedAt: null,
    };
    // How it ended is asked once it is over: until then it is passed and closed on its page.
    const ended = ['outcome', 'decidedOn', 'passReason', 'askedAmount', 'receivedAmount'];
    const once = ['stage', 'note'];
    expect(keysOf(deal)).toEqual(asked.filter((key) => ![...once, ...ended].includes(key)));
    const values = { ...deal.values, stage: 'deal_stage.passed', outcome: 'deal_outcome.passed' };
    expect(keysOf({ ...deal, values })).toEqual(asked.filter((key) => !once.includes(key)));
  });

  it('asks for a cash flow in one way, a type and an amount, and needs the amount', () => {
    const shown = fieldsShown('cash_flow', NONE, null).map((field) => field.key);
    expect(shown).toContain('flowType');
    expect(shown).toContain('amount');
    expect(shown).not.toContain('contribution');
    expect([...fieldsNeeded('cash_flow', NONE, null)].sort()).toEqual(['amount', 'date']);
    expect(groupsAsked('cash_flow', NONE)).toEqual([
      'Give at least one of Investment number, Company or Sponsor fund.',
    ]);
    const { problems } = readForm({ kind: 'cash_flow', record: null, fixed: NONE, typed: {} });
    expect(problems).toEqual({
      date: 'This is needed.',
      amount: 'This is needed.',
      investmentNumber: 'Give at least one of Investment number, Company or Sponsor fund.',
    });
  });

  it('needs what the page it opens from has to be told, besides what the kind needs', () => {
    const terms = {
      kind: 'security',
      record: null,
      fixed: { securityClass: 'Series B Preferred', securityType: 'security_type.preferred' },
      asks: { termsFrom: 'The day the terms changed.' },
    } as const;
    const typed = { investmentNumber: 'INV-0012', dividendRate: '9' };
    expect(readForm({ ...terms, typed }).problems).toEqual({ termsFrom: 'This is needed.' });
    expect(readForm({ ...terms, typed: { ...typed, termsFrom: '2025-06-30' } }).problems).toEqual(
      {},
    );
    expect(readForm({ ...terms, asks: undefined, typed }).problems).toEqual({});
  });

  it('asks a record that is new for the day it began, and one on record for nothing of the kind', () => {
    expect([...fieldsNeeded('deal', NONE, null)]).toEqual(['name', 'sponsor', 'receivedDate']);
    expect([...fieldsNeeded('client_commitment', NONE, null)]).toContain('commitmentDate');
    const either = 'Give at least one of Commitment date or As of.';
    expect(groupsAsked('commitment', NONE)).toEqual([either]);
    const typed = {
      vehicle: 'Sample Beach Co-Invest I',
      fund: 'Example Growth Partners III',
      committed: '20,000,000',
    };
    const commitment = { kind: 'commitment', fixed: NONE } as const;
    expect(readForm({ ...commitment, record: null, typed }).problems).toEqual({
      commitmentDate: either,
    });
    expect(
      readForm({ ...commitment, record: null, typed: { ...typed, asOf: '2026-09-30' } }).problems,
    ).toEqual({});
    const undated: BookRecord = {
      ...fund,
      values: {
        vehicle: 'Sample Beach Co-Invest I',
        fund: 'Example Growth Partners III',
        committed: '20000000.00',
      },
    };
    expect(
      readForm({ ...commitment, record: undated, typed: { committed: '22,000,000' } }),
    ).toEqual({ values: { committed: '22000000' }, problems: {} });
  });

  it('keeps the column a flow is recorded in when that flow is changed', () => {
    const flow: BookRecord = {
      ...fund,
      title: 'Trial Cedar Holdings, Mar 15, 2026',
      values: { date: '2026-03-15', company: 'Trial Cedar Holdings', contribution: '-250000.00' },
    };
    const shown = fieldsShown('cash_flow', NONE, flow).map((field) => field.key);
    expect(shown).toContain('contribution');
    expect(shown).not.toContain('fee');
    expect(
      readForm({
        kind: 'cash_flow',
        record: flow,
        fixed: NONE,
        typed: { ...startOf('cash_flow', flow), contribution: '-260,000' },
      }),
    ).toEqual({ values: { contribution: '-260000' }, problems: {} });
  });

  it.each(BOOK_KIND_ORDER.map((kind) => [kind]))('says what an empty %s needs', (kind) => {
    const { values, problems } = readForm({ kind, record: null, fixed: NONE, typed: {} });
    expect(values).toEqual({});
    expect(Object.keys(problems).length).toBeGreaterThan(0);
  });
});

describe('a change of a record in a form', () => {
  const start = startOf('fund', fund);

  it('opens with the record as it stands, ready to be typed over', () => {
    expect(start).toMatchObject({
      fund: 'Example Growth Partners III',
      sizeTarget: '750,000,000',
      sizeHardCap: '',
      sizeFinal: '812,500,000.50',
      strategy: 'strategy.growth',
    });
  });

  it('sends only what changed, and a field that was emptied as a gap', () => {
    const { values, problems } = readForm({
      kind: 'fund',
      record: fund,
      fixed: NONE,
      typed: { ...start, sizeTarget: '750000000', vintage: '2022', strategy: '' },
    });
    expect(problems).toEqual({});
    // The target is the same figure without its separators.
    expect(values).toEqual({ vintage: '2022', strategy: null });
    expect(isTouched(start, { ...start, vintage: '2022' })).toBe(true);
    expect(isTouched(start, { ...start })).toBe(false);
  });

  it('will not empty what a record cannot be without', () => {
    const { problems } = readForm({
      kind: 'fund',
      record: fund,
      fixed: NONE,
      typed: { ...start, sponsor: '  ' },
    });
    expect(problems).toEqual({ sponsor: 'This is needed.' });
  });

  it('leaves alone what it was not asked to change, however fine the figure on record is', () => {
    const fine: BookRecord = {
      ...fund,
      values: { ...fund.values, sizeTarget: '750000000.123' },
    };
    const { values, problems } = readForm({
      kind: 'fund',
      record: fine,
      fixed: NONE,
      typed: { ...startOf('fund', fine), vintage: '2022' },
    });
    expect(problems).toEqual({});
    expect(values).toEqual({ vintage: '2022' });
  });
});

describe('the figures of a date', () => {
  const holding: BookRecord = {
    id: '00000000-0000-4000-8000-000000000003',
    title: 'Trial Cedar Holdings, Sample Beach Co-Invest I',
    values: {
      investmentNumber: 'T-101',
      company: 'Trial Cedar Holdings',
      vehicle: 'Sample Beach Co-Invest I',
      currency: 'USD',
      asOf: '2026-09-30',
      cost: '3250000.00',
      value: '4700000.00',
      note: 'As the sponsor states it',
    },
    source: null,
    updatedAt: null,
  };
  const read = (typed: Record<string, string>): ReturnType<typeof readForm> =>
    readForm({ kind: 'holding', record: holding, fixed: NONE, typed });

  it('stay with that date: another one starts without them, and none is carried over', () => {
    const at = standingAt('holding', holding, { asOf: '2026-12-31' });
    expect(startOf('holding', at)).toMatchObject({
      company: 'Trial Cedar Holdings',
      currency: 'USD',
      cost: '',
      value: '',
      note: '',
    });
    expect(read({ asOf: '2026-12-31' }).problems).toEqual({
      cost: 'Give at least one of Cost, Paid in to date, Value or Commitment.',
    });
    // Only what was typed for the new date is sent for it.
    expect(read({ asOf: '2026-12-31', value: '4,900,000' })).toEqual({
      values: { asOf: '2026-12-31', value: '4900000' },
      problems: {},
    });
  });

  it('are those of the whole fund where the record is what a fund holds', () => {
    const held: BookRecord = {
      ...holding,
      values: {
        fund: 'Example Growth Partners III',
        company: 'Trial Cedar Holdings',
        asOf: '2026-09-30',
        cost: '120000000.00',
        value: '180000000.00',
        ownership: '0.62',
        currency: 'USD',
      },
    };
    expect(
      startOf('fund_holding', standingAt('fund_holding', held, { asOf: '2026-12-31' })),
    ).toEqual(
      expect.objectContaining({
        company: 'Trial Cedar Holdings',
        cost: '',
        value: '',
        ownership: '',
      }),
    );
  });

  it('come back when the date does, and while no date is given', () => {
    for (const asOf of ['2026-09-30', ''])
      expect(standingAt('holding', holding, { asOf })).toBe(holding);
    expect(standingAt('holding', holding, {})).toBe(holding);
    // A sponsor has no figures of a date, and a value is one date's record itself.
    expect(standingAt('fund', fund, { asOf: '2026-12-31' })).toBe(fund);
    expect(standingAt('mark', holding, { asOf: '2026-12-31' })).toBe(holding);
  });

  it('are not asked for when something else of a record without any is changed', () => {
    const bare: BookRecord = {
      ...holding,
      values: { ...holding.values, asOf: null, cost: null, value: null, note: null },
    };
    const typed = { entryDate: '2025-02-28' };
    expect(readForm({ kind: 'holding', record: bare, fixed: NONE, typed })).toEqual({
      values: typed,
      problems: {},
    });
    expect([...fieldsNeeded('holding', NONE, bare)]).toEqual(['company', 'vehicle']);
    expect([...fieldsNeeded('holding', NONE, holding)]).toEqual(['company', 'vehicle', 'asOf']);
  });
});

describe('a name that is close to one on record', () => {
  const other: BookRecord = {
    ...fund,
    id: '00000000-0000-4000-8000-000000000002',
    title: 'Trial Harbor II',
    values: { ...fund.values, fund: 'Trial Harbor II' },
  };

  it('finds the records the refusal names', () => {
    const said =
      '"Example Growth Prtnrs III" is close to Example Growth Partners III. Say whether it is the same fund or a new one.';
    expect(candidatesIn(said, 'fund', [other, fund])).toEqual([fund]);
    expect(candidatesIn('This amount is too large.', 'fund', [other, fund])).toEqual([]);
  });

  it('does not take the name that was typed for one of them', () => {
    const typed = { ...other, values: { fund: 'Example Growth' } };
    const said = '"Example Growth" is close to Example Growth Partners III. Say which it is.';
    // "Example Growth" stands in the longer name as well, but not as a name of its own.
    expect(candidatesIn(said, 'fund', [typed, fund])).toEqual([fund]);
  });

  it('sends the answer with the name it is about, and forgets it once the name is typed over', () => {
    const said = { [nameKey('fund', 'Example Growth Partners IV')]: null };
    expect(namesSaid('commitment', { fund: 'Example Growth Partners IV ' }, said)).toEqual([
      { party: 'fund', name: 'Example Growth Partners IV', recordId: null },
    ]);
    expect(namesSaid('commitment', { fund: 'Example Growth Partners V' }, said)).toEqual([]);
  });
});

describe('a refusal', () => {
  const shown = fieldsShown('commitment', NONE, null);

  it('stands beside the fields it is about', () => {
    const error = refused(400, 'Some of what was entered needs another look.', [
      { path: 'values.committed', message: 'Commitment is missing.' },
      { path: 'values.fund', message: '"Example Fnd" is close to Example Fund' },
      { path: 'values.fund', message: 'A fund needs a sponsor.' },
    ]);
    expect(refusalOf(error, shown)).toEqual({
      fields: {
        committed: 'Commitment is missing.',
        fund: '"Example Fnd" is close to Example Fund. A fund needs a sponsor.',
      },
      reason: null,
      rest: [],
    });
  });

  it('is said for the whole form when its field is not in it', () => {
    const fixed = fieldsShown('commitment', { vehicle: 'Sample Beach Co-Invest I' }, null);
    const error = refused(400, 'Some of what was entered needs another look.', [
      { path: 'values.vehicle', message: 'This vehicle cannot be used here.' },
      { path: 'values', message: 'Give one of these: value, paid in to date' },
    ]);
    expect(refusalOf(error, fixed)).toEqual({
      fields: {},
      reason: null,
      rest: ['This vehicle cannot be used here.', 'Give one of these: value, paid in to date.'],
    });
  });

  it('asks why, when only that is missing', () => {
    const error = refused(422, 'This changes a value that is locked.', [
      { path: 'reason', message: 'Say why the locked value changes.' },
    ]);
    expect(refusalOf(error, shown)).toEqual({
      fields: {},
      reason: 'Say why the locked value changes.',
      rest: [],
    });
  });

  it('says what looks like a slip beside its field, and that it can be saved as it is', () => {
    const doubt = 'This says that one EUR was worth 0.92 US dollars.';
    const sure = 'If it is right as it is, save it as typed.';
    const error = refused(422, doubt, [
      { path: 'values.dollars', message: doubt },
      { path: 'confirmed', message: sure },
    ]);
    const refusal = refusalOf(error, fieldsShown('exchange_rate', {}, null));
    expect(refusal).toEqual({
      fields: { dollars: doubt },
      reason: null,
      confirm: sure,
      rest: [],
    });
    // Once its form is closed there is nothing left to save as it was typed.
    expect(notEnteredWords('Add exchange rate', error, refusal)).toBe(
      `Add exchange rate: nothing was saved. ${doubt}`,
    );
  });

  it('stands while its field says the same, however it is written', () => {
    const same = (key: string, sent: string | undefined, now: string | undefined): boolean =>
      saysTheSame(
        'exchange_rate',
        key,
        sent === undefined ? {} : { [key]: sent },
        now === undefined ? {} : { [key]: now },
      );
    expect(same('dollars', '0.92', '0.9200')).toBe(true);
    expect(same('dollars', '0.92', '0.93')).toBe(false);
    expect(same('dollars', '0.92', '')).toBe(false);
    expect(same('dollars', 'about 1', 'about one')).toBe(false);
    expect(same('note', undefined, ' ')).toBe(true);
    expect(same('note', undefined, 'As the bank wrote it')).toBe(false);
  });

  it('says what else went wrong in the words every page uses', () => {
    expect(refusalOf(refused(403, 'This needs one of: operations'), shown).rest).toEqual([
      'Your role cannot do this. This needs one of: operations',
    ]);
    expect(refusalOf(new TypeError('Failed to fetch'), shown).rest).toEqual([
      'The portal did not answer. Check your connection, then try again.',
    ]);
    const odd = refused(400, 'Invalid body', [
      { path: 'names.0.recordId', message: 'Invalid UUID' },
    ]);
    expect(refusalOf(odd, shown).rest).toHaveLength(1);
    expect(refusalOf(odd, shown).rest[0]).toMatch(/not valid/);
  });
});

describe('what is said of a form that was closed by then', () => {
  const of = (error: unknown): string =>
    notEnteredWords('Trial Cedar, Inc.', error, refusalOf(error, [{ key: 'name' }]));

  it('is that nothing was saved, and each reason the portal gave', () => {
    const errors = [
      { path: 'values.name', message: 'Name is missing' },
      { path: 'reason', message: 'Say why the locked value changes.' },
      { path: 'values', message: 'Give at least one of cost and value' },
    ];
    expect(of(refused(422, 'Some of it needs another look.', errors))).toBe(
      'Trial Cedar, Inc.: nothing was saved. Name is missing. Say why the locked value changes. Give at least one of cost and value.',
    );
  });

  it('is only what is known when no answer came back', () => {
    expect(of(new Error('It is not known whether that was done.'))).toBe(
      'Trial Cedar, Inc. It is not known whether that was done.',
    );
  });
});

describe('what a form did', () => {
  const row = (kind: BookKind, change: Partial<BookRow>): Pick<BookFile, 'rows'> => ({
    rows: [
      {
        id: 'row',
        sheet: 'form',
        row: 1,
        kind,
        title: 'Example Growth Partners III',
        values: { currency: 'USD' },
        links: [],
        effect: 'new',
        changes: [],
        findings: [],
        status: 'promoted',
        ...change,
      },
    ],
  });

  it('does not ask again what the person has answered', () => {
    const doubt =
      'It looks like how many EUR one US dollar bought: if it is, write 1 divided by it.';
    const other = 'The day is later than today.';
    const finding = { severity: 'warning' as const, cell: null };
    const file = row('exchange_rate', {
      title: 'EUR, Mar 31, 2025',
      findings: [
        { ...finding, code: 'wrong_way_round', field: 'dollars', message: doubt },
        { ...finding, code: 'later_than_today', field: 'date', message: other },
      ],
    });
    const added = 'Exchange rate added: EUR, Mar 31, 2025.';
    const sent = { dollars: '0.92' };
    expect(enteredWords('exchange_rate', file, sent, false)).toBe(`${added} ${doubt} ${other}`);
    const answered = [`${doubt} And one more.`];
    expect(enteredWords('exchange_rate', file, sent, false, answered)).toBe(`${added} ${other}`);
  });

  it('names what was added, and says what was filled in for it', () => {
    expect(enteredWords('fund', row('fund', {}), { fund: 'x' }, false)).toBe(
      'Sponsor fund added: Example Growth Partners III.',
    );
    // A name that ends in a period of its own gets no second one.
    const own = row('fund', { title: 'Sample Quarry Credit Fund II, L.P.' });
    expect(enteredWords('fund', own, { fund: 'x' }, false)).toBe(
      'Sponsor fund added: Sample Quarry Credit Fund II, L.P.',
    );
    const assumed = row('vehicle', {
      findings: [
        {
          code: 'vehicle_type_assumed',
          severity: 'warning',
          message: 'No type is given: Co-invest fund is used',
          field: 'vehicleType',
          cell: null,
        },
      ],
    });
    expect(enteredWords('vehicle', assumed, { vehicle: 'x' }, false)).toBe(
      'Vehicle added: Example Growth Partners III. No type is given: Co-invest fund is used.',
    );
  });

  it('says what a change was and is, and what stayed as it was', () => {
    const file = row('fund', {
      effect: 'changed',
      changes: [
        { label: 'Target size', field: 'sizeTarget', before: '750000000', after: '800000000' },
        { label: 'Vintage', field: 'vintage', before: null, after: '2021' },
      ],
    });
    expect(
      enteredWords(
        'fund',
        file,
        { sizeTarget: '800000000', vintage: '2021', currency: null },
        true,
      ),
    ).toBe(
      'Sponsor fund changed: Example Growth Partners III. Target size from $750,000,000 to $800,000,000. Vintage from no value to 2021. Currency stays as it was.',
    );
  });

  it('ends a changed text that ends in a period of its own with no second one', () => {
    const file = row('fund', {
      effect: 'changed',
      changes: [
        {
          label: 'Fund',
          field: 'fund',
          before: 'Sample Quarry Credit Fund II',
          after: 'Sample Quarry Credit Fund II, L.P.',
        },
      ],
    });
    expect(enteredWords('fund', file, { fund: 'x' }, true)).toBe(
      'Sponsor fund changed: Example Growth Partners III. Fund from Sample Quarry Credit Fund II to Sample Quarry Credit Fund II, L.P.',
    );
  });

  const kept = (field: string, message: string): BookRow['findings'][number] => ({
    code: 'kept',
    severity: 'note',
    message,
    field,
    cell: null,
  });

  it('says a thing once: a date in the label of its figure, and why a value was kept', () => {
    const file = row('holding', {
      title: 'Trial Cedar Holdings',
      effect: 'changed',
      changes: [
        { label: 'Value at Dec 31, 2026', field: 'value', before: null, after: '4900000.00' },
      ],
      findings: [kept('investmentNumber', 'An investment always has a number, so it is kept.')],
    });
    const sent = { investmentNumber: null, asOf: '2026-12-31', value: '4900000' };
    expect(enteredWords('holding', file, sent, true)).toBe(
      'Holding changed: Trial Cedar Holdings. Value at Dec 31, 2026 from no value to $4,900,000. An investment always has a number, so it is kept.',
    );
  });

  it('says why nothing changed when the record kept what was asked to go', () => {
    const file = row('holding', {
      title: 'Trial Cedar Holdings',
      effect: 'unchanged',
      findings: [kept('entryDate', 'Investment date: the one on record is kept.')],
    });
    expect(enteredWords('holding', file, { entryDate: null }, true)).toBe(
      'Nothing changed on Trial Cedar Holdings. Investment date: the one on record is kept.',
    );
  });

  it('says that a record was as it was entered', () => {
    expect(enteredWords('fund', row('fund', { effect: 'unchanged' }), { fund: 'x' }, false)).toBe(
      'Nothing changed: Example Growth Partners III is on record as you entered it.',
    );
  });

  it('does not say that something is on record while it waits for someone', () => {
    for (const file of [{ rows: [] }, row('mark', { status: 'validated' })])
      expect(enteredWords('mark', file, { value: '1' }, false)).toBe(
        'What you entered is kept, and waits for someone who may approve it. It is not on record yet.',
      );
  });
});
