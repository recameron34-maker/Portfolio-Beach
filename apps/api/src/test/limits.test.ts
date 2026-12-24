import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { D } from '@pb/calc';
import {
  LIMIT_MEASURES,
  capitalLeftDetail,
  dealLimits,
  documentPage,
  limitList,
} from '@pb/contracts';
import type { CapitalLeftDetail, DealLimits, LimitList, LimitRow } from '@pb/contracts';
import {
  CLIENT,
  CLIENT_FUND,
  CONTINUATION,
  CO_INVEST,
  CO_INVEST_TWO,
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
 * Where the limits of a vehicle and of a client stand (docs/08 rule 27.5; decision 0041, D27):
 * beside what is held and agreed, over only above the limit, "within" only where nothing that is
 * not known could change it, and told of only to whoever may read whose they are.
 */

const limit = (
  holder: { vehicle: string } | { client: string },
  measure: string,
  share: string,
  values: GivenRow['values'] = {},
): GivenRow => ({
  kind: 'limit',
  values: {
    ...{ asOf: '2025-01-01', measure: `limit_measure.${measure}`, limit: share },
    ...holder,
    ...values,
  },
});

const reading = (h: () => Harness) => {
  const read = async (path: string, who: string, status = 200): Promise<unknown> =>
    (await h().http().get(`/api/v1${path}`).set('authorization', h().as(who)).expect(status)).body;
  const list = async (who = 'ops.one', on = ''): Promise<LimitList> =>
    limitList.parse(await read(`/limits${on}`, who));
  const ofDeal = async (id: string, who = 'ops.one'): Promise<DealLimits> =>
    dealLimits.parse(await read(`/opportunities/${id}/limits`, who));
  return { read, list, ofDeal };
};

const plain = (value: string | null): string | null => (value === null ? null : D(value).toFixed());
/** A limit as a person reads it: where it stands, and each line with what it may still take. */
const inShort = (row: LimitRow | undefined) => ({
  allowed: plain(row?.allowed ?? null),
  standing: row?.standing,
  reason: row?.reason,
  lines: row?.lines.map((line) => [line.name, plain(line.known), plain(line.room), line.standing]),
});

describe('the limits of a book from files', () => {
  let h: Harness;
  let ops: BookAs;
  let kit: DealKit;
  const { list, ofDeal } = reading(() => h);
  const OTHER = 'Sample Insurance Company';
  const ONE = { vehicle: CO_INVEST };
  const OWN = { client: CLIENT };

  const client = (
    name: string,
    vehicle: string,
    committed: string,
    ownership?: string,
  ): GivenRow => ({
    kind: 'client_commitment',
    values: {
      ...{ client: name, vehicle, committed, commitmentDate: '2022-01-15' },
      ...(ownership === undefined ? {} : { ownership }),
    },
  });
  const holding = (investmentNumber: string, values: GivenRow['values']): GivenRow => {
    const kept = smallBook.find((row) => row.values.investmentNumber === investmentNumber)!;
    return { kind: 'holding', values: { ...kept.values, ...values } };
  };
  const the = async (
    holder: { vehicle: string } | { client: string },
    measure: string,
    on = '',
  ): Promise<LimitRow | undefined> => {
    const name = 'vehicle' in holder ? holder.vehicle : holder.client;
    return (await list('ops.one', on)).items.find(
      (row) => row.holder.name === name && row.measure === `limit_measure.${measure}`,
    );
  };
  const reads = (): Promise<unknown[]> =>
    h.runtime.db.query(
      `select entity, entity_id from audit.event where action = 'exposure_limit.read' order by id`,
    );
  const idOf = async (table: string, name: string): Promise<string> =>
    (
      await h.runtime.db.query<{ id: string }>(`select id from ${table} where name = $1`, [name])
    )[0]!.id;

  beforeAll(async () => {
    h = await startHarness({ emptyBook: true, bookReader: rowsReader });
    ops = bookAs(h, 'ops.one');
    kit = dealKit(h);
    // 10,000,000, 3,000,000 and 5,000,000 at cost beside 50,000,000 committed.
    await takeAndApprove(ops, [
      ...smallBook,
      holding('SB-001', { sector: 'sector.software' }),
      holding('SB-002', { cost: '3000000.00' }),
      client(CLIENT, CO_INVEST, '30000000.00', '0.6'),
      client(OTHER, CO_INVEST, '20000000.00', '0.4'),
    ]);
  });
  afterAll(async () => {
    await h.close();
  });

  it('assumes none: with none on record there is nothing to compare, and nothing was read', async () => {
    expect(await list()).toMatchObject({ asOf: '2025-06-30', items: [], ended: [], later: [] });
    expect(await reads()).toEqual([]);
  });

  it('calls one that is reached exactly near, with no room left, and one cent more over', async () => {
    await takeAndApprove(ops, [
      limit(ONE, 'company', '0.2', { document: 'Limited partnership agreement', page: '24' }),
      limit(ONE, 'sponsor', '0.3'),
    ]);
    const row = await the(ONE, 'company');
    expect(row).toMatchObject({
      holder: { kind: 'vehicle', name: CO_INVEST },
      limit: '0.2',
      asOf: '2025-01-01',
      document: 'Limited partnership agreement',
      page: '24',
      // No document of that name was added: the words stand, and lead nowhere.
      documentId: null,
      currency: 'USD',
      committed: '50000000',
      others: 0,
      withoutAmount: [],
      withoutShare: [],
      unplaced: { known: '0', items: [] },
    });
    expect(inShort(row)).toEqual({
      allowed: '10000000',
      standing: 'near',
      reason: null,
      lines: [
        ['Trial Cedar Holdings', '10000000', '0', 'near'],
        ['Trial Fern Logistics', '5000000', '5000000', 'within'],
        ['Sample Harbor Foods', '3000000', '7000000', 'within'],
      ],
    });
    expect(row?.lines[0]).toMatchObject({ share: '0.2', amount: '10000000' });
    // Two companies of one sponsor stand together.
    expect(inShort(await the(ONE, 'sponsor'))).toEqual({
      allowed: '15000000',
      standing: 'within',
      reason: null,
      lines: [
        ['Example Growth Partners', '10000000', '5000000', 'within'],
        ['Placeholder Capital', '8000000', '7000000', 'within'],
      ],
    });
    await takeAndApprove(ops, [limit(ONE, 'company', '0.1999', { asOf: '2025-03-01' })]);
    expect(await the(ONE, 'company')).toMatchObject({
      standing: 'over',
      lines: [{ room: '-5000' }, {}, {}],
    });
    // On an earlier day the one before it is in force.
    expect(await the(ONE, 'company', '?asOf=2025-02-28')).toMatchObject({ limit: '0.2' });
    expect((await list('ops.one', '?asOf=2025-02-28')).later).toMatchObject([
      { limit: '0.1999', asOf: '2025-03-01' },
    ]);
    expect(await the(ONE, 'company', '?asOf=2024-12-31')).toBeUndefined();
  });

  it('does not call a line within its limit while something may still belong to it', async () => {
    await takeAndApprove(ops, [
      limit(ONE, 'sector', '0.3'),
      limit(ONE, 'region', '0.5'),
      limit(ONE, 'fund', '0.1'),
    ]);
    // 10,000,000 of software, and 8,000,000 nobody has said the sector of: 18 against 15.
    const sector = await the(ONE, 'sector');
    expect(inShort(sector)).toEqual({
      allowed: '15000000',
      standing: null,
      reason: 'unplaced',
      lines: [['sector.software', '10000000', '5000000', null]],
    });
    expect(sector?.lines[0]).toMatchObject({ id: null });
    expect(sector?.unplaced.known).toBe('8000000');
    expect(sector?.unplaced.items.map(({ kind, name }) => [kind, name])).toEqual([
      ['investment', 'Sample Harbor Foods'],
      ['investment', 'Trial Fern Logistics'],
    ]);
    // All three together are no more than the region may have, whichever it is.
    expect(inShort(await the(ONE, 'region'))).toMatchObject({ standing: 'within', lines: [] });
    // The vehicle holds no fund.
    expect(inShort(await the(ONE, 'fund'))).toMatchObject({ standing: 'within', lines: [] });
  });

  it('says that nothing can be compared while nobody has said what was committed', async () => {
    await takeAndApprove(ops, [limit({ vehicle: CONTINUATION }, 'company', '0.9')]);
    expect(await the({ vehicle: CONTINUATION }, 'company')).toMatchObject({
      committed: null,
      allowed: null,
      standing: null,
      reason: 'no_base',
      lines: [{ name: 'Trial Birch Clinics', known: '30000000', share: null, room: null }],
    });
  });

  it('counts for a client its share of what each vehicle holds, and what is its own whole', async () => {
    // 30,000,000 to the vehicle, of which it holds 60%, and 10,000,000 of its own to one fund.
    await takeAndApprove(ops, [
      limit(OWN, 'company', '0.15'),
      limit(OWN, 'fund', '0.2'),
      limit(OWN, 'sponsor', '0.5'),
    ]);
    expect(await the(OWN, 'company')).toMatchObject({ committed: '40000000', currency: 'USD' });
    expect(inShort(await the(OWN, 'company'))).toEqual({
      allowed: '6000000',
      standing: 'near',
      reason: null,
      lines: [
        ['Trial Cedar Holdings', '6000000', '0', 'near'],
        ['Trial Fern Logistics', '3000000', '3000000', 'within'],
        ['Sample Harbor Foods', '1800000', '4200000', 'within'],
      ],
    });
    expect(inShort(await the(OWN, 'fund'))).toEqual({
      allowed: '8000000',
      standing: 'over',
      reason: null,
      lines: [[CLIENT_FUND, '10000000', '-2000000', 'over']],
    });
    expect(inShort(await the(OWN, 'sponsor')).lines).toEqual([
      ['Sample Harvest Partners', '10000000', '10000000', 'within'],
      ['Example Growth Partners', '6000000', '14000000', 'within'],
      ['Placeholder Capital', '4800000', '15200000', 'within'],
    ]);
    // The vehicle's page asks for its own, the client's page for its own.
    const vehicleId = await idOf('core.vehicle', CO_INVEST);
    const clientId = await idOf('core.client', CLIENT);
    const names = async (on: string): Promise<string[]> => [
      ...new Set((await list('ops.one', on)).items.map(({ holder }) => holder.name)),
    ];
    expect(await names(`?vehicleId=${vehicleId}`)).toEqual([CO_INVEST]);
    expect(await names(`?clientId=${clientId}`)).toEqual([CLIENT]);
    expect(await names('')).toEqual([CO_INVEST, CONTINUATION, CLIENT]);
    expect((await reads()).slice(-3)).toEqual([
      { entity: 'core.vehicle', entity_id: vehicleId },
      { entity: 'core.client', entity_id: clientId },
      { entity: 'mon.exposure_limit', entity_id: null },
    ]);
  });

  it('names the vehicle a client has no share of on record, and promises nothing of it', async () => {
    await takeAndApprove(ops, [client(CLIENT, CO_INVEST_TWO, '10000000.00')]);
    const row = await the(OWN, 'company');
    expect(inShort(row)).toEqual({
      allowed: '7500000',
      standing: null,
      reason: 'no_amount',
      lines: [
        ['Trial Cedar Holdings', '6000000', '1500000', 'within'],
        // The second vehicle holds the same company: how much of that is the client's nobody says.
        ['Trial Fern Logistics', '3000000', null, null],
        ['Sample Harbor Foods', '1800000', '5700000', 'within'],
      ],
    });
    expect(row?.withoutShare.map(({ name }) => name)).toEqual([CO_INVEST_TWO]);
    expect(row?.withoutAmount).toEqual([]);
    // No fund is held there, so the limit on one fund is not open for it: 20% of 50,000,000 now.
    expect(await the(OWN, 'fund')).toMatchObject({
      ...{ standing: 'near', reason: null, withoutShare: [] },
      lines: [{ known: '10000000', room: '0' }],
    });
    await takeAndApprove(ops, [client(CLIENT, CO_INVEST_TWO, '10000000.00', '0.5')]);
    expect(inShort(await the(OWN, 'company'))).toMatchObject({
      standing: 'within',
      lines: [
        ['Trial Cedar Holdings', '6000000', '1500000', 'within'],
        ['Trial Fern Logistics', '5500000', '2000000', 'within'],
        ['Sample Harbor Foods', '1800000', '5700000', 'within'],
      ],
    });
  });

  it('compares nothing with one that ended', async () => {
    const ended = { asOf: '2025-06-01', document: 'Second amendment' };
    await takeAndApprove(ops, [
      limit(ONE, 'fund', '1', ended),
      limit(ONE, 'region', '1', { asOf: '2025-09-30' }),
    ]);
    const now = await list();
    expect(await the(ONE, 'fund')).toBeUndefined();
    expect(now.ended).toMatchObject([
      { holder: { name: CO_INVEST }, measure: 'limit_measure.fund', limit: '1', ...ended },
    ]);
    // Until the day comes the one before it holds.
    expect(await the(ONE, 'region')).toMatchObject({ limit: '0.5' });
    expect(now.later).toMatchObject([{ measure: 'limit_measure.region', asOf: '2025-09-30' }]);
  });

  it('says what a deal would do to each limit, and counts the deal once when it is agreed', async () => {
    await takeAndApprove(ops, [
      limit(ONE, 'company', '0.3', { asOf: '2025-04-01' }),
      limit(OWN, 'company', '0.2', { asOf: '2025-04-01' }),
    ]);
    const vehicleId = await idOf('core.vehicle', CO_INVEST);
    const second = await idOf('core.vehicle', CO_INVEST_TWO);
    const clientId = await idOf('core.client', CLIENT);
    const { id } = await kit.create({
      name: 'Project Trial Cedar',
      companyName: 'Trial Cedar Holdings',
      sponsorId: await idOf('core.sponsor', 'Example Growth Partners'),
      dealType: 'deal_type.co_invest_equity',
    });
    const allocate = async (
      ...lines: { vehicleId: string; clientId?: string; requested: string; received?: string }[]
    ): Promise<void> => {
      const path = `/api/v1/opportunities/${id}/allocations`;
      const sent = await kit.send('deal.one', 'put', path, { allocations: lines });
      expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    };
    const on = async (name: string, measure: string) =>
      (await ofDeal(id)).items.find(
        (one) => one.holder.name === name && one.measure === `limit_measure.${measure}`,
      );
    expect(await ofDeal(id)).toMatchObject({ open: 'no_vehicle', items: [], withoutLimit: [] });

    // "This would take the vehicle to 29.6% in one company; its limit is 30%."
    await allocate({ vehicleId, requested: '4800000.00' });
    expect(await on(CO_INVEST, 'company')).toMatchObject({
      limit: '0.3',
      committed: '50000000',
      allowed: '15000000',
      place: { name: 'Trial Cedar Holdings' },
      takes: '4800000',
      basis: 'asked',
      before: { known: '10000000', share: '0.2', room: '5000000', standing: 'within' },
      after: { known: '14800000', share: '0.296', room: '200000', standing: 'near' },
    });
    // A client takes its share of what the vehicle takes: 6,000,000 and 2,880,000 of 10,000,000.
    expect(await on(CLIENT, 'company')).toMatchObject({
      takes: '2880000',
      allowed: '10000000',
      after: { known: '8880000', room: '1120000', standing: 'within' },
    });
    // Its own fund stands over its limit, and this deal has nothing to do with that.
    expect(await on(CLIENT, 'fund')).toBeUndefined();
    // With a company on record its sector is that of the record.
    expect(await on(CO_INVEST, 'sector')).toMatchObject({
      place: { id: null, name: 'sector.software' },
      after: { known: '14800000', standing: 'near', reason: 'unplaced' },
    });
    // The worst stands first, and what nobody can say, for want of a region, before what is within.
    expect((await ofDeal(id)).items.map((one) => [one.measure, one.after?.standing])).toEqual([
      ['limit_measure.company', 'near'],
      ['limit_measure.sponsor', 'near'],
      ['limit_measure.sector', 'near'],
      ['limit_measure.region', undefined],
      ['limit_measure.company', 'within'],
      ['limit_measure.sponsor', 'within'],
    ]);

    // Reached exactly it is kept, and one cent more is over.
    await allocate({ vehicleId, requested: '6000000.00', received: '5000000.00' });
    expect(await on(CO_INVEST, 'company')).toMatchObject({
      basis: 'received',
      after: { room: '0', standing: 'near' },
    });
    await allocate({ vehicleId, requested: '6000000.00', received: '5000000.01' });
    expect((await ofDeal(id)).items[0]).toMatchObject({
      holder: { name: CO_INVEST },
      measure: 'limit_measure.company',
      after: { room: '-0.01', standing: 'over' },
    });

    // A line for one client is that client's alone, and the vehicle's as well.
    await allocate(
      { vehicleId, clientId, requested: '1000000.00' },
      { vehicleId, requested: '1000000.00' },
      { vehicleId: second, requested: '2000000.00' },
    );
    expect(await on(CO_INVEST, 'company')).toMatchObject({ takes: '2000000' });
    // 1,000,000 whole, 60% of 1,000,000 and half of 2,000,000.
    expect(await on(CLIENT, 'company')).toMatchObject({ takes: '2600000' });
    expect((await ofDeal(id)).withoutLimit).toEqual([{ id: second, name: CO_INVEST_TWO }]);

    // Once it is agreed it counts among what is held, and here still as what it would add.
    await allocate({ vehicleId, requested: '4800000.00' });
    await kit.toApproved(id, '4800000.00');
    expect(await on(CO_INVEST, 'company')).toMatchObject({
      before: { known: '10000000' },
      after: { known: '14800000' },
    });
    // A move is stamped by the clock of the database: the day asked for is the machine's next one.
    const next = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    expect((await the(ONE, 'company', `?asOf=${next}`))?.lines[0]).toMatchObject({
      name: 'Trial Cedar Holdings',
      known: '14800000',
      standing: 'near',
    });
    const read = (await reads()).at(-2);
    expect(read).toEqual({ entity: 'deal.opportunity', entity_id: id });
  });

  it('places a deal by what is on record of its company, whichever vehicle holds that', async () => {
    const second = await idOf('core.vehicle', CO_INVEST_TWO);
    const clientId = await idOf('core.client', CLIENT);
    await takeAndApprove(ops, [
      limit({ vehicle: CO_INVEST_TWO }, 'sector', '0.9'),
      limit(OWN, 'sector', '0.9'),
    ]);
    // The first vehicle holds the company, the second is about to: the deal itself has no sector.
    const { id } = await kit.create({
      name: 'Project Trial Cedar Two',
      companyName: 'Trial Cedar Holdings',
      sponsorId: await idOf('core.sponsor', 'Example Growth Partners'),
      dealType: 'deal_type.co_invest_equity',
    });
    await kit.allocate(id, [{ vehicleId: second, received: '1000000.00' }]);
    expect(
      (await ofDeal(id)).items.find((one) => one.measure === 'limit_measure.sector'),
    ).toMatchObject({ holder: { name: CO_INVEST_TWO }, place: { name: 'sector.software' } });
    await kit.toApproved(id, '1000000.00');
    const next = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const all = (await list('ops.one', `?asOf=${next}`)).items;
    const of = (holderId: string): LimitRow[] => all.filter(({ holder }) => holder.id === holderId);
    const software = of(second)[0]?.lines.find(({ name }) => name === 'sector.software');
    expect(software?.known).toBe('1000000');
    // One page has what the list of all has.
    expect((await list('ops.one', `?asOf=${next}&vehicleId=${second}`)).items).toEqual(of(second));
    expect((await list('ops.one', `?asOf=${next}&clientId=${clientId}`)).items).toEqual(
      of(clientId),
    );
  });

  it('says of a deal what is not on record of it, and nothing of one that is passed', async () => {
    const vehicleId = await idOf('core.vehicle', CO_INVEST);
    const { id } = await kit.create({
      name: 'Project Trial Linden',
      companyName: 'Trial Linden Works',
      sponsorId: await idOf('core.sponsor', 'Placeholder Capital'),
      dealType: 'deal_type.co_invest_equity',
    });
    await kit.allocate(id, [{ vehicleId, received: '1000000.00' }]);
    const { items } = await ofDeal(id);
    const sector = items.find(
      (one) => one.holder.name === CO_INVEST && one.measure === 'limit_measure.sector',
    );
    expect(sector).toMatchObject({ place: null, before: null, after: null, takes: '1000000' });
    // A company nobody holds yet has a name and no page.
    expect(items.find((one) => one.measure === 'limit_measure.company')).toMatchObject({
      place: { id: null, name: 'Trial Linden Works' },
      before: { known: '0', standing: 'within' },
    });
    const passed = await kit.send('deal.one', 'post', `/api/v1/opportunities/${id}/commands`, {
      command: 'pass',
      passReasonCode: 'pass_reason.valuation',
      note: 'too dear for a made-up deal',
    });
    expect(passed.status, JSON.stringify(passed.body)).toBe(200);
    expect(await ofDeal(id)).toMatchObject({ open: 'settled', items: [] });
  });
});

describe('the limits of the made-up book', () => {
  let h: Harness;
  let ops: BookAs;
  const { read, list, ofDeal } = reading(() => h);
  /** So low that every line is over it, and is answered. */
  const ALL = '0.0000001';
  const nameOf = (id: string): string =>
    [...h.dataset.vehicles, ...h.dataset.clients].find((one) => one.id === id)!.name;
  const sum = (values: readonly (string | null)[]): string =>
    values.reduce((all, value) => all.plus(value ?? '0'), D('0')).toFixed(2);
  const known = (row: LimitRow | undefined): string =>
    sum([...(row?.lines ?? []).map((line) => line.known), row?.unplaced.known ?? null]);
  const of = ({ items }: LimitList, name: string, measure: string): LimitRow =>
    items.find((row) => row.holder.name === name && row.measure === `limit_measure.${measure}`)!;

  beforeAll(async () => {
    h = await startHarness({ bookReader: rowsReader });
    ops = bookAs(h, 'ops.one');
    await takeAndApprove(
      ops,
      [
        ...h.dataset.vehicles.map(({ name }) => ({ vehicle: name })),
        ...h.dataset.clients.map(({ name }) => ({ client: name })),
      ].flatMap((holder) =>
        LIMIT_MEASURES.map((measure) => limit(holder, measure.replace('limit_measure.', ''), ALL)),
      ),
    );
  });
  afterAll(async () => {
    await h.close();
  });

  it('counts everything each vehicle holds and has agreed to, once in each kind of limit', async () => {
    const all = await list('deal.three');
    for (const { id, name } of h.dataset.vehicles) {
      const left: CapitalLeftDetail = capitalLeftDetail.parse(
        await read(`/capital-left/${id}`, 'deal.three'),
      );
      const isFund = (dealId: string): boolean =>
        h.dataset.opportunities!.find((o) => o.id === dealId)!.dealType ===
        'deal_type.primary_fund';
      const [funds, companies] = [true, false].map((is) =>
        left.agreedDeals.filter((d) => isFund(d.id) === is).map((d) => d.amount),
      );
      // What is still invested at cost and what is still to be paid for it.
      const invested = sum([
        ...left.investments.filter((i) => !i.isSold).flatMap((i) => [i.atCost, i.promised]),
        ...companies!,
      ]);
      const committed = sum([
        ...left.commitments.map((c) =>
          D(c.takes ?? c.amount)
            .minus(c.fees)
            .gt(c.amount)
            ? c.takes
            : c.amount,
        ),
        ...funds!,
      ]);
      expect(known(of(all, name, 'company')), name).toBe(invested);
      expect(known(of(all, name, 'fund')), name).toBe(committed);
      expect(known(of(all, name, 'sponsor')), name).toBe(sum([invested, committed]));
      for (const measure of ['sector', 'region'])
        expect(known(of(all, name, measure)), `${name}, ${measure}`).toBe(invested);
      expect(plain(of(all, name, 'company').committed), name).toBe(plain(left.committed));
    }
  });

  it('counts for the clients together what their vehicles count, and nothing twice', async () => {
    const all = await list('deal.three');
    const together = (kind: string, measure: string): string =>
      sum(
        all.items
          .filter((row) => row.holder.kind === kind && row.measure === `limit_measure.${measure}`)
          .map(known),
      );
    for (const measure of ['company', 'sector', 'region', 'fund', 'sponsor']) {
      const difference = D(together('client', measure)).minus(together('vehicle', measure));
      // The shares of the clients are kept to so many places.
      expect(difference.abs().lte('1'), `${measure}: ${difference.toFixed()}`).toBe(true);
    }
    const base = (kind: string): string =>
      sum(
        all.items
          .filter((row) => row.holder.kind === kind && row.measure === 'limit_measure.company')
          .map((row) => row.committed),
      );
    expect(base('client')).toBe(base('vehicle'));
  });

  it('has nothing of what is behind a wall, in no line and in no sum', async () => {
    const walled = h.dataset.investments.find((i) => i.id === h.dataset.scenarios.walled_deal![0])!;
    const vehicle = nameOf(walled.vehicleId);
    const inside = of(await list('deal.three'), vehicle, 'company');
    const outside = of(await list('deal.one'), vehicle, 'company');
    const line = inside.lines.find((one) => one.id === walled.portfolioCompanyId)!;
    expect(line.standing).toBe('over');
    expect(JSON.stringify(outside)).not.toContain(walled.portfolioCompanyId);
    expect(JSON.stringify(outside)).not.toContain(line.name);
    expect(D(known(inside)).minus(known(outside)).toFixed()).toBe(plain(line.known));
    // The same in the limits of the clients behind the vehicle.
    for (const row of (await list('deal.one')).items)
      expect(row.lines.map((one) => one.id)).not.toContain(walled.portfolioCompanyId);
  });

  it('does not tell by a deal that its company is held behind a wall', async () => {
    const walled = h.dataset.investments.find((i) => i.id === h.dataset.scenarios.walled_deal![0])!;
    const company = h.dataset.portfolioCompanies.find((c) => c.id === walled.portfolioCompanyId)!;
    const kit = dealKit(h);
    const { id } = await kit.create({
      name: 'Project Trial Wall',
      companyName: company.name,
      sponsorId: h.dataset.sponsors[0]!.id,
      dealType: 'deal_type.co_invest_equity',
    });
    await kit.allocate(id, [{ vehicleId: walled.vehicleId, received: '1000000.00' }]);
    const places = async (who: string) =>
      Object.fromEntries(
        (await ofDeal(id, who)).items
          .filter(({ holder }) => holder.id === walled.vehicleId)
          .map(({ measure, place }) => [measure.replace('limit_measure.', ''), place]),
      );
    expect(await places('deal.three')).toMatchObject({
      company: { id: company.id, name: company.name },
      sector: { name: company.sector },
      region: { name: company.geography },
    });
    // Outside it the deal's own words are all there is, and it has neither.
    expect(await places('deal.one')).toMatchObject({
      company: { id: null, name: company.name },
      sector: null,
      region: null,
    });
  });

  it('tells of a limit only whoever may read whose it is', async () => {
    const holders = async (who: string, on = ''): Promise<string[]> => [
      ...new Set((await list(who, on)).items.map(({ holder }) => holder.id)),
    ];
    for (const who of ['ops.one', 'deal.one', 'head.one', 'audit.one'])
      expect(await holders(who)).toHaveLength(h.dataset.vehicles.length + h.dataset.clients.length);
    for (const who of ['viewer.one', 'admin.one']) expect(await holders(who)).toEqual([]);
    const entitled = h.dataset.users.find((u) => u.externalId === 'ir.two')!.clientIds;
    expect(await holders('ir.two')).toEqual([...entitled]);
    const other = h.dataset.clients.find((c) => !entitled.includes(c.id))!;
    expect(await holders('ir.two', `?clientId=${other.id}`)).toEqual([]);
    expect(await holders('ir.two', `?vehicleId=${h.dataset.vehicles[0]!.id}`)).toEqual([]);
    // What such a reader is told of its own client is what everybody is told who stands inside the
    // same walls.
    const mine = nameOf(entitled[0]!);
    const [ir, deal] = [await list('ir.two'), await list('deal.three')];
    for (const measure of ['company', 'sponsor', 'sector', 'region', 'fund'])
      expect(of(ir, mine, measure)).toEqual(of(deal, mine, measure));
    await read('/limits?asOf=2025-02-30', 'ops.one', 400);
    await read('/limits?vehicleId=not-a-vehicle', 'ops.one', 400);
  });

  it('tells what a deal would do only those who read every client and may see the deal', async () => {
    const open = h.dataset.opportunities!.find((o) => o.name === 'Project Reefpoint')!;
    expect((await ofDeal(open.id, 'deal.one')).items.length).toBeGreaterThan(0);
    for (const who of ['viewer.one', 'ir.one', 'admin.one'])
      await read(`/opportunities/${open.id}/limits`, who, 403);
    await read('/opportunities/00000000-0000-4000-8000-000000000000/limits', 'ops.one', 404);
    await read('/opportunities/not-a-deal/limits', 'ops.one', 404);
    const closed = h.dataset.opportunities!.find((o) => o.stage === 'Closed')!;
    expect(await ofDeal(closed.id)).toMatchObject({ open: 'settled', items: [] });
  });

  it('leads to the document that says so where the reader may open exactly one of that name', async () => {
    await h
      .http()
      .post('/api/v1/documents/index')
      .set('authorization', h.as('ops.one'))
      .set('idempotency-key', randomUUID())
      .expect(200);
    const mine = documentPage.parse(await read('/documents?limit=200', 'ops.one')).items;
    const called = (title: string) => mine.filter((d) => d.title === title);
    const one = mine.find((d) => called(d.title).length === 1)!;
    const many = mine.find((d) => called(d.title).length > 1)!;
    const vehicle = h.dataset.vehicles[0]!.name;
    await takeAndApprove(ops, [
      limit({ vehicle }, 'company', '0.2', {
        document: ` ${one.title.toUpperCase()}`,
        asOf: '2025-02-01',
      }),
      limit({ vehicle }, 'fund', '0.2', { document: many.title, asOf: '2025-02-01' }),
    ]);
    const now = await list();
    expect(of(now, vehicle, 'company')).toMatchObject({ documentId: one.id });
    expect(of(now, vehicle, 'fund')).toMatchObject({ document: many.title, documentId: null });
  });
});

describe('a portal whose settings do not say from when a limit is near', () => {
  it('says which setting is missing instead of taking one of its own', async () => {
    const h = await startHarness({ emptyBook: true, withoutDefinitions: ['limits'] });
    try {
      const sent = await h
        .http()
        .get('/api/v1/limits')
        .set('authorization', h.as('ops.one'))
        .expect(500);
      expect(sent.body).toMatchObject({
        type: 'https://portfolio-beach.example/problems/configuration',
        detail: 'config/definitions.json is missing a usable limits.nearAt',
      });
    } finally {
      await h.close();
    }
  });
});
