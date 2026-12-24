import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bookSaleStart,
  capitalNoticePage,
  cashFlowPage,
  investmentDetail,
  investmentPage,
  partsSoldView,
  vehicleDetail,
  vehicleList,
} from '@pb/contracts';
import type { BookFile, BookSaleBody, InvestmentDetail, PartsSoldView } from '@pb/contracts';
import { bookAs, changesOf, countOf, eventsOf, rowsReader, takeAndApprove } from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * A sale recorded in the app (decision 0041, D27; docs/08 section 27): the rows it leaves are the
 * ones a file would have written, staged and approved together, and every figure after it is the
 * one worked out by hand.
 *
 * Every position but the last is the same: 10,000,000 paid in on 2022-05-31 and worth 14,000,000
 * on 2025-03-31. Today is 2025-06-30.
 */

const VEHICLE = 'Trial Harbor Co-Invest';
const SPONSOR = 'Example Growth Partners';
const Q1 = '2025-03-31';
const TODAY = '2025-06-30';

/** What each position is for. A test never looks at another's. */
const NAMES = {
  paid: ['TS-001', 'Trial Cedar Holdings'],
  owed: ['TS-002', 'Trial Birch Clinics'],
  half: ['TS-003', 'Trial Fern Logistics'],
  halfValued: ['TS-004', 'Trial Alder Works'],
  equal: ['TS-005', 'Trial Maple Foods'],
  writtenOff: ['TS-006', 'Trial Rowan Labs'],
  lockedDay: ['TS-007', 'Trial Aspen Systems'],
  onRecord: ['TS-008', 'Trial Linden Care'],
  paidBefore: ['TS-009', 'Trial Hazel Freight'],
  refused: ['TS-010', 'Trial Willow Data'],
  stated: ['TS-011', 'Trial Poplar Foods'],
  quarter: ['TS-012', 'Trial Juniper Tools'],
  fromFile: ['TS-013', 'Trial Spruce Health'],
  gaps: ['TS-014', 'Trial Laurel Parts'],
  nothing: ['TS-015', 'Trial Sorrel Games'],
  corrected: ['TS-016', 'Trial Yarrow Homes'],
  early: ['TS-017', 'Trial Clover Dental'],
  inTurn: ['TS-018', 'Trial Thistle Rail'],
  lost: ['TS-019', 'Trial Nettle Air'],
  beforeValue: ['TS-021', 'Trial Bramble Print'],
  beforeTotals: ['TS-022', 'Trial Heather Farms'],
  costOnly: ['TS-023', 'Trial Sedge Water'],
  replaced: ['TS-024', 'Trial Tansy Glass'],
  notYet: ['TS-025', 'Trial Mallow Paper'],
  outOfTurn: ['TS-026', 'Trial Larch Motors'],
} as const;
type Name = keyof typeof NAMES;

const opened = ([investmentNumber, company]: readonly [string, string]): GivenRow[] => [
  {
    kind: 'holding',
    values: {
      investmentNumber,
      company,
      vehicle: VEHICLE,
      sponsor: SPONSOR,
      dealType: 'deal_type.co_invest_equity',
      entryDate: '2022-05-31',
      asOf: Q1,
      value: '14000000.00',
    },
  },
  {
    kind: 'cash_flow',
    values: {
      investmentNumber,
      date: '2022-05-31',
      flowType: 'flow_type.contribution',
      amount: '10000000.00',
    },
  },
];

const book: readonly GivenRow[] = [
  { kind: 'vehicle', values: { vehicle: VEHICLE, vehicleType: 'vehicle_type.co_invest' } },
  ...Object.values(NAMES).flatMap(opened),
  {
    kind: 'commitment',
    values: {
      vehicle: VEHICLE,
      fund: 'Example Growth Partners III',
      sponsor: SPONSOR,
      committed: '20000000.00',
      commitmentDate: '2021-01-15',
      asOf: Q1,
      paidIn: '12000000.00',
      distributions: '1000000.00',
      value: '15000000.00',
    },
  },
];

/** What a refusal says, by the field of the form it is beside. */
type Said = Record<string, string>;

describe('a sale recorded in the app', () => {
  let h: Harness;
  let ops: BookAs;
  let approver: BookAs;
  const ids = new Map<string, string>();
  const idOf = (name: Name): string => ids.get(NAMES[name][0])!;

  const get = async (path: string, query: Record<string, string> = {}, who = 'ops.one') =>
    (await h.http().get(`/api/v1${path}`).query(query).set('authorization', h.as(who)).expect(200))
      .body as unknown;
  const pageOf = async (name: Name, asOf = TODAY): Promise<InvestmentDetail> =>
    investmentDetail.parse(await get(`/investments/${idOf(name)}`, { asOf }));
  const figuresOf = async (name: Name, asOf = TODAY) => {
    const { nav, grossMoic, isActive } = await pageOf(name, asOf);
    return { nav, grossMoic, isActive };
  };
  const partsOf = async (asOf = TODAY): Promise<PartsSoldView> =>
    partsSoldView.parse(await get('/analytics/parts-sold', { asOf }));
  const noticesOf = async (name: Name) =>
    capitalNoticePage
      .parse(await get('/capital-notices'))
      .items.filter((n) => n.investmentId === idOf(name));
  const flowsOf = async (name: Name) =>
    cashFlowPage.parse(await get('/cash-flows', { investmentId: idOf(name), limit: '50' })).items;

  const sell = (
    name: Name,
    sort: BookSaleBody['sort'],
    values: BookSaleBody['values'],
    more: Partial<BookSaleBody> = {},
    who = ops,
  ): Promise<BookFile> => who.sell({ investmentId: idOf(name), sort, values, ...more });
  const refused = async (
    name: Name,
    sort: BookSaleBody['sort'],
    values: BookSaleBody['values'],
    more: Partial<BookSaleBody> = {},
    { who = ops, status = 400 } = {},
  ): Promise<Said> => {
    const res = await who
      .post('sales', { investmentId: idOf(name), sort, values, ...more })
      .expect(status);
    const { errors = [] } = res.body as { errors?: { path: string; message: string }[] };
    return Object.fromEntries(errors.map(({ path, message }) => [path, message]));
  };
  /** What the rows of a sale tell the person who recorded it. */
  const newsOf = (file: BookFile): string[] =>
    file.rows.flatMap((row) => row.findings.map(({ message }) => message));
  /** The rows of a sale, one line each: what it is, whether it is new, and what it changes. */
  const said = (file: BookFile): string[] =>
    file.rows.map((row) => [row.kind, row.status, row.effect, ...changesOf(row)].join(', '));

  beforeAll(async () => {
    h = await startHarness({ emptyBook: true, bookReader: rowsReader });
    ops = bookAs(h, 'ops.one');
    approver = bookAs(h, 'head.one');
    await takeAndApprove(ops, book);
    const page = investmentPage.parse(await get('/investments', { limit: '200', asOf: TODAY }));
    for (const { id, investmentNumber } of page.items) ids.set(investmentNumber, id);
  });
  afterAll(async () => {
    await h.close();
  });

  describe('of all of it', () => {
    it('is an exit date and the money, when all of it came on the day', async () => {
      const file = await sell('paid', 'whole', { soldOn: '2025-06-10', received: '16000000' });
      expect(file).toMatchObject({ source: 'entry', fileName: 'Sale form', status: 'promoted' });
      expect(said(file)).toEqual([
        'holding, promoted, changed, Exit date: none to 2025-06-10',
        'cash_flow, promoted, new',
      ]);
      expect(await figuresOf('paid', '2025-06-09')).toEqual({
        nav: '14000000',
        grossMoic: '1.4',
        isActive: true,
      });
      // 16.0 back on 10.0, and nothing is owed.
      expect(await figuresOf('paid')).toEqual({ nav: '0', grossMoic: '1.6', isActive: false });
      expect((await flowsOf('paid'))[0]).toMatchObject({
        date: '2025-06-10',
        flowType: 'flow_type.distribution',
        amount: '16000000',
        source: 'Entered in the Sale form',
      });
      expect(await noticesOf('paid')).toEqual([]);
    });

    it('leaves one event for each record it wrote, and one for the form', async () => {
      const [flow] = await flowsOf('paid');
      const written = await eventsOf(h, idOf('paid'));
      const ofSale = ({ action }: { action: string }): boolean =>
        !['investment.create', 'investment.read'].includes(action);
      expect(written.filter(ofSale).map((e) => e.action)).toEqual(['investment.update']);
      expect((await eventsOf(h, flow!.id)).map((e) => [e.action, e.reason])).toEqual([
        ['cash_flow.create', 'entered in the Sale form'],
      ]);
      const entered = await h.runtime.db.query<{ details: object }>(
        "select details from audit.event where action = 'intake.enter' order by id desc limit 1",
      );
      expect(entered[0]?.details).toEqual({ fileName: 'Sale form', kind: 'holding', rows: 2 });
    });

    it('is worth what is still owed until that comes, and its payment settles the notice', async () => {
      const file = await sell('owed', 'whole', {
        soldOn: '2025-05-20',
        received: '14600000',
        receivedOn: '2025-05-23',
        toCome: '1400000',
        expectedOn: '2025-12-31',
      });
      expect(said(file)).toEqual([
        'holding, promoted, changed, Exit date: none to 2025-05-20',
        'cash_flow, promoted, new',
        'notice, promoted, new',
        'mark, promoted, new',
      ]);
      // Sold for 16.0, of which nothing had come on the day.
      expect(await figuresOf('owed', '2025-05-20')).toEqual({
        nav: '16000000',
        grossMoic: '1.6',
        isActive: false,
      });
      expect(await figuresOf('owed')).toEqual({
        nav: '1400000',
        grossMoic: '1.6',
        isActive: false,
      });
      const [notice] = await noticesOf('owed');
      expect(notice).toMatchObject({
        noticeType: 'notice_type.distribution',
        amount: '1400000.00',
        dueDate: '2025-12-31',
        state: 'Extracted',
      });

      await ops.enter({
        kind: 'cash_flow',
        values: {
          investmentNumber: NAMES.owed[0],
          date: TODAY,
          flowType: 'flow_type.distribution',
          amount: '1400000',
        },
      });
      expect(await figuresOf('owed')).toEqual({ nav: '0', grossMoic: '1.6', isActive: false });
      expect((await noticesOf('owed'))[0]).toMatchObject({ state: 'Reconciled' });
    });

    it('keeps the notice open when what is still to come is as much as what came', async () => {
      await sell('equal', 'whole', {
        soldOn: '2025-06-02',
        received: '8000000',
        receivedOn: '2025-06-05',
        toCome: '8000000',
        expectedOn: '2025-07-31',
      });
      expect((await noticesOf('equal'))[0]).toMatchObject({
        issueDate: '2025-06-06',
        state: 'Extracted',
      });
      expect(await figuresOf('equal')).toEqual({
        nav: '8000000',
        grossMoic: '1.6',
        isActive: false,
      });
    });

    it('is a loss when nothing came and nothing will', async () => {
      const values = { soldOn: '2025-06-12', received: '0' };
      // A person who does not know yet what comes has not said that it is lost.
      expect(await refused('nothing', 'whole', values)).toEqual({
        'values.toCome':
          'Nothing came, and nothing is said to be on its way. Give what is still to come, or 0 when it was sold for nothing.',
      });
      const file = await sell('nothing', 'whole', { ...values, toCome: '0' });
      expect(said(file)).toEqual([
        'holding, promoted, changed, Exit date: none to 2025-06-12',
        'mark, promoted, new',
      ]);
      expect(await figuresOf('nothing')).toEqual({ nav: '0', grossMoic: '0', isActive: false });
    });

    it('changes a value locked for that day only with an approver and a reason', async () => {
      await ops.enter({
        kind: 'mark',
        values: { investmentNumber: NAMES.lockedDay[0], asOf: '2025-06-20', value: '15000000' },
      });
      const values = {
        soldOn: '2025-06-20',
        received: '10000000',
        toCome: '2000000',
        expectedOn: '2025-09-30',
      };
      const before = await countOf(h, 'mon.cash_flow');
      await refused('lockedDay', 'whole', values, {}, { status: 403 });
      expect(
        await refused('lockedDay', 'whole', values, {}, { who: approver, status: 422 }),
      ).toEqual({
        reason: expect.stringContaining('locked') as string,
      });
      expect(await countOf(h, 'mon.cash_flow')).toBe(before);
      expect(await figuresOf('lockedDay')).toMatchObject({ nav: '15000000', isActive: true });

      const reason = 'Sold on the day of its last value';
      await sell('lockedDay', 'whole', values, { reason }, approver);
      expect(await figuresOf('lockedDay')).toEqual({
        nav: '2000000',
        grossMoic: '1.2',
        isActive: false,
      });
    });
  });

  describe('of a part', () => {
    it('leaves the rest at its own cost, and says what the part made', async () => {
      const start = await ops.saleStart(idOf('half'), '2025-06-16');
      expect(start).toMatchObject({
        investmentNumber: 'TS-003',
        costHeld: '10000000',
        costStatedOn: null,
        valueBefore: { asOf: Q1, amount: '14000000' },
        valueOnDay: null,
        valueAfter: null,
        payments: [],
        notices: [],
        partsSold: [],
        hasClasses: false,
      });
      const file = await sell('half', 'part', {
        soldOn: '2025-06-16',
        shareSold: '0.5',
        costSold: '5000000',
        received: '7000000',
        toCome: '1000000',
        expectedOn: '2025-12-15',
      });
      expect(said(file)).toEqual([
        'holding, promoted, changed, ' +
          'Cost at Jun 16, 2025: none to 5000000.00, ' +
          'Part sold at Jun 16, 2025: none to 0.5, ' +
          'Cost of the part sold at Jun 16, 2025: none to 5000000.00',
        'cash_flow, promoted, new',
        'notice, promoted, new',
      ]);
      const page = await pageOf('half');
      // 14.0 before it, less the 7.0 that came: no value of what is left was given.
      expect(page).toMatchObject({
        nav: '7000000',
        grossMoic: '1.4',
        isActive: true,
        exitDate: null,
      });
      expect(page.stillAtCost).toEqual({ amount: '5000000', statedOn: '2025-06-16' });
      expect(page.partsSold).toEqual([
        {
          id: expect.any(String) as string,
          soldOn: '2025-06-16',
          shareSold: '0.5',
          costSold: '5000000',
          costLeft: '5000000',
          received: '7000000',
          toCome: '1000000',
          proceeds: '8000000',
          gain: '3000000',
          multiple: '1.6',
          noMultiple: null,
        },
      ]);
      // It is our own record of the sale, and no statement of anybody's to set ours beside.
      expect(page.statements).toEqual([]);
      expect((await pageOf('half', '2025-06-15')).partsSold).toEqual([]);
      expect((await pageOf('half', '2025-06-15')).stillAtCost).toEqual({
        amount: '10000000',
        statedOn: null,
      });
    });

    it('is worth what is left and what is still to come, when a value of it is given', async () => {
      await sell('halfValued', 'part', {
        soldOn: '2025-06-16',
        shareSold: '0.5',
        costSold: '5000000',
        received: '7000000',
        toCome: '1000000',
        expectedOn: '2025-12-15',
        valueLeft: '8000000',
      });
      // 8.0 for the half still held and 1.0 owed, with 7.0 back, on 10.0 paid in.
      expect(await figuresOf('halfValued')).toEqual({
        nav: '9000000',
        grossMoic: '1.6',
        isActive: true,
      });
    });

    it('stands beside the others under what was sold, added up to the cent', async () => {
      const { items, together } = await partsOf();
      const mine = items.filter((i) => ['TS-003', 'TS-004'].includes(i.investmentNumber));
      expect(mine.map((i) => [i.investmentNumber, i.stillAtCost, i.nav, i.multiple])).toEqual([
        ['TS-003', '5000000', '7000000', '1.6'],
        ['TS-004', '5000000', '9000000', '1.6'],
      ]);
      expect(together).toEqual({
        count: items.length,
        withProceeds: 2,
        costSold: '10000000',
        received: '14000000',
        toCome: '2000000',
        proceeds: '16000000',
        gain: '6000000',
        multiple: '1.6',
      });
      expect((await partsOf(Q1)).items).toEqual([]);
    });

    it('takes a second part from what the first left, and not another of the same day', async () => {
      const start = await ops.saleStart(idOf('half'), '2025-06-25');
      expect(start).toMatchObject({ costHeld: '5000000', costStatedOn: '2025-06-16' });
      expect(start.partsSold.map((p) => p.soldOn)).toEqual(['2025-06-16']);
      expect(
        await refused('half', 'part', {
          soldOn: '2025-06-16',
          shareSold: '0.2',
          costSold: '1000000',
          received: '2000000',
          receivedOn: '2025-06-17',
        }),
      ).toEqual({
        'values.soldOn':
          'A part sold on Jun 16, 2025 is on record: 50% of it, at a cost of 5,000,000. Give this one another day, or correct that one in the form of the holding.',
      });
      await sell('half', 'part', {
        soldOn: '2025-06-25',
        shareSold: '0.4',
        costSold: '2000000',
        received: '3000000',
      });
      const page = await pageOf('half');
      expect(page.stillAtCost).toEqual({ amount: '3000000', statedOn: '2025-06-25' });
      expect(page.partsSold.map((p) => [p.soldOn, p.multiple, p.costLeft])).toEqual([
        ['2025-06-25', '1.5', '3000000'],
        ['2025-06-16', '1.6', '5000000'],
      ]);
      expect(page).toMatchObject({ nav: '4000000', isActive: true });
    });

    it('needs the value of what is left where one of the day is on record, taken before the sale', async () => {
      await ops.enter({
        kind: 'mark',
        values: { investmentNumber: NAMES.stated[0], asOf: '2025-06-18', value: '14500000' },
      });
      const values = {
        soldOn: '2025-06-18',
        shareSold: '0.5',
        costSold: '5000000',
        received: '7000000',
      };
      expect(await refused('stated', 'part', values, {}, { who: approver })).toEqual({
        'values.valueLeft':
          'A value of 14,500,000 is on record for Jun 18, 2025, the day of the sale. Give the value of what is left: it takes the place of that one, with a reason.',
      });
      await sell(
        'stated',
        'part',
        { ...values, valueLeft: '7250000' },
        { reason: 'Half of it was sold on the day of the value' },
        approver,
      );
      expect(await figuresOf('stated')).toEqual({
        nav: '7250000',
        grossMoic: '1.425',
        isActive: true,
      });
    });

    it('keeps what is still owed for one part in the value after the next, and after the sale of the rest', async () => {
      await sell('inTurn', 'part', {
        soldOn: '2025-06-16',
        shareSold: '0.5',
        costSold: '5000000',
        received: '7000000',
        toCome: '1000000',
        expectedOn: '2025-12-15',
        valueLeft: '8000000',
      });
      await sell('inTurn', 'part', {
        soldOn: '2025-06-20',
        shareSold: '0.5',
        costSold: '2500000',
        received: '4000000',
        valueLeft: '4000000',
      });
      // 4.0 for what is left and the 1.0 still owed for the first part.
      expect(await figuresOf('inTurn', '2025-06-20')).toEqual({
        nav: '5000000',
        grossMoic: '1.6',
        isActive: true,
      });
      await sell('inTurn', 'whole', { soldOn: '2025-06-27', received: '4500000' });
      // 7.0, 4.0 and 4.5 back, and the 1.0 still to come, on 10.0.
      const page = await pageOf('inTurn');
      expect(page).toMatchObject({ nav: '1000000', grossMoic: '1.65', isActive: false });
      expect(page.stillAtCost).toEqual({ amount: '0', statedOn: null });
      expect(page.partsSold.map((p) => [p.soldOn, p.proceeds, p.multiple])).toEqual([
        ['2025-06-20', '4000000', '1.6'],
        ['2025-06-16', '8000000', '1.6'],
      ]);
      // Sold as a whole since, it stands under what was realized and not a second time here.
      const listed = async (asOf: string): Promise<number> =>
        (await partsOf(asOf)).items.filter((i) => i.investmentNumber === 'TS-018').length;
      expect([await listed('2025-06-26'), await listed('2025-06-27')]).toEqual([2, 0]);
    });

    it('gives what was paid in too, where a schedule of the day has the cost stand for it', async () => {
      await takeAndApprove(ops, [
        {
          kind: 'holding',
          values: {
            investmentNumber: NAMES.costOnly[0],
            company: NAMES.costOnly[1],
            vehicle: VEHICLE,
            asOf: '2025-06-30',
            cost: '10000000.00',
            distributions: '0.00',
          },
        },
      ]);
      const file = await sell('costOnly', 'part', {
        soldOn: TODAY,
        shareSold: '0.4',
        costSold: '4000000',
        received: '0',
        toCome: '6000000',
        expectedOn: '2025-07-31',
      });
      expect(changesOf(file.rows[0])).toEqual([
        'Cost at Jun 30, 2025: 10000000.00 to 6000000.00',
        'Paid in to date at Jun 30, 2025: none to 10000000.00',
        'Part sold at Jun 30, 2025: none to 0.4',
        'Cost of the part sold at Jun 30, 2025: none to 4000000.00',
      ]);
      expect(await pageOf('costOnly')).toMatchObject({
        invested: '10000000',
        distributions: '0',
        stillAtCost: { amount: '6000000', statedOn: TODAY },
      });
    });

    it('has what was received on its day once the payment it names is taken out, and is not worth nothing before that', async () => {
      const soldOn = '2025-06-16';
      const awaits = { toCome: '1000000', expectedOn: '2025-12-15' };
      await sell('replaced', 'part', {
        ...{ soldOn, shareSold: '0.5', costSold: '5000000', received: '7000000' },
        ...awaits,
      });
      const [first] = await flowsOf('replaced');
      await ops.enter({
        kind: 'cash_flow',
        recordId: first!.id,
        values: { amount: '0' },
        reason: 'The file of the administrator has what came',
      });
      // It said that money came, and nothing says how much: that is not known, and it is not zero.
      expect((await pageOf('replaced')).partsSold[0]).toMatchObject({
        ...{ received: null, toCome: '1000000', proceeds: null, gain: null, multiple: null },
        noMultiple: 'no_proceeds',
      });
      const came = (name: Name, amount: string): GivenRow => ({
        kind: 'cash_flow',
        values: {
          investmentNumber: NAMES[name][0],
          date: soldOn,
          flowType: 'flow_type.distribution',
          amount,
        },
      });
      await takeAndApprove(ops, [came('replaced', '6900000.00')]);
      expect((await pageOf('replaced')).partsSold[0]).toMatchObject({
        ...{ received: '6900000', toCome: '1000000', proceeds: '7900000', gain: '2900000' },
        multiple: '1.58',
      });

      // One that said nothing came yet has only what its notice brings, whatever else came that day.
      await sell('notYet', 'part', {
        ...{ soldOn, shareSold: '0.5', costSold: '5000000', received: '0' },
        ...awaits,
      });
      await takeAndApprove(ops, [came('notYet', '250000.00')]);
      expect((await pageOf('notYet')).partsSold[0]).toMatchObject({
        ...{ received: '0', toCome: '1000000', proceeds: '1000000', multiple: '0.2' },
      });
    });

    it('says when a later part was taken from another cost than this one leaves', async () => {
      const first = { soldOn: '2025-06-16', shareSold: '0.5', costSold: '5000000' };
      const second = { soldOn: '2025-06-25', shareSold: '0.5' };
      const enter = async (values: Record<string, string | null>): Promise<string[]> =>
        newsOf(await ops.enter({ kind: 'holding', recordId: idOf('outOfTurn'), values }));
      const correct = ({ soldOn: asOf = null, ...values }: Record<string, string | null>) =>
        enter({ asOf, ...values });
      const taken = 'The part sold on Jun 25, 2025 was taken from a cost of';
      const soCorrect =
        'Its own cost of what is left counts from that day on: correct that one too, unless money was paid in or came back in between.';

      const received = '4000000';
      await sell('outOfTurn', 'part', { ...second, costSold: '5000000', received });
      const file = await sell('outOfTurn', 'part', { ...first, received });
      expect(newsOf(file)).toEqual([
        `${taken} 10,000,000, and this leaves 5,000,000. ${soCorrect}`,
      ]);
      expect(await correct({ ...second, costSold: '2500000', cost: '2500000' })).toEqual([]);
      expect((await pageOf('outOfTurn')).stillAtCost).toEqual({
        amount: '2500000',
        statedOn: '2025-06-25',
      });
      expect(await correct({ ...first, costSold: '5000000', cost: '5000000' })).toEqual([]);
      expect(await correct({ ...first, costSold: '4000000', cost: '6000000' })).toEqual([
        `${taken} 5,000,000, and this leaves 6,000,000. ${soCorrect}`,
      ]);
      const none = { shareSold: null, costSold: null, cost: null };
      expect(await correct({ ...first, ...none, paidIn: '10000000' })).toEqual([
        `${taken} 5,000,000, and this part is taken out. ${soCorrect}`,
      ]);

      // All of it is not gone before a part of it is, by either form.
      const early = { soldOn: '2025-06-20', received: '1000000', toCome: '0' };
      expect(await refused('outOfTurn', 'whole', early)).toEqual({
        'values.soldOn':
          'A part sold on Jun 25, 2025 is on record, so not all of it was gone by then. Give a later day, or correct that part in the form of the holding first.',
      });
      expect(await enter({ exitDate: '2025-06-20' })).toEqual([
        'A part sold on Jun 25, 2025 is on record, after this exit date. Check the two dates: an investment ends on the day the rest of it is sold.',
      ]);
    });

    it('leaves one event for the part, with what was there before', async () => {
      const [part] = (await pageOf('costOnly')).partsSold;
      const events = await eventsOf(h, part!.id);
      // What the schedule said before stays on record, superseded.
      expect(events.map((e) => e.action)).toEqual(['position_statement.create']);
      expect(events[0]!.details).toMatchObject({
        supersedes: expect.any(String) as string,
        shareSold: { before: null, after: '0.4' },
        costSold: { before: null, after: '4000000.00' },
        cost: { before: '10000000.00', after: '6000000.00' },
      });
    });

    it('is corrected and taken back in the form of the holding, with what it was paid by', async () => {
      const linked = async () =>
        (
          await h.runtime.db.query<{ share: string | null; flow: string | null }>(
            `select share_sold as share, sale_flow_id as flow from mon.position_statement
              where investment_id = $1 and as_of = '2025-06-16'
                and status = 'record_status.approved'`,
            [idOf('half')],
          )
        )[0];
      const before = await linked();
      expect(before?.flow).not.toBeNull();
      const correct = (values: Record<string, string | null>) =>
        ops.enter({
          kind: 'holding',
          recordId: idOf('half'),
          values: { asOf: '2025-06-16', ...values },
        });
      await correct({ shareSold: '0.5', costSold: '4800000', cost: '5200000' });
      expect(await linked()).toEqual(before);
      expect((await pageOf('half', '2025-06-16')).partsSold[0]).toMatchObject({
        costSold: '4800000',
        costLeft: '5200000',
        received: '7000000',
      });
      await correct({ shareSold: null, costSold: null, cost: '10000000' });
      expect(await linked()).toEqual({ share: null, flow: null });
      expect((await pageOf('half', '2025-06-16')).partsSold).toEqual([]);
    });

    it('asks for the cost of what is left only where the record does not say what was invested', async () => {
      await takeAndApprove(ops, [
        {
          kind: 'holding',
          values: {
            investmentNumber: 'TS-020',
            company: 'Trial Bracken Mills',
            vehicle: VEHICLE,
            sponsor: SPONSOR,
            dealType: 'deal_type.co_invest_equity',
            asOf: Q1,
            value: '4000000.00',
          },
        },
      ]);
      const page = investmentPage.parse(await get('/investments', { limit: '200', asOf: TODAY }));
      const id = page.items.find((i) => i.investmentNumber === 'TS-020')!.id;
      ids.set('TS-020', id);
      expect(await ops.saleStart(id, '2025-06-11')).toMatchObject({ costHeld: null });
      const body = {
        investmentId: id,
        sort: 'part' as const,
        values: {
          soldOn: '2025-06-11',
          shareSold: '0.25',
          costSold: '600000',
          received: '1100000',
        },
      };
      const res = await ops.post('sales', body).expect(400);
      expect((res.body as { errors: object[] }).errors).toEqual([
        {
          path: 'values.costLeft',
          message:
            'The record does not say what was invested, so give the cost of what is left too.',
        },
      ]);
      await ops.sell({ ...body, values: { ...body.values, costLeft: '1800000' } });
      const after = investmentDetail.parse(await get(`/investments/${id}`, { asOf: TODAY }));
      expect(after.stillAtCost).toEqual({ amount: '1800000', statedOn: '2025-06-11' });
      expect(after.nav).toBe('2900000');
    });
  });

  describe('that is a write-off', () => {
    it('is a value of zero with its reason, and the position is still held', async () => {
      const values = { soldOn: '2025-06-20' };
      expect(await refused('writtenOff', 'write_off', values)).toEqual({
        reason: 'Say why it is worth nothing: the reason is kept with the value.',
      });
      const reason = 'Its lenders took it over and nothing is left for the shareholders';
      const file = await sell('writtenOff', 'write_off', values, { reason });
      expect(said(file)).toEqual(['mark, promoted, new']);
      const page = await pageOf('writtenOff');
      expect(page).toMatchObject({ nav: '0', grossMoic: '0', isActive: true, exitDate: null });
      const [value] = await h.runtime.db.query<{ id: string; note: string }>(
        `select id, inputs ->> 'note' as note from mon.valuation
          where investment_id = $1 and period_end = '2025-06-20'`,
        [idOf('writtenOff')],
      );
      expect(value?.note).toBe(reason);
      const events = await eventsOf(h, value!.id);
      expect(events.map((e) => e.reason)).toEqual(events.map(() => reason));
    });

    it('says so when it counts money as lost that is still waited for', async () => {
      await sell('lost', 'part', {
        soldOn: '2025-06-16',
        shareSold: '0.5',
        costSold: '5000000',
        received: '7000000',
        toCome: '1000000',
        expectedOn: '2025-12-15',
      });
      const file = await sell(
        'lost',
        'write_off',
        { soldOn: '2025-06-24' },
        { reason: 'Nothing is left for the shareholders' },
      );
      expect(newsOf(file)).toEqual([
        'The record still waits for 1,000,000 for a part sold before, and a value of zero counts that as lost too. If it is still expected, give it as the value of this day.',
      ]);
      expect(await figuresOf('lost')).toEqual({ nav: '0', grossMoic: '0.7', isActive: true });
    });
  });

  describe('with money that is on record already', () => {
    it('takes the payment the person names, or an equal one, and adds none', async () => {
      await ops.enter({
        kind: 'cash_flow',
        values: {
          investmentNumber: NAMES.onRecord[0],
          date: '2025-06-13',
          flowType: 'flow_type.distribution',
          amount: '7000000',
        },
      });
      const { payments } = await ops.saleStart(idOf('onRecord'), '2025-06-11');
      expect(payments).toEqual([
        {
          id: expect.any(String) as string,
          date: '2025-06-13',
          flowType: 'flow_type.distribution',
          amount: '7000000',
        },
      ]);
      const before = await countOf(h, 'mon.cash_flow');
      const file = await sell(
        'onRecord',
        'part',
        { soldOn: '2025-06-11', shareSold: '0.5', costSold: '5000000' },
        { paymentId: payments[0]!.id },
      );
      expect(file.rows.map((row) => row.kind)).toEqual(['holding']);
      expect(await countOf(h, 'mon.cash_flow')).toBe(before);
      expect((await pageOf('onRecord')).partsSold[0]).toMatchObject({
        received: '7000000',
        multiple: '1.4',
      });
      // It is one part's money: the next sale is not offered it again.
      expect((await ops.saleStart(idOf('onRecord'), '2025-06-12')).payments).toEqual([]);
    });

    it('does not wait for money that has come', async () => {
      const paid = (date: string, amount: string) =>
        ops.enter({
          kind: 'cash_flow',
          values: {
            investmentNumber: NAMES.paidBefore[0],
            date,
            flowType: 'flow_type.distribution',
            amount,
          },
        });
      await paid('2025-06-20', '1500000');
      const before = await countOf(h, 'mon.capital_notice');
      expect(
        await refused('paidBefore', 'whole', {
          soldOn: '2025-06-10',
          received: '13000000',
          toCome: '1500000',
          expectedOn: '2025-06-30',
        }),
      ).toEqual({
        'values.toCome':
          'The 1,500,000 received on Jun 20, 2025 pays this already. Leave it empty, or give what is still to come beside it.',
      });
      expect(await countOf(h, 'mon.capital_notice')).toBe(before);
      expect((await pageOf('paidBefore')).exitDate).toBeNull();
      // Left out, the sale is paid in full by the two payments.
      await sell('paidBefore', 'whole', { soldOn: '2025-06-10', received: '13000000' });
      expect(await figuresOf('paidBefore')).toEqual({
        nav: '0',
        grossMoic: '1.45',
        isActive: false,
      });
      expect(await figuresOf('paidBefore', '2025-06-10')).toMatchObject({ nav: '1500000' });
    });

    it('takes a notice that is there for what is still to come', async () => {
      await ops.enter({
        kind: 'notice',
        values: {
          noticeType: 'notice_type.distribution',
          investmentNumber: NAMES.corrected[0],
          vehicle: VEHICLE,
          issueDate: '2025-06-24',
          dueDate: '2025-07-15',
          amount: '3000000',
        },
      });
      const { notices } = await ops.saleStart(idOf('corrected'), '2025-06-23');
      expect(notices).toMatchObject([{ dueDate: '2025-07-15', amount: '3000000' }]);
      const file = await sell(
        'corrected',
        'part',
        { soldOn: '2025-06-23', shareSold: '0.2', costSold: '2000000', received: '0' },
        { noticeId: notices[0]!.id },
      );
      expect(file.rows.map((row) => row.kind)).toEqual(['holding']);
      expect((await pageOf('corrected')).partsSold[0]).toMatchObject({
        received: '0',
        toCome: '3000000',
        multiple: '1.5',
      });
    });
  });

  it('adds the money of the day to what a schedule of that day says was received', async () => {
    await takeAndApprove(ops, [
      {
        kind: 'holding',
        values: {
          investmentNumber: NAMES.gaps[0],
          company: NAMES.gaps[1],
          vehicle: VEHICLE,
          asOf: TODAY,
          cost: '10000000.00',
          paidIn: '10000000.00',
          distributions: '0.00',
        },
      },
    ]);
    const file = await sell('gaps', 'part', {
      soldOn: TODAY,
      shareSold: '0.3',
      costSold: '3000000',
      received: '4200000',
    });
    expect(changesOf(file.rows[0])).toEqual([
      'Cost at Jun 30, 2025: 10000000.00 to 7000000.00',
      'Distributions to date at Jun 30, 2025: 0.00 to 4200000.00',
      'Part sold at Jun 30, 2025: none to 0.3',
      'Cost of the part sold at Jun 30, 2025: none to 3000000.00',
    ]);
    const page = await pageOf('gaps');
    expect(page).toMatchObject({ nav: '9800000', grossMoic: '1.4', distributions: '4200000' });
    expect(page.partsSold[0]).toMatchObject({ received: '4200000', multiple: '1.4' });
  });

  it('lets the value of the quarter stand beside the value of the day of a sale', async () => {
    // Four days before the end of the quarter, where the two would be one value otherwise.
    await sell('quarter', 'whole', {
      soldOn: '2025-06-26',
      received: '12000000',
      toCome: '3000000',
      expectedOn: '2025-08-29',
    });
    const taken = await takeAndApprove(ops, [
      {
        kind: 'mark',
        values: { investmentNumber: NAMES.quarter[0], asOf: TODAY, value: '2900000.00' },
      },
    ]);
    expect(taken.rows.map((row) => [row.status, row.effect])).toEqual([['promoted', 'new']]);
    expect(await figuresOf('quarter')).toMatchObject({ nav: '2900000', isActive: false });
    // And the other way round: the quarter has its value, and three days later a part is sold.
    await sell('early', 'part', {
      soldOn: '2025-04-03',
      shareSold: '0.5',
      costSold: '5000000',
      received: '7000000',
      valueLeft: '7100000',
    });
    expect(await figuresOf('early', Q1)).toEqual({
      nav: '14000000',
      grossMoic: '1.4',
      isActive: true,
    });
    expect(await figuresOf('early', '2025-04-03')).toMatchObject({ nav: '7100000' });
    // What was left after it is no value of the quarter before.
    const vehicle = vehicleList
      .parse(await get('/vehicles'))
      .items.find((v) => v.name === VEHICLE)!;
    const seriesAt = async (asOf: string) =>
      vehicleDetail
        .parse(await get(`/vehicles/${vehicle.id}`, { asOf }))
        .navSeries.find((point) => point.periodEnd === Q1)?.value;
    expect(await seriesAt('2025-04-03')).toBe(await seriesAt(Q1));
  });

  it('says what a value and a total of a later day leave out of it', async () => {
    const values = { soldOn: '2025-03-14', received: '15000000' };
    expect(await ops.saleStart(idOf('beforeValue'), '2025-03-14')).toMatchObject({
      valueBefore: null,
      valueAfter: { asOf: Q1, amount: '14000000' },
    });
    expect(newsOf(await sell('beforeValue', 'whole', values))).toEqual([
      'The record has a value of 14,000,000 at Mar 31, 2025, after the sale, and from that day on it counts as what is still owed. By what you entered that is 0. Correct the value if it was given without the sale.',
    ]);
    await takeAndApprove(ops, [
      {
        kind: 'holding',
        values: {
          investmentNumber: NAMES.beforeTotals[0],
          company: NAMES.beforeTotals[1],
          vehicle: VEHICLE,
          asOf: TODAY,
          cost: '10000000.00',
          paidIn: '10000000.00',
          distributions: '500000.00',
        },
      },
    ]);
    const file = await sell('beforeTotals', 'part', {
      soldOn: '2025-06-13',
      shareSold: '0.5',
      costSold: '5000000',
      received: '7100000',
    });
    expect(newsOf(file)).toEqual([
      'The record has a cost of 10,000,000 at Jun 30, 2025, more than what is left after this sale. From that day on it is the one that counts, so correct it too if it was stated without the sale.',
      'What is on record for Jun 30, 2025 says that 500,000 had been received by then, less than the payments with this one. From that day on it is the one that counts, so correct it too if it was stated without the sale.',
    ]);
  });

  describe('from a file', () => {
    it('is the same record: a part with its cost, the money of its day beside it', async () => {
      const holding = (values: Record<string, string>): GivenRow => ({
        kind: 'holding',
        values: {
          investmentNumber: NAMES.fromFile[0],
          company: NAMES.fromFile[1],
          vehicle: VEHICLE,
          asOf: '2025-06-05',
          ...values,
        },
      });
      const without = await ops.take([holding({ shareSold: '0.25', cost: '7500000.00' })]);
      expect(without.rows[0]?.findings.map((f) => [f.severity, f.field, f.message])).toEqual([
        [
          'error',
          'costSold',
          'A part sold needs three figures of the day: the part, its cost and the cost of what is left. Cost of the part sold is missing.',
        ],
      ]);
      await takeAndApprove(ops, [
        holding({ shareSold: '0.25', costSold: '2500000.00', cost: '7500000.00' }),
        {
          kind: 'cash_flow',
          values: {
            investmentNumber: NAMES.fromFile[0],
            date: '2025-06-05',
            flowType: 'flow_type.distribution',
            amount: '4000000.00',
          },
        },
      ]);
      const page = await pageOf('fromFile');
      expect(page.partsSold).toMatchObject([
        { soldOn: '2025-06-05', shareSold: '0.25', received: '4000000', multiple: '1.6' },
      ]);
      expect(page.stillAtCost).toEqual({ amount: '7500000', statedOn: '2025-06-05' });
    });

    it('says that the money is missing while no payment of the day is on record', async () => {
      await takeAndApprove(ops, [
        {
          kind: 'holding',
          values: {
            investmentNumber: NAMES.fromFile[0],
            company: NAMES.fromFile[1],
            vehicle: VEHICLE,
            asOf: '2025-06-26',
            shareSold: '0.1',
            costSold: '750000.00',
            cost: '6750000.00',
          },
        },
      ]);
      expect((await pageOf('fromFile')).partsSold[0]).toMatchObject({
        soldOn: '2025-06-26',
        received: null,
        proceeds: null,
        gain: null,
        multiple: null,
        noMultiple: 'no_proceeds',
      });
      const { together, items } = await partsOf();
      expect(together.count - together.withProceeds).toBe(
        items.filter((i) => i.received === null).length,
      );
      expect(together.count - together.withProceeds).toBe(1);
    });
  });

  it('says beside each answer what is wrong with it, and writes nothing', async () => {
    const before = await countOf(h, 'stg.intake_file');
    const whole = (values: BookSaleBody['values']) => refused('refused', 'whole', values);
    const part = (values: BookSaleBody['values']) =>
      refused('refused', 'part', {
        soldOn: '2025-06-10',
        shareSold: '0.5',
        costSold: '5000000',
        received: '7000000',
        ...values,
      });
    expect(await whole({})).toEqual({
      'values.soldOn': 'Sold on is missing.',
      'values.received': 'Received is missing.',
    });
    expect(await whole({ soldOn: '2025-07-01', received: '1' })).toEqual({
      'values.soldOn': 'It lies ahead of today, Jun 30, 2025. Record it once that day has come.',
    });
    expect(await whole({ soldOn: '2022-05-30', received: '1' })).toEqual({
      'values.soldOn': 'It is before the investment date, May 31, 2022. Correct one of the two.',
    });
    expect(await whole({ soldOn: '2025-06-10', received: '1', receivedOn: '2025-06-09' })).toEqual({
      'values.receivedOn':
        'It is before the day of the sale. Give the earlier of the two as the day it was sold.',
    });
    expect(await whole({ soldOn: '2025-06-10', received: '0', receivedOn: '2025-06-12' })).toEqual({
      'values.receivedOn': 'Nothing was received by what you say, so leave this day empty.',
    });
    expect(await whole({ soldOn: '2025-06-10', received: '1', toCome: '5' })).toEqual({
      'values.expectedOn': 'Give the day you expect the rest, so that it is waited for.',
    });
    expect(await whole({ soldOn: '2025-06-10', received: '1', expectedOn: '2025-08-01' })).toEqual({
      'values.toCome': 'Give what is still to come on that day, or leave the day empty.',
    });
    expect(
      await whole({
        soldOn: '2025-06-10',
        received: '1',
        toCome: '5',
        expectedOn: '2025-06-10',
      }),
    ).toEqual({
      'values.expectedOn':
        'The rest comes after what was received on Jun 10, 2025. Give a later day.',
    });
    expect(await part({ shareSold: '1' })).toEqual({
      'values.shareSold':
        'A part is more than nothing and less than all of it. For the whole, choose All of it.',
    });
    expect(await part({ costSold: '10000000.01' })).toEqual({
      'values.costSold':
        'The record has 10,000,000 at cost just before, so the part cannot have cost more.',
    });
    expect(await part({ costLeft: '4000000' })).toEqual({
      'values.costLeft':
        'The record has 10,000,000 at cost just before, which leaves 5,000,000. Leave this empty, or correct the cost of the part.',
    });
    expect(await part({ received: '0' })).toEqual({
      'values.received': 'Give what was received for the part, or what is still to come.',
    });
    expect(await part({ received: 'much' })).toEqual({
      'values.received': 'Received: Write it in digits, to the cent at most, such as 1250000.50.',
    });
    expect(await part({ exitDate: '2025-06-10' })).toEqual({
      'values.exitDate': 'exitDate: a sale has no such field.',
    });
    expect(await countOf(h, 'stg.intake_file')).toBe(before);
  });

  it('writes nothing over a cost that changed after the form was opened', async () => {
    const res = await ops
      .post('sales', {
        investmentId: idOf('refused'),
        sort: 'part',
        values: {
          soldOn: '2025-06-10',
          shareSold: '0.5',
          costSold: '4000000',
          received: '7000000',
        },
        costShown: '8000000',
      })
      .expect(412);
    expect((res.body as { errors: object[] }).errors).toEqual([
      {
        path: 'values.costSold',
        message:
          'What was held at cost is 10,000,000 by now, and was 8,000,000 when the form was opened. Look at it again.',
      },
    ]);
  });

  it('sells no part of what is sold, writes it off no more, and takes a commitment to a fund for what it is', async () => {
    const part = { soldOn: '2025-06-20', shareSold: '0.5', costSold: '1', received: '1' };
    expect(await refused('paid', 'part', part)).toEqual({
      'values.soldOn':
        'It is on record as sold on Jun 10, 2025, so no part of it is left to sell. If only a part was sold that day, take the exit date out in the form of the holding first.',
    });
    expect(
      await refused('paid', 'write_off', { soldOn: '2025-06-20' }, { reason: 'Nothing is left' }),
    ).toEqual({
      'values.soldOn':
        'It is on record as sold on Jun 10, 2025. When nothing more is coming for it, give it a value of zero for a day from then on.',
    });
    const page = investmentPage.parse(await get('/investments', { limit: '200', asOf: TODAY }));
    const fund = page.items.find((i) => i.dealType === 'deal_type.primary_fund')!;
    const res = await ops
      .post('sales', {
        investmentId: fund.id,
        sort: 'whole',
        values: { soldOn: '2025-06-20', received: '1' },
      })
      .expect(422);
    expect(res.body).toMatchObject({
      detail:
        'This is a commitment to a fund, which has no exit date in this record. Record what came for it as a cash flow, and a value of zero from that day on.',
    });
    await h
      .http()
      .get('/api/v1/book/sales/start')
      .query({ investmentId: fund.id })
      .set('authorization', h.as('ops.one'))
      .expect(422);
  });

  it('completes a sale that is on record with its exit date alone', async () => {
    await ops.enter({
      kind: 'holding',
      recordId: idOf('refused'),
      values: { exitDate: '2025-06-03' },
    });
    expect(await ops.saleStart(idOf('refused'))).toMatchObject({ exitDate: '2025-06-03' });
    const file = await sell('refused', 'whole', { soldOn: '2025-06-03', received: '11000000' });
    expect(said(file)).toEqual(['holding, promoted, unchanged', 'cash_flow, promoted, new']);
    expect(await figuresOf('refused')).toEqual({ nav: '0', grossMoic: '1.1', isActive: false });
    // The same again is on record: no second payment.
    const before = await countOf(h, 'mon.cash_flow');
    await sell('refused', 'whole', { soldOn: '2025-06-03', received: '11000000' });
    expect(await countOf(h, 'mon.cash_flow')).toBe(before);
  });

  it('is for those who take records in, and for nobody else', async () => {
    const body = {
      investmentId: idOf('paid'),
      sort: 'whole',
      values: { soldOn: '2025-06-10', received: '1' },
    };
    for (const who of ['viewer.one', 'ir.one', 'audit.one'])
      await bookAs(h, who).post('sales', body).expect(403);
    await ops.post('sales', { ...body, investmentId: randomUUID() }).expect(404);
    await ops.post('sales', { ...body, investmentId: 'x' }).expect(400);
    await ops.post('sales', { ...body, more: 1 }).expect(400);
  });
});

describe('a sale behind a wall', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ bookReader: rowsReader });
  });
  afterAll(async () => {
    await h.close();
  });

  it('is recorded by who is inside, and is not there for who is not', async () => {
    const walled = h.dataset.scenarios.walled_deal![0]!;
    const body: BookSaleBody = {
      investmentId: walled,
      sort: 'whole',
      values: { soldOn: '2025-06-27', received: '1000000' },
    };
    const outside = bookAs(h, 'deal.one');
    await outside.post('sales', body).expect(404);
    await h
      .http()
      .get('/api/v1/book/sales/start')
      .query({ investmentId: walled })
      .set('authorization', h.as('deal.one'))
      .expect(404);
    const inside = bookAs(h, 'deal.three');
    expect(bookSaleStart.parse(await inside.saleStart(walled)).investmentId).toBe(walled);
    const file = await inside.sell(body);
    expect(file.status).toBe('promoted');
    // What was entered there is not opened by who does not read it.
    const res = await h
      .http()
      .get(`/api/v1/book/files/${file.id}`)
      .set('authorization', h.as('deal.one'));
    expect(res.status === 404 || (res.body as BookFile).rows.length === 0).toBe(true);
  });
});
