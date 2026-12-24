import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FixedClock } from '@pb/adapters';
import { D } from '@pb/calc';
import {
  capitalLeftDetail,
  capitalLeftList,
  commitmentList,
  investmentPage,
  vehicleDetail,
  vehicleList,
} from '@pb/contracts';
import type { CapitalLeftDetail, CapitalLeftList } from '@pb/contracts';
import {
  CLIENT,
  CLIENT_FUND,
  CONTINUATION,
  CO_INVEST,
  CO_INVEST_TWO,
  FUND_FOUR,
  PROGRAM,
  bookAs,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { dealKit } from './deal-kit.js';
import type { DealKit } from './deal-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What a vehicle has left to invest (docs/08 rule 27.4; decision 0041, D27): what its clients
 * committed, less what its investments and its commitments to funds take of that, the deals agreed
 * and the reserve. Each line is what its parts come to, nothing is counted twice, and where
 * something is missing there is no total.
 */

const total = (values: readonly (string | null)[]): string =>
  values.reduce((sum, value) => sum.plus(D(value ?? '0')), D('0')).toString();
const plain = (value: string | null): string | null =>
  value === null ? null : D(value).toString();

const reading = (h: () => Harness) => {
  const read = async (path: string, who: string, status = 200): Promise<unknown> =>
    (await h().http().get(`/api/v1${path}`).set('authorization', h().as(who)).expect(status)).body;
  const list = async (who = 'deal.three', on = ''): Promise<CapitalLeftList> =>
    capitalLeftList.parse(await read(`/capital-left${on}`, who));
  const detail = async (id: string, who = 'deal.three', on = ''): Promise<CapitalLeftDetail> =>
    capitalLeftDetail.parse(await read(`/capital-left/${id}${on}`, who));
  return { read, list, detail };
};

/** Every line of a vehicle is what its parts come to, and what is left is what the lines leave. */
function expectToAddUp(v: CapitalLeftDetail): void {
  const on = `${v.vehicle.name}, ${v.asOf}`;
  const holdings = [...v.investments, ...v.commitments];
  const known = holdings.every((one) => one.takes !== null);
  expect(v.withoutPayments, on).toBe(holdings.filter((one) => one.takes === null).length);
  for (const line of ['fees', 'cameBack'] as const)
    expect(plain(v[line]), `${on}, ${line}`).toBe(total(holdings.map((one) => one[line])));
  // What is still to be paid, and apart from it what counts whole for want of its payments.
  const [paid, whole] = [true, false].map((is) =>
    total(holdings.filter((one) => (one.paidIn !== null) === is).map((one) => one.promised)),
  );
  expect([plain(v.promised), plain(v.countedWhole)], on).toEqual([paid, whole]);
  expect(plain(v.paidIn), on).toBe(known ? total(holdings.map((one) => one.paidIn)) : null);
  expect(plain(v.deals), on).toBe(total(v.agreedDeals.map(({ amount }) => amount)));
  const inForce = v.reserves.filter(({ state }) => state === 'in_force');
  expect(
    inForce.map(({ amount }) => plain(amount)),
    on,
  ).toEqual(v.reserve === null ? [] : [v.reserve]);
  expect(plain(v.committedOnRecord), on).toBe(
    total(v.clients.filter((one) => !one.isLater).map(({ amount }) => amount)),
  );
  if (v.taken !== null)
    expect(plain(v.taken), on).toBe(
      total([
        ...[v.paidIn, v.fees, v.promised, v.countedWhole, v.deals, v.reserve],
        D('0').minus(v.cameBack).toString(),
      ]),
    );
  if (v.left === null) return;
  expect(D(v.committed!).minus(v.taken!).toString(), on).toBe(plain(v.left));
}

describe('what each vehicle of the made-up book has left', () => {
  let h: Harness;
  const { read, list, detail } = reading(() => h);
  const idOf = (name: string): string => h.dataset.vehicles.find((v) => v.name === name)!.id;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(async () => {
    await h.close();
  });

  /*
   * By hand, on 2025-06-30. Co-Invest I: 81,488,429.42 paid and a call of 2,500,000 not paid yet.
   * Co-Invest III: 81,061,119.69 and a deal in closing of 30,000,000. CV Opportunities I:
   * 115,567,836.09 paid, of which 23,000,000 came back to be called again from one sold since.
   * The primary program: ten commitments of 279,000,000 whole, one of 31,000,000 of which
   * 32,427,000 was called and 1,000,000 came back, and a deal of 8,000,000. The separate account:
   * 89,833,472.43 and its client's three commitments of 28,000,000, none of it called.
   */
  it('comes to what a person works out by hand', async () => {
    const { items, asOf, unplacedDeals } = await list();
    expect(asOf).toBe('2025-06-30');
    expect(
      items.map((v) => [v.vehicle.name, plain(v.committed), plain(v.taken), plain(v.left)]),
    ).toEqual([
      ['Beach Co-Invest Fund III', '200000000', '111061119.69', '88938880.31'],
      ['Beach CV Opportunities I', '200000000', '92567836.09', '107432163.91'],
      ['Beach Credit Partners I', '200000000', '28906294.49', '171093705.51'],
      ['Beach Co-Invest Fund II', '200000000', '77267700.23', '122732299.77'],
      ['Client Gamma Separate Account', '150000000', '117833472.43', '32166527.57'],
      ['Beach Co-Invest Fund I', '200000000', '83988429.42', '116011570.58'],
      ['Beach Primary Program', '200000000', '318427000', '-118427000'],
    ]);
    expect(items[1]).toMatchObject({ leftShare: '0.5371608196', investmentPeriodEnd: null });
    // It stands under the list of vehicles, and in its order.
    const vehicles = vehicleList.parse(await read('/vehicles', 'ops.one'));
    expect(items.map((v) => v.vehicle.id)).toEqual(vehicles.items.map(({ id }) => id));
    expect(items.every((v) => v.clientsMissing === null && v.withoutPayments === 0)).toBe(true);
    expect(items.every((v) => plain(v.shares) === '1')).toBe(true);
    // Nobody has put a reserve on record: what is left is before one, and that is said.
    expect(items.every((v) => v.reserve === null)).toBe(true);
    expect(unplacedDeals).toEqual([]);
  });

  it('has lines that their parts come to, and a list that says what each page says', async () => {
    for (const asOf of ['2025-06-30', '2023-06-30', '2019-12-31', '2014-01-31'])
      for (const row of (await list('deal.three', `?asOf=${asOf}`)).items) {
        const v = await detail(row.vehicle.id, 'deal.three', `?asOf=${asOf}`);
        expect(v).toMatchObject(row);
        expectToAddUp(v);
      }
  });

  it('stands on what the other pages show of the clients, the investments and the commitments', async () => {
    for (const asOf of ['2025-06-30', '2023-06-30']) {
      const on = `?asOf=${asOf}`;
      const { items: held } = investmentPage.parse(
        await read(`/investments${on}&limit=200`, 'deal.three'),
      );
      const { items: commitments } = commitmentList.parse(
        await read(`/commitments${on}`, 'deal.three'),
      );
      for (const row of (await list('deal.three', on)).items) {
        const of = await detail(row.vehicle.id, 'deal.three', on);
        const page = vehicleDetail.parse(await read(`/vehicles/${row.vehicle.id}${on}`, 'ops.one'));
        expect(plain(row.committedOnRecord)).toBe(plain(page.lpCommitmentsTotal));
        const own = held.filter((p) => p.vehicleId === row.vehicle.id);
        const made = commitments.filter((c) => c.vehicleId === row.vehicle.id);
        expect(plain(row.paidIn), row.vehicle.name).toBe(
          total([...own.map((p) => p.invested), ...made.map((c) => c.called)]),
        );
        // A commitment and the investment that carries its value are one thing, and are listed once.
        expect(
          [
            ...of.investments.map((i) => i.id),
            ...of.commitments.flatMap((c) => c.investment?.id ?? []),
          ].sort(),
        ).toEqual(own.map((p) => p.id).sort());
        expect(of.commitments.map((c) => c.id).sort()).toEqual(made.map((c) => c.id).sort());
      }
    }
  });

  it('says what each part is made of', async () => {
    const one = await detail(idOf('Beach Co-Invest Fund I'));
    // The largest first.
    const takes = one.investments.map((i) => D(i.takes!));
    expect(takes).toEqual([...takes].sort((a, b) => b.cmp(a)));
    expect(one.investments.find((i) => i.investmentNumber === 'INV-0011')).toMatchObject({
      isSold: false,
      knownBy: 'payments',
      paidIn: '28542239.66',
      committed: '28542239.66',
      committedBy: 'deal',
      open: null,
      called: '2500000',
      promised: '2500000',
      takes: '31042239.66',
    });
    expect(one.investments.find((i) => i.isSold)).toMatchObject({
      investmentNumber: 'INV-0018',
      promised: '0',
      takes: '14116725.89',
    });
    const program = await detail(idOf('Beach Primary Program'));
    expect(program.investments).toEqual([]);
    expect(program.commitments.find((c) => c.amount === '31000000.00')).toMatchObject({
      paidIn: '32427000',
      cameBack: '1000000',
      promised: '0',
      takes: '31427000',
      knownBy: 'payments',
      client: null,
    });
    expect(program.agreedDeals).toMatchObject([
      { name: 'Project Oysterbed', stage: 'Approved', amount: '8000000', basis: 'asked' },
    ]);
    const three = await detail(idOf('Beach Co-Invest Fund III'));
    // The three lines of its clients are one amount of the vehicle.
    expect(three.agreedDeals).toMatchObject([
      { name: 'Project Reefpoint', stage: 'Closing', amount: '30000000', basis: 'received' },
    ]);
    expect(three.clients.map((c) => [c.amount, c.date, c.closingNumber, c.isLater])).toEqual([
      ['90000000.00', '2022-09-30', 1, false],
      ['60000000.00', '2022-09-30', 1, false],
      ['50000000.00', '2023-03-31', 2, false],
    ]);
    const account = await detail(idOf('Client Gamma Separate Account'));
    expect(
      account.commitments.map((c) => [c.client?.name, c.amount, c.paidIn, c.promised]),
    ).toEqual(
      ['14000000.00', '8000000.00', '6000000.00'].map((amount) => [
        account.clients[0]?.client.name,
        amount,
        null,
        plain(amount),
      ]),
    );
    expect(account.outside).toEqual([]);
    // Nothing is on record of what was called of the three: they count whole, and apart.
    expect([plain(account.promised), plain(account.countedWhole)]).toEqual(['0', '28000000']);
  });

  it('counts a deal from the day it is agreed, and as an investment from the day that is entered', async () => {
    // Approved on 2022-12-28, in closing from 2023-01-15, closed and entered on 2023-02-11.
    const id = idOf('Beach Co-Invest Fund III');
    const on = async (day: string): Promise<unknown[]> => {
      const v = await detail(id, 'deal.three', `?asOf=${day}`);
      return [v.agreedDeals.map((d) => [d.stage, d.amount]), plain(v.paidIn), plain(v.left)];
    };
    expect(await on('2022-12-27')).toEqual([[], '0', '150000000']);
    expect(await on('2022-12-28')).toEqual([[['Approved', '23016699.03']], '0', '126983300.97']);
    expect(await on('2023-02-10')).toEqual([[['Closing', '23016699.03']], '0', '126983300.97']);
    expect(await on('2023-02-11')).toEqual([[], '23016699.03', '126983300.97']);
    // The third client came on 2023-03-31: until then it is on record and not counted.
    const before = await detail(id, 'deal.three', '?asOf=2023-03-30');
    expect([before.clientsMissing, plain(before.committed)]).toEqual([null, '150000000']);
    expect(before.clients.map((c) => c.isLater)).toEqual([false, false, true]);
    expect(plain((await detail(id, 'deal.three', '?asOf=2023-03-31')).committed)).toBe('200000000');
  });

  it('has nothing of an investment behind a wall, in no part and in no sum', async () => {
    const walled = h.dataset.investments.find((i) => i.id === h.dataset.scenarios.walled_deal![0])!;
    const inside = await detail(walled.vehicleId, 'deal.three');
    const outside = await detail(walled.vehicleId, 'deal.one');
    expect(inside.investments.map((i) => i.id)).toContain(walled.id);
    expect(JSON.stringify(outside)).not.toContain(walled.id);
    expect(outside.investments).toHaveLength(inside.investments.length - 1);
    expectToAddUp(outside);
    const part = inside.investments.find((i) => i.id === walled.id)!;
    expect(D(outside.left!).minus(inside.left!).toString()).toBe(plain(part.takes));
    expect((await list('deal.one')).items.find((v) => v.vehicle.id === walled.vehicleId)).toEqual(
      expect.objectContaining({ paidIn: outside.paidIn, left: outside.left }),
    );
  });

  it('is for those who read every client, and for nobody else', async () => {
    const id = idOf('Beach Co-Invest Fund I');
    for (const who of ['ops.one', 'deal.one', 'head.one', 'audit.one'])
      expect((await list(who)).items).toHaveLength(7);
    for (const who of ['viewer.one', 'ir.one', 'admin.one']) {
      await read('/capital-left', who, 403);
      await read(`/capital-left/${id}`, who, 403);
    }
    await read('/capital-left/00000000-0000-4000-8000-000000000000', 'ops.one', 404);
    await read('/capital-left/not-a-vehicle', 'ops.one', 404);
    await read('/capital-left?asOf=2025-02-30', 'ops.one', 400);
  });

  it('is written down as a read of the vehicle, for it holds what its clients committed', async () => {
    const id = idOf('Beach Co-Invest Fund I');
    const as = (path: string, request: string) =>
      h
        .http()
        .get(`/api/v1/capital-left${path}`)
        .set('authorization', h.as('head.one'))
        .set('x-request-id', request)
        .expect(200);
    await as('', 'req-left-of-all');
    await as(`/${id}`, 'req-left-of-one');
    expect(
      await h.runtime.db.query(
        `select action, entity, entity_id from audit.event
          where request_id in ('req-left-of-all', 'req-left-of-one') order by id`,
      ),
    ).toEqual([
      { action: 'vehicle.read', entity: 'core.vehicle', entity_id: null },
      { action: 'vehicle.read', entity: 'core.vehicle', entity_id: id },
    ]);
  });
});

describe('a deal on its way into a vehicle', () => {
  let h: Harness;
  let kit: DealKit;
  let ops: BookAs;
  const { list, detail } = reading(() => h);
  const VEHICLE = 'Beach Co-Invest Fund II';
  const BEFORE = '122732299.77';
  beforeAll(async () => {
    // A move is stamped by the clock of the database, so the day asked for is the machine's own;
    // some hours ahead, so that no midnight comes between the two.
    const ahead = new Date(Date.now() + 6 * 3_600_000).toISOString();
    h = await startHarness({ clock: () => new FixedClock(ahead) });
    kit = dealKit(h);
    ops = bookAs(h, 'ops.one');
  });
  afterAll(async () => {
    await h.close();
  });

  it('takes what was asked for, then what was got, and is counted once on the day it closes', async () => {
    const vehicle = h.dataset.vehicles.find((v) => v.name === VEHICLE)!;
    const fund = h.dataset.sponsorFunds.find((f) => f.strategy !== 'strategy.credit')!;
    const [one, two] = h.dataset.clients;
    const now = (): Promise<CapitalLeftDetail> => detail(vehicle.id, 'ops.one');
    const allocate = async (lines: object[]): Promise<void> => {
      const sent = await kit.send('deal.one', 'put', `/api/v1/opportunities/${id}/allocations`, {
        allocations: lines,
      });
      expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    };
    const { id } = await kit.create({
      name: 'Project Trial Alder',
      companyName: 'Trial Alder Holdings',
      sponsorId: fund.sponsorId,
      sponsorFundId: fund.id,
      dealType: 'deal_type.co_invest_equity',
      sector: 'sector.software',
    });
    expect((await list('ops.one')).unplacedDeals).toEqual([]);
    await kit.toApproved(id, '10000000.00');

    // Agreed, and no vehicle is named for it: it is in no figure, and that is said.
    const nowhere = { id, name: 'Project Trial Alder', stage: 'Approved' };
    expect((await list('ops.one')).unplacedDeals).toEqual([nowhere]);
    expect(await now()).toMatchObject({ unplacedDeals: [nowhere], agreedDeals: [], left: BEFORE });

    await allocate([
      { vehicleId: vehicle.id, clientId: one!.id, requested: '6000000.00', received: '4000000.00' },
      { vehicleId: vehicle.id, clientId: two!.id, requested: '4000000.00' },
    ]);
    expect((await list('ops.one')).unplacedDeals).toEqual([]);
    // What one line got stands, and what was asked for on the other until its answer is there.
    expect(await now()).toMatchObject({
      agreedDeals: [{ id, stage: 'Approved', amount: '8000000', basis: 'asked' }],
      left: '114732299.77',
    });
    await allocate([
      { vehicleId: vehicle.id, clientId: one!.id, requested: '6000000.00', received: '4000000.00' },
      { vehicleId: vehicle.id, clientId: two!.id, requested: '4000000.00', received: '2000000.00' },
    ]);
    const opened = await kit.open(id, '6000000.00');
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);
    expect(await now()).toMatchObject({
      agreedDeals: [{ id, stage: 'Closing', amount: '6000000', basis: 'received' }],
      left: '116732299.77',
    });

    const { closing } = await kit.detail('ops.one', id);
    await kit.confirm(closing?.id ?? '');
    expect((await kit.close(id)).status).toBe(200);
    const position = (await kit.detail('ops.one', id)).investmentId;
    const inBook = async () => {
      const v = await now();
      expectToAddUp(v);
      expect(v.agreedDeals).toEqual([]);
      const { paidIn, called, promised, takes, knownBy, committedBy } = v.investments.find(
        (i) => i.id === position,
      )!;
      expect(committedBy).toBe('deal');
      return { knownBy, paidIn, called, promised, takes, whole: v.countedWhole, left: v.left };
    };
    // Nothing is on record of what was paid: it counts with all it got, and what is left does not move.
    expect(await inBook()).toEqual({
      knownBy: null,
      paidIn: null,
      called: '0',
      promised: '6000000',
      takes: '6000000',
      whole: '6000000',
      left: '116732299.77',
    });

    const number = (await kit.detail('ops.one', id)).positions[0]!.investmentNumber;
    const pay = (flowType: string, amount: string) =>
      ops.enter({
        kind: 'cash_flow',
        values: { investmentNumber: number, date: '2025-06-30', flowType, amount },
      });
    await pay('flow_type.contribution', '4000000.00');
    expect(await inBook()).toEqual({
      knownBy: 'payments',
      paidIn: '4000000',
      called: '0',
      promised: '2000000',
      takes: '6000000',
      whole: '0',
      left: '116732299.77',
    });
    // Money that came back and may be called again is still promised.
    await pay('flow_type.recallable', '1000000.00');
    expect(await inBook()).toMatchObject({ promised: '3000000', left: '116732299.77' });
  });
});

describe('what a vehicle of a book from files has left', () => {
  let h: Harness;
  let ops: BookAs;
  const { list, detail } = reading(() => h);
  const OTHER = 'Sample Insurance Company';
  const idOf = async (name: string): Promise<string> =>
    (await list('ops.one')).items.find((v) => v.vehicle.name === name)!.vehicle.id;
  const of = async (name: string, on = ''): Promise<CapitalLeftDetail> => {
    const v = await detail(await idOf(name), 'ops.one', on);
    expectToAddUp(v);
    return v;
  };
  const client = (
    name: string,
    vehicle: string,
    committed: string,
    ownership?: string,
  ): GivenRow => ({
    kind: 'client_commitment',
    values: {
      client: name,
      vehicle,
      committed,
      commitmentDate: '2022-01-15',
      ...(ownership === undefined ? {} : { ownership }),
    },
  });
  /** What the schedule of investments says of one on the day of the small book, and more beside it. */
  const holding = (investmentNumber: string, values: GivenRow['values']): GivenRow => {
    const kept = smallBook.find((row) => row.values.investmentNumber === investmentNumber)!;
    return { kind: 'holding', values: { ...kept.values, ...values } };
  };
  const payment = (values: GivenRow['values']): GivenRow => ({ kind: 'cash_flow', values });
  beforeAll(async () => {
    h = await startHarness({ emptyBook: true, bookReader: rowsReader });
    ops = bookAs(h, 'ops.one');
    await takeAndApprove(ops, smallBook);
  });
  afterAll(async () => {
    await h.close();
  });

  it('has no total while no commitment of a client is on record, nor while nobody says what was paid', async () => {
    const v = await of(CO_INVEST);
    expect(v).toMatchObject({
      clientsMissing: 'none',
      committed: null,
      committedOnRecord: '0',
      shares: null,
      paidIn: null,
      taken: null,
      left: null,
      leftShare: null,
      withoutPayments: 3,
      clients: [],
    });
    // The cost still held on a day is not what was ever paid: it says no more than "at least this".
    expect(v.investments.map((i) => [i.investmentNumber, i.knownBy, i.paidIn, i.takes])).toEqual([
      ['SB-001', null, null, null],
      ['SB-002', null, null, null],
      ['SB-003', null, null, null],
    ]);
  });

  it('is known once both are on record, and says how much of the clients it knows before that', async () => {
    await takeAndApprove(ops, [
      holding('SB-001', { paidIn: '10000000.00' }),
      holding('SB-002', { paidIn: '3000000.00' }),
      holding('SB-003', { paidIn: '5000000.00' }),
      client(CLIENT, CO_INVEST, '30000000.00', '0.6'),
    ]);
    // The one client on record holds 60% of the vehicle: somebody else holds the rest.
    expect(await of(CO_INVEST)).toMatchObject({
      clientsMissing: 'not_whole',
      committed: null,
      committedOnRecord: '30000000',
      shares: '0.6',
      paidIn: '18000000',
      taken: '18000000',
      left: null,
      withoutPayments: 0,
    });
    await takeAndApprove(ops, [client(OTHER, CO_INVEST, '20000000.00', '0.4')]);
    const v = await of(CO_INVEST);
    expect(v).toMatchObject({
      clientsMissing: null,
      committed: '50000000',
      shares: '1',
      left: '32000000',
      leftShare: '0.64',
      investmentPeriodEnd: null,
    });
    // From a total stated on a day, not from each payment.
    expect(v.investments.map((i) => i.knownBy)).toEqual(['totals', 'totals', 'totals']);
  });

  it('takes the reserve in force on the day off, and keeps those before and after it apart', async () => {
    const reserve = (asOf: string, amount: string, reason: string): GivenRow => ({
      kind: 'reserve',
      values: { vehicle: CO_INVEST, asOf, reserve: amount, reason },
    });
    await takeAndApprove(ops, [
      reserve('2024-06-30', '4000000.00', 'Costs'),
      reserve('2025-01-01', '5000000.00', 'Follow-on for Trial Cedar Holdings'),
      reserve('2025-09-30', '0.00', 'Released'),
    ]);
    const now = await of(CO_INVEST);
    expect(now).toMatchObject({ reserve: '5000000', taken: '23000000', left: '27000000' });
    expect(now.reserves.map((r) => [r.asOf, r.amount, r.reason, r.state])).toEqual([
      ['2025-09-30', '0.00', 'Released', 'later'],
      ['2025-01-01', '5000000.00', 'Follow-on for Trial Cedar Holdings', 'in_force'],
      ['2024-06-30', '4000000.00', 'Costs', 'replaced'],
    ]);
    // A reserve of nothing is a reserve on record: nothing is kept back, and somebody said so.
    expect(await of(CO_INVEST, '?asOf=2025-09-30')).toMatchObject({
      reserve: '0',
      left: '32000000',
    });
    expect(await of(CO_INVEST, '?asOf=2024-06-29')).toMatchObject({ reserve: null });
    expect((await of(PROGRAM)).reserves).toEqual([]);
  });

  it('gives back what a sold investment returned to be called again, and nothing of its gain', async () => {
    const left = async (): Promise<unknown[]> => {
      const v = await of(CO_INVEST);
      const { isSold, paidIn, fees, cameBack, promised, takes } = v.investments.find(
        (i) => i.companyName === 'Trial Alder Tools',
      )!;
      return [isSold, paidIn, fees, cameBack, promised, takes, v.left];
    };
    const values = { investmentNumber: 'SB-006', currency: 'USD' };
    await takeAndApprove(ops, [
      holding('SB-003', {
        investmentNumber: 'SB-006',
        company: 'Trial Alder Tools',
        entryDate: '2025-04-01',
        asOf: '2025-06-30',
        cost: '6000000.00',
      }),
      payment({
        ...values,
        date: '2025-04-01',
        flowType: 'flow_type.contribution',
        amount: '8000000.00',
      }),
      payment({
        ...values,
        date: '2025-04-01',
        flowType: 'flow_type.expense',
        amount: '100000.00',
      }),
      payment({
        ...values,
        date: '2025-05-15',
        flowType: 'flow_type.recallable',
        amount: '2000000.00',
      }),
    ]);
    // While it is held, what came back may be called for it again.
    expect(await left()).toEqual([
      false,
      '8000000',
      '100000',
      '2000000',
      '2000000',
      '8100000',
      '18900000',
    ]);
    await takeAndApprove(ops, [
      payment({
        ...values,
        date: '2025-06-20',
        flowType: 'flow_type.distribution',
        amount: '9000000.00',
      }),
      holding('SB-003', {
        investmentNumber: 'SB-006',
        company: 'Trial Alder Tools',
        entryDate: '2025-04-01',
        exitDate: '2025-06-20',
        asOf: '2025-06-30',
        cost: null,
        value: '0.00',
      }),
    ]);
    expect(await left()).toEqual([
      true,
      '8000000',
      '100000',
      '2000000',
      '0',
      '6100000',
      '20900000',
    ]);
  });

  it("leaves one client's own commitment out of what several committed together, and says so", async () => {
    // With no client on record nothing says whose vehicle it is: both commitments stand in it.
    expect((await of(PROGRAM)).commitments.map((c) => [c.fund.name, c.client?.name])).toEqual([
      [FUND_FOUR, undefined],
      [CLIENT_FUND, CLIENT],
    ]);
    await takeAndApprove(ops, [
      client(CLIENT, PROGRAM, '40000000.00'),
      client(OTHER, PROGRAM, '60000000.00'),
    ]);
    const v = await of(PROGRAM);
    // No share of either is on record, so nothing speaks against these being all of them.
    expect(v).toMatchObject({
      clientsMissing: null,
      shares: null,
      committed: '100000000',
      promised: '0',
      countedWhole: '20000000',
      left: '80000000',
    });
    expect(v.commitments).toMatchObject([
      { fund: { name: FUND_FOUR }, amount: '20000000.00', knownBy: null, paidIn: null },
    ]);
    expect(v.outside).toMatchObject([
      { fund: { name: CLIENT_FUND }, amount: '10000000.00', client: { name: CLIENT } },
    ]);
  });

  it('goes by what a schedule says was committed to an investment and may still be called for it', async () => {
    const one = async (on = '') => {
      const v = await of(CO_INVEST_TWO, on);
      const [held] = v.investments;
      return [held!.knownBy, held!.paidIn, held!.promised, held!.takes, v.paidIn, v.countedWhole];
    };
    const said = (asOf: string, values: GivenRow['values']) =>
      takeAndApprove(ops, [holding('SB-004', { asOf, ...values })]);
    // Only what is still invested is on record: nobody says what was paid in, nor what it may come to.
    expect(await one()).toEqual([null, null, '0', null, null, '0']);
    // It counts with what was committed to it, apart from what is still to be paid.
    await said('2025-03-31', { committed: '8000000.00' });
    expect(await one()).toEqual([null, null, '8000000', '8000000', '0', '8000000']);
    // Once what was paid is on record, the rest of it is still to be paid.
    await said('2025-04-30', { paidIn: '5000000.00' });
    expect(await one()).toEqual(['totals', '5000000', '3000000', '8000000', '5000000', '0']);
    // The last schedule says that less is open than the rest: it is not what was committed any more.
    await said('2025-05-31', { paidIn: '5000000.00', unfunded: '2500000.00' });
    expect(await one()).toEqual(['totals', '5000000', '2500000', '7500000', '5000000', '0']);
    expect(await one('?asOf=2025-05-30')).toEqual([
      'totals',
      '5000000',
      '3000000',
      '8000000',
      '5000000',
      '0',
    ]);
    // What was paid since is no longer open, and what came back to be called again is.
    const values = { investmentNumber: 'SB-004', currency: 'USD' };
    await takeAndApprove(ops, [
      payment({
        ...values,
        date: '2025-06-10',
        flowType: 'flow_type.contribution',
        amount: '1000000.00',
      }),
      payment({
        ...values,
        date: '2025-06-20',
        flowType: 'flow_type.recallable',
        amount: '400000.00',
      }),
    ]);
    const v = await of(CO_INVEST_TWO);
    expect(v.investments[0]).toMatchObject({
      paidIn: '6000000',
      cameBack: '400000',
      promised: '1900000',
      takes: '7500000',
      open: '1900000',
      committed: '8000000',
      committedBy: 'stated',
    });
  });

  it('counts one with its cost where that is more than was committed to it, and nobody says what was paid', async () => {
    await takeAndApprove(ops, [holding('SB-005', { committed: '29000000.00' })]);
    // Expenses are often in the cost: at least that was paid.
    expect((await of(CONTINUATION)).investments).toMatchObject([
      { knownBy: null, committed: '29000000', atCost: '30000000', takes: '30000000' },
    ]);
  });

  it('counts a commitment that has a value of its own once, and as the commitment', async () => {
    await takeAndApprove(ops, [
      {
        kind: 'commitment',
        values: {
          vehicle: CONTINUATION,
          fund: 'Example Harbor Fund II',
          sponsor: 'Placeholder Capital',
          committed: '15000000.00',
          commitmentDate: '2022-06-30',
          asOf: '2025-03-31',
          paidIn: '9000000.00',
          unfunded: '7000000.00',
          value: '10000000.00',
        },
      },
    ]);
    const v = await of(CONTINUATION);
    expect(v.investments.map((i) => i.investmentNumber)).toEqual(['SB-005']);
    // The fund may call a million beyond the rest: so much came back, and may be called again.
    expect(v.commitments).toMatchObject([
      {
        fund: { name: 'Example Harbor Fund II' },
        knownBy: 'totals',
        paidIn: '9000000',
        cameBack: '1000000',
        promised: '7000000',
        takes: '15000000',
      },
    ]);
    expect(v.commitments[0]!.investment).not.toBeNull();
  });
});
