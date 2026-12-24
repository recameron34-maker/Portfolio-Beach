import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { BookKind, BookValues, TakeBack } from '@pb/contracts';
import {
  CLIENT,
  CO_INVEST,
  CO_INVEST_TWO,
  PROGRAM,
  bookAs,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import type { Harness } from './harness.js';
import { differences, takeBackAs, takeItBack, wholeBook } from './take-back-kit.js';
import type { TakeBackAs } from './take-back-kit.js';
import { startEmpty } from './whole-kit.js';

/*
 * What later rows were entered under (decision 0041 D39). What an investment is of, who holds it,
 * what its amounts are in and who manages its fund say how every figure given since is read. None
 * of it goes back from under them: a payment of one company would be read as one of another, and
 * euros as dollars.
 */

let h: Harness;
let owner: BookAs;
let back: TakeBackAs;
const by = { asker: 'owner.one', approver: 'head.one' };

beforeAll(async () => {
  h = await startEmpty();
  owner = bookAs(h, 'owner.one');
  back = takeBackAs(h, 'owner.one');
  await takeAndApprove(owner, smallBook);
}, 180_000);
afterAll(async () => {
  await h.close();
});

interface Case {
  /** What is on record: first the record the form corrects. */
  first: readonly GivenRow[];
  /** What the form says of it, found by a word of its name. */
  form: { find: string; values: BookValues };
  /** What a file gives once the form was approved. */
  then: readonly GivenRow[];
  /** What the form would put back, and does once that file was taken back. */
  goesBack: { label: string; now: string | null; before: string | null }[];
}

const HERON = 'Trial Heron Fund II';
const PIER = 'Trial Pier Vehicle';
const ONE: BookValues = {
  investmentNumber: 'SB-041',
  company: 'Trial Alder Works',
  vehicle: CO_INVEST,
};
const investment = (values: BookValues = {}): GivenRow => ({
  kind: 'holding',
  values: { ...ONE, entryDate: '2020-01-31', ...values },
});
const row =
  (kind: BookKind, common: BookValues) =>
  (values: BookValues): GivenRow => ({ kind, values: { ...common, ...values } });
const paid = row('cash_flow', {
  date: '2024-02-15',
  flowType: 'flow_type.contribution',
  amount: '500000.00',
});
const shares = row('security', {
  securityClass: 'Common',
  securityType: 'security_type.common',
  termsFrom: '2024-01-31',
  sharesHeld: '1000',
});
const committed = (client: string): GivenRow => ({
  kind: 'client_commitment',
  values: { client, vehicle: PIER, committed: '900000', commitmentDate: '2024-01-31' },
});
const LOAN = 'deal_type.private_credit';
const EQUITY = 'deal_type.co_invest_equity';
const COMPANY = { label: 'Company', now: 'Trial Birch Works', before: 'Trial Alder Works' };
const NOW_EQUITY = { label: 'Deal type', now: 'Co-investment (equity)', before: 'Direct loan' };
const EURO = { label: 'Currency', now: 'EUR', before: 'USD' };

const cases: Record<string, Case> = {
  'the company of classes of shares that name the investment by its number': {
    first: [investment()],
    form: { find: 'Alder', values: { company: 'Trial Birch Works' } },
    then: [shares({ investmentNumber: 'SB-041' })],
    goesBack: [COMPANY],
  },
  'the company a payment was found by': {
    first: [investment()],
    form: { find: 'Alder', values: { company: 'Trial Birch Works' } },
    then: [paid({ company: 'Trial Birch Works', vehicle: CO_INVEST })],
    goesBack: [COMPANY],
  },
  'the company a quarter was given for': {
    first: [investment()],
    form: { find: 'Alder', values: { company: 'Trial Birch Works' } },
    then: [
      row('quarter', { periodEnd: '2024-03-31', revenueLtm: '7000000.00' })({
        company: 'Trial Birch Works',
      }),
    ],
    goesBack: [COMPANY],
  },
  'the vehicle of a call for money': {
    first: [investment()],
    form: { find: 'Alder', values: { vehicle: CO_INVEST_TWO } },
    then: [
      row('notice', {
        noticeType: 'notice_type.capital_call',
        issueDate: '2024-02-01',
        dueDate: '2024-02-15',
        amount: '250000.00',
      })({ investmentNumber: 'SB-041', vehicle: CO_INVEST_TWO }),
    ],
    goesBack: [{ label: 'Vehicle', now: CO_INVEST_TWO, before: CO_INVEST }],
  },
  'the number that is all a payment says': {
    first: [investment()],
    form: { find: 'Alder', values: { investmentNumber: 'SB-042' } },
    then: [paid({ investmentNumber: 'SB-042' })],
    goesBack: [{ label: 'Investment number', now: 'SB-042', before: 'SB-041' }],
  },
  'the currency of a payment': {
    first: [investment()],
    form: { find: 'Alder', values: { currency: 'EUR' } },
    then: [paid({ investmentNumber: 'SB-041' })],
    goesBack: [{ label: 'Currency', now: 'EUR', before: 'USD' }],
  },
  'that an investment with classes of shares is no loan': {
    first: [investment({ dealType: LOAN })],
    form: { find: 'Alder', values: { dealType: EQUITY } },
    then: [shares(ONE)],
    goesBack: [NOW_EQUITY],
  },
  'that an investment with a plan for its exit is no loan': {
    first: [investment({ dealType: LOAN })],
    form: { find: 'Alder', values: { dealType: EQUITY } },
    then: [
      row('base_case', {
        caseDate: '2020-01-31',
        plannedExit: '2028-03-31',
        exitMultiple: '10',
        moic: '2.0',
        irr: '0.15',
      })(ONE),
    ],
    goesBack: [NOW_EQUITY],
  },
  'the sponsor an investment has through its fund': {
    first: [{ kind: 'fund', values: { fund: HERON, sponsor: 'Example Growth Partners' } }],
    form: { find: 'Heron', values: { sponsor: 'Placeholder Capital' } },
    then: [investment({ fund: HERON })],
    goesBack: [{ label: 'Sponsor', now: 'Placeholder Capital', before: 'Example Growth Partners' }],
  },
  'the currency a client committed to a vehicle in': {
    first: [{ kind: 'vehicle', values: { vehicle: PIER, vehicleType: 'vehicle_type.co_invest' } }],
    form: { find: 'Pier', values: { currency: 'EUR' } },
    then: [committed(CLIENT)],
    goesBack: [{ label: 'Currency', now: 'EUR', before: 'USD' }],
  },
  'the currency the size of a fund was given in': {
    first: [{ kind: 'fund', values: { fund: HERON, sponsor: 'Example Growth Partners' } }],
    form: { find: 'Heron', values: { currency: 'EUR' } },
    then: [
      {
        kind: 'fund',
        values: { fund: HERON, sponsor: 'Example Growth Partners', sizeFinal: '500000000' },
      },
    ],
    goesBack: [EURO],
  },
  'the currency of a commitment, and with it that of the position it is': {
    first: [
      {
        kind: 'commitment',
        values: {
          vehicle: PROGRAM,
          fund: HERON,
          sponsor: 'Example Growth Partners',
          commitmentDate: '2023-01-31',
          committed: '5000000',
        },
      },
    ],
    form: { find: 'Heron', values: { currency: 'EUR' } },
    then: [paid({ vehicle: PROGRAM, fund: HERON })],
    goesBack: [EURO, EURO],
  },
  'the currency of a vehicle, and with it that of what each client committed': {
    first: [
      { kind: 'vehicle', values: { vehicle: PIER, vehicleType: 'vehicle_type.co_invest' } },
      committed(CLIENT),
    ],
    form: { find: 'Pier', values: { currency: 'EUR' } },
    then: [
      { kind: 'client', values: { client: 'Trial Pension Two' } },
      committed('Trial Pension Two'),
    ],
    goesBack: [EURO, EURO],
  },
  'the deal type a new investment has from its vehicle': {
    first: [{ kind: 'vehicle', values: { vehicle: PIER, vehicleType: 'vehicle_type.co_invest' } }],
    form: { find: 'Pier', values: { vehicleType: 'vehicle_type.private_credit' } },
    then: [investment({ vehicle: PIER })],
    goesBack: [{ label: 'Type', now: 'Credit vehicle', before: 'Co-invest fund' }],
  },
};

describe('what later rows were entered under', () => {
  const changesOf = ({ goesBack }: TakeBack): unknown => goesBack.flatMap(({ changes }) => changes);
  /** What a case put in the book and has not taken back itself: the next one starts without it. */
  const left: string[] = [];
  const takeIn = async (
    taking: Promise<{ id: string; status: string; rows: unknown }>,
  ): Promise<string> => {
    const { id, status, rows } = await taking;
    left.unshift(id);
    if (status !== 'promoted') console.error(JSON.stringify(rows).slice(0, 3000));
    expect(status).toBe('promoted');
    return id;
  };
  const takeOut = async (id: string): Promise<void> => {
    await takeItBack(h, id, by);
    left.splice(left.indexOf(id), 1);
  };
  afterEach(async () => {
    for (const id of left.splice(0)) await takeItBack(h, id, by);
  });

  it.each(Object.entries(cases))('stays while they do: %s', async (_name, asked) => {
    const before = await wholeBook(h);
    const first = await takeIn(takeAndApprove(owner, asked.first));
    const kind = asked.first[0]?.kind ?? 'holding';
    const recordId = (await owner.records(kind, `?q=${asked.form.find}`)).items[0]?.id ?? '';
    const form = await takeIn(owner.enter({ kind, recordId, values: asked.form.values }));
    expect(changesOf(await back.show(form))).toEqual(asked.goesBack);
    const later = await takeIn(takeAndApprove(owner, asked.then));

    const shown = await back.show(form);
    expect(shown.stays.map(({ because, fileId }) => [because, fileId])).toEqual([['file', later]]);
    expect(shown.goesBack).toEqual([]);

    await takeOut(later);
    expect(changesOf(await back.show(form))).toEqual(asked.goesBack);
    await takeOut(form);
    await takeOut(first);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('stays while a row of the same file does that was entered under it', async () => {
    const before = await wholeBook(h);
    // Nobody says who manages the fund, until a list does that gives another investment through it.
    const first = await takeIn(takeAndApprove(owner, [investment({ fund: HERON })]));
    const other = { investmentNumber: 'SB-043', company: 'Trial Birch Works', fund: HERON };
    const list = await takeIn(
      takeAndApprove(owner, [investment({ ...other, sponsor: 'Placeholder Capital' })]),
    );
    const sponsor = { label: 'Sponsor', now: 'Placeholder Capital', before: 'Not stated' };
    expect(changesOf(await back.show(list))).toEqual([sponsor, sponsor]);
    const later = await takeIn(takeAndApprove(owner, [paid({ investmentNumber: 'SB-043' })]));
    const shown = await back.show(list);
    expect(shown.stays.map(({ because, fileId }) => [because, fileId])).toEqual([['file', later]]);
    expect(shown.goesBack).toEqual([]);

    for (const id of [later, list, first]) await takeOut(id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it.each<[string, GivenRow, [BookValues, BookValues], GivenRow[]]>([
    [
      'the sponsor an investment has through its fund',
      { kind: 'fund', values: { fund: HERON, sponsor: 'Example Growth Partners' } },
      [{ sponsor: 'Placeholder Capital' }, { sponsor: 'Sample Ridge Partners' }],
      [investment({ fund: HERON })],
    ],
    [
      'the currency a client committed to a vehicle in',
      { kind: 'vehicle', values: { vehicle: PIER, vehicleType: 'vehicle_type.co_invest' } },
      [{ currency: 'EUR' }, { currency: 'GBP' }],
      [committed(CLIENT)],
    ],
  ])('stays also under what another form gave since: %s', async (_name, on, [one, two], then) => {
    const before = await wholeBook(h);
    const first = await takeIn(takeAndApprove(owner, [on]));
    const { kind } = on;
    const find = kind === 'fund' ? 'Heron' : 'Pier';
    const recordId = (await owner.records(kind, `?q=${find}`)).items[0]?.id ?? '';
    const form = await takeIn(owner.enter({ kind, recordId, values: one }));
    const list = await takeIn(takeAndApprove(owner, then));
    const between = await wholeBook(h);
    const other = await takeIn(owner.enter({ kind, recordId, values: two }));

    const { stays, stops } = await back.show(form);
    expect(stays.map(({ because, fileId }) => [because, fileId])).toEqual([['file', list]]);
    expect(stops).not.toBeNull();
    // The other form goes back to what the list was entered under, and nothing of it crosses.
    await takeOut(other);
    expect(differences(between, await wholeBook(h))).toEqual([]);
    for (const id of [list, form, first]) await takeOut(id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('is nothing that was so before', async () => {
    const pier = { vehicle: PIER, vehicleType: 'vehicle_type.co_invest' };
    await takeIn(takeAndApprove(owner, [{ kind: 'vehicle', values: pier }]));
    await takeIn(takeAndApprove(owner, [investment({ vehicle: PIER, currency: 'EUR' })]));
    const recordId = (await owner.records('vehicle', '?q=Pier')).items[0]?.id ?? '';
    const form = await takeIn(
      owner.enter({ kind: 'vehicle', recordId, values: { currency: 'EUR' } }),
    );
    // Nor does it come to be so with a payment, or with another word about the investment.
    await takeIn(takeAndApprove(owner, [paid({ ...ONE, vehicle: PIER, currency: 'EUR' })]));
    const { stays, goesBack } = await back.show(form);
    expect(stays).toEqual([]);
    expect(goesBack.flatMap(({ changes }) => changes)).toEqual([
      { label: 'Currency', now: 'EUR', before: 'USD' },
    ]);
  });
});
