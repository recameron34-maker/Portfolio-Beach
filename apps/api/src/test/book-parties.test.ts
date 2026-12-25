import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { problemDetails, sponsorDetail, vehicleDetail, vehicleList } from '@pb/contracts';
import {
  bookAs,
  changesOf,
  countOf,
  effectsOf,
  eventsOf,
  problemsOf,
  rowsReader,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/* Who and what the book holds, put in from a file and from a form (decision 0041, D6). */

let h: Harness;
let ops: BookAs;
let head: BookAs;
let deal: BookAs;

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  head = bookAs(h, 'head.one');
  deal = bookAs(h, 'deal_team');
});
afterAll(async () => {
  await h.close();
});

const people: GivenRow[] = [
  {
    kind: 'contact',
    values: {
      sponsor: 'Example Growth Partners',
      fullName: 'Ada Sample',
      email: 'ada@example.test',
      title: 'Partner',
    },
  },
];
const book: GivenRow[] = [
  // What others name comes after them here on purpose: the order of a file is its own.
  {
    kind: 'fund_holding',
    values: { fund: 'Example Growth Partners III', company: 'Trial Cedar Holdings' },
  },
  {
    kind: 'client_commitment',
    values: {
      client: 'Sample Pension Plan',
      vehicle: 'Sample Beach Co-Invest I',
      committed: '25000000.00',
      commitmentDate: '2025-01-15',
    },
  },
  {
    kind: 'vehicle',
    values: {
      vehicle: 'Sample Beach Co-Invest I',
      vehicleType: 'vehicle_type.co_invest',
      vintage: '2024',
      currency: 'USD',
      finalCloseDate: '2024-11-30',
    },
  },
  {
    kind: 'sponsor',
    values: {
      sponsor: 'Example Growth Partners',
      tier: 'sponsor_tier.core',
      geography: 'geography.north_america',
    },
  },
  {
    kind: 'fund',
    values: {
      fund: 'Example Growth Partners III',
      sponsor: 'Example Growth Partners',
      vintage: '2023',
      strategy: 'strategy.buyout',
      sizeFinal: '900000000.00',
    },
  },
  {
    kind: 'company',
    values: {
      company: 'Trial Cedar Holdings',
      sector: 'sector.software',
      geography: 'geography.north_america',
      alsoKnownAs: 'Trial Cedar; TCH Group',
    },
  },
  { kind: 'client', values: { client: 'Sample Pension Plan' } },
  {
    kind: 'deal',
    values: {
      name: 'Project Example Kite',
      company: 'Kite Example Works',
      sponsor: 'Example Growth Partners',
      dealType: 'deal_type.co_invest_equity',
      receivedDate: '2025-03-03',
      targetCommitment: '5000000.00',
    },
  },
];

describe('a file of who and what there is', () => {
  it('is read, and nothing is written', async () => {
    const reading = await deal.read([...book, ...people]);
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(reading.fileId).toBeNull();
    expect(reading.counts).toEqual({ new: 9, changed: 0, unchanged: 0, problem: 0 });
    // Rows are listed as the file has them, whatever order they are written in.
    expect(reading.rows.map((row) => row.kind)).toEqual([...book, ...people].map((r) => r.kind));
    expect(new Set(reading.opens.map((o) => `${o.party} ${o.name}`))).toEqual(
      new Set([
        'vehicle Sample Beach Co-Invest I',
        'client Sample Pension Plan',
        'sponsor Example Growth Partners',
        'fund Example Growth Partners III',
        'company Trial Cedar Holdings',
      ]),
    );
    expect((await ops.records('vehicle')).items).toEqual([]);
    expect(await countOf(h, 'stg.intake_file')).toBe(0);
  });

  it('is taken in once and waits for a person', async () => {
    const staged = await ops.take([...book, ...people]);
    expect(staged.duplicate).toBe(false);
    expect(staged.status).toBe('validated');
    expect(new Set(staged.rows.map((row) => row.status))).toEqual(new Set(['validated']));
    expect((await ops.records('company')).items).toEqual([]);
    const again = await ops.take([...book, ...people]);
    expect(again.id).toBe(staged.id);
    expect(again.duplicate).toBe(true);
    // The next reading of the same file says it was taken in.
    expect((await ops.read([...book, ...people])).fileId).toBe(staged.id);

    const approved = await ops.command(staged.id, { command: 'approve' });
    expect(new Set(approved.rows.map((row) => row.status))).toEqual(new Set(['promoted']));
    expect(approved.status).toBe('promoted');
  });

  it('is on record as the file says, and on the pages of the portal', async () => {
    const [vehicle] = (await ops.records('vehicle')).items;
    expect(vehicle?.values).toEqual({
      vehicle: 'Sample Beach Co-Invest I',
      vehicleType: 'vehicle_type.co_invest',
      vintage: '2024',
      currency: 'USD',
      finalCloseDate: '2024-11-30',
      investmentPeriodEnd: null,
      termEnd: null,
    });
    expect(vehicle?.source).toBe('holdings.xlsx, row 4 of Sheet 1');
    const [fund] = (await ops.records('fund')).items;
    expect(fund?.values).toMatchObject({
      fund: 'Example Growth Partners III',
      sponsor: 'Example Growth Partners',
      vintage: '2023',
      strategy: 'strategy.buyout',
      sizeFinal: '900000000.00',
    });
    const [company] = (await ops.records('company')).items;
    expect(company?.values).toMatchObject({
      company: 'Trial Cedar Holdings',
      sector: 'sector.software',
      alsoKnownAs: 'TCH Group; Trial Cedar',
    });
    const [lp] = (await ops.records('client_commitment')).items;
    expect(lp?.values).toMatchObject({
      client: 'Sample Pension Plan',
      vehicle: 'Sample Beach Co-Invest I',
      committed: '25000000.00',
      commitmentDate: '2025-01-15',
      closingNumber: '1',
      ownership: null,
    });
    const [held] = (await ops.records('fund_holding')).items;
    expect(held?.title).toBe('Trial Cedar Holdings held by Example Growth Partners III');
    const [contact] = (await ops.records('contact')).items;
    expect(contact?.values).toEqual({
      sponsor: 'Example Growth Partners',
      fullName: 'Ada Sample',
      email: 'ada@example.test',
      title: 'Partner',
    });

    // The pages of the app read the same record.
    const vehicles = vehicleList.parse(
      (await h.http().get('/api/v1/vehicles').set('authorization', h.as('viewer.one')).expect(200))
        .body,
    );
    expect(vehicles.items.map((v) => v.name)).toEqual(['Sample Beach Co-Invest I']);
    // A client has committed, so a closing was held, though no file says how many there were.
    const itsPage = vehicleDetail.parse(
      (
        await h
          .http()
          .get(`/api/v1/vehicles/${vehicles.items[0]?.id ?? ''}`)
          .set('authorization', h.as('ops.one'))
          .expect(200)
      ).body,
    );
    expect(itsPage.closingCount).toBe(1);
    const [sponsor] = (await ops.records('sponsor')).items;
    const page = sponsorDetail.parse(
      (
        await h
          .http()
          .get(`/api/v1/sponsors/${sponsor?.id ?? ''}`)
          .set('authorization', h.as('ops.one'))
          .expect(200)
      ).body,
    );
    expect(JSON.stringify(page)).toContain('Example Growth Partners III');
  });

  it('opens the deal at the first stage, with its history, and names where it came from', async () => {
    const [found] = await h.runtime.db.query<{ id: string; name: string; stage: string }>(
      'select id, name, stage from deal.opportunity',
    );
    expect(found).toMatchObject({ name: 'Project Example Kite', stage: 'Sourced' });
    expect(await countOf(h, 'deal.opportunity_stage_history')).toBe(1);
    const events = await eventsOf(h, found?.id);
    expect(events.map((e) => [e.action, e.reason])).toEqual([
      ['opportunity.create', 'taken in from holdings.xlsx'],
    ]);
    expect(events[0]?.details).toMatchObject({
      fileName: 'holdings.xlsx',
      sheet: 'Sheet 1',
      row: 9,
    });
  });

  it('writes who put each record in, from which file, sheet and row', async () => {
    const [vehicle] = (await ops.records('vehicle')).items;
    const [event] = await eventsOf(h, vehicle?.id);
    const operator = h.dataset.users.find((u) => u.externalId === 'ops.one');
    expect(event).toMatchObject({
      action: 'vehicle.create',
      entity: 'core.vehicle',
      actor_id: operator?.id,
      details: { fileName: 'holdings.xlsx', sheet: 'Sheet 1', row: 4 },
    });
    expect(event?.details).toMatchObject({
      vehicle: { before: null, after: 'Sample Beach Co-Invest I' },
      vintage: { before: null, after: '2024' },
    });
    // A person's address is theirs: the trail names the record, not the address.
    const [contact] = (await ops.records('contact')).items;
    expect(JSON.stringify(await eventsOf(h, contact?.id))).not.toContain('ada@example.test');
  });

  it('changes nothing when the same records come again in another file', async () => {
    const before = await countOf(h, 'audit.event');
    const reading = await ops.read([...book.map((r) => ({ ...r, sheet: 'Another' })), ...people]);
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(new Set(effectsOf(reading.rows))).toEqual(new Set(['unchanged']));
    expect(reading.opens).toEqual([]);
    expect(await countOf(h, 'audit.event')).toBe(before);
  });

  it('shows what a changed row changes, and writes only that', async () => {
    const rows: GivenRow[] = [
      { kind: 'vehicle', values: { vehicle: 'sample beach co invest i', vintage: '2025' } },
      {
        kind: 'client_commitment',
        values: {
          client: 'Sample Pension Plan',
          vehicle: 'Sample Beach Co-Invest I',
          committed: '30000000.00',
        },
      },
    ];
    const staged = await ops.take(rows);
    expect(problemsOf(staged.rows)).toEqual([]);
    expect(changesOf(staged.rows[0])).toEqual(['Vintage: 2024 to 2025']);
    expect(changesOf(staged.rows[1])).toEqual(['Commitment: 25000000.00 to 30000000.00']);
    await head.command(staged.id, { command: 'approve', reason: 'The latest list of commitments' });
    const [lp] = (await ops.records('client_commitment')).items;
    expect(lp?.values.committed).toBe('30000000.00');
    const events = await eventsOf(h, lp?.id);
    expect(events.map((e) => e.action)).toEqual(['lp_commitment.create', 'lp_commitment.update']);
    expect(events[1]).toMatchObject({
      reason: 'The latest list of commitments',
      details: { committed: { before: '25000000.00', after: '30000000.00' } },
    });
  });
});

describe('names that are close', () => {
  it('asks which record a near name means, and keeps the answer as another name', async () => {
    const rows: GivenRow[] = [
      { kind: 'vehicle', values: { vehicle: 'Sample Beach Coinvest One', vintage: '2025' } },
      {
        kind: 'sponsor',
        values: { sponsor: 'Example Growth Partner', geography: 'geography.europe' },
      },
    ];
    const asked = await ops.read(rows);
    const near = asked.rows[1];
    expect(near?.effect).toBe('problem');
    expect(near?.links[0]).toMatchObject({ party: 'sponsor', state: 'near' });
    const [candidate] = near?.links[0]?.candidates ?? [];
    expect(candidate?.name).toBe('Example Growth Partners');
    expect(near?.findings.some((f) => f.code.includes('near'))).toBe(true);

    const settled = await takeAndApprove(ops, rows.slice(1), {
      names: [
        { party: 'sponsor', name: 'Example Growth Partner', recordId: candidate?.id ?? null },
      ],
    });
    expect(settled.rows[0]?.status).toBe('promoted');
    expect((await ops.records('sponsor')).items.map((s) => s.values.geography)).toEqual([
      'geography.europe',
    ]);
    // From now on the other name is the sponsor's too.
    const after = await ops.read(rows.slice(1));
    expect(effectsOf(after.rows)).toEqual(['unchanged']);
    const names = await h.runtime.db.query<{ alias: string }>(
      'select alias from core.record_alias',
    );
    expect(names.map((n) => n.alias)).toEqual(['Example Growth Partner']);
  });

  it('opens a new record when the person says the name is a new one', async () => {
    const rows: GivenRow[] = [{ kind: 'sponsor', values: { sponsor: 'Example Growth Partnersz' } }];
    const settled = await takeAndApprove(ops, rows, {
      names: [{ party: 'sponsor', name: 'Example Growth Partnersz', recordId: null }],
    });
    expect(settled.rows[0]?.effect).toBe('new');
    expect((await ops.records('sponsor')).items).toHaveLength(2);
  });
});

describe('a form', () => {
  it('adds one record in one step', async () => {
    const saved = await ops.enter({
      kind: 'vehicle',
      values: {
        vehicle: 'Trial Harbor Primary Program',
        vehicleType: 'vehicle_type.primary_program',
      },
    });
    expect(saved.source).toBe('entry');
    expect(saved.fileName).toBe('Vehicle form');
    expect(saved.rows).toHaveLength(1);
    expect(saved.rows[0]).toMatchObject({ status: 'promoted', effect: 'new', row: 1 });
    const found = (await ops.records('vehicle', '?q=harbor')).items;
    expect(found.map((v) => v.title)).toEqual(['Trial Harbor Primary Program']);
    expect(found[0]?.source).toBe('Entered in the Vehicle form');
  });

  it('changes a record on file, clears what is emptied and leaves what is not sent', async () => {
    const [company] = (await ops.records('company')).items;
    await deal.enter({
      kind: 'company',
      recordId: company?.id ?? '',
      values: { sector: 'sector.industrials', geography: null },
    });
    const [after] = (await ops.records('company')).items;
    expect(after?.values).toMatchObject({
      company: 'Trial Cedar Holdings',
      sector: 'sector.industrials',
      geography: null,
      alsoKnownAs: 'TCH Group; Trial Cedar',
    });
    const events = await eventsOf(h, company?.id);
    expect(events.at(-1)?.details).toMatchObject({
      sector: { before: 'sector.software', after: 'sector.industrials' },
      geography: { before: 'geography.north_america', after: null },
    });
  });

  it('renames a record and keeps the name it had', async () => {
    const [company] = (await ops.records('company')).items;
    await ops.enter({
      kind: 'company',
      recordId: company?.id ?? '',
      values: { company: 'Trial Juniper Holdings' },
    });
    const [after] = (await ops.records('company')).items;
    expect(after?.values.company).toBe('Trial Juniper Holdings');
    expect(after?.values.alsoKnownAs).toContain('Trial Cedar Holdings');
    const reading = await ops.read([
      {
        kind: 'company',
        values: { company: 'Trial Cedar Holdings', sector: 'sector.industrials' },
      },
    ]);
    expect(effectsOf(reading.rows)).toEqual(['unchanged']);
  });

  it('says beside each field what to correct, and keeps nothing', async () => {
    const before = await countOf(h, 'stg.intake_file');
    const refused = problemDetails.parse(
      (
        await ops
          .post('entries', { kind: 'vehicle', values: { vintage: '1066', currency: 'EURO' } })
          .expect(400)
      ).body,
    );
    expect(refused.errors?.map((e) => e.path)).toEqual(
      expect.arrayContaining(['values.vehicle', 'values.vintage', 'values.currency']),
    );
    expect(await countOf(h, 'stg.intake_file')).toBe(before);
  });

  it('asks about a name that is close to one on record', async () => {
    const refused = problemDetails.parse(
      (
        await ops
          .post('entries', {
            kind: 'fund',
            values: { fund: 'Example Growth Partners IV', sponsor: 'Exampel Growth Partners' },
          })
          .expect(400)
      ).body,
    );
    expect(refused.errors).toEqual([
      {
        path: 'values.sponsor',
        message: expect.stringContaining('Example Growth Partners') as unknown,
      },
    ]);
  });

  it('answers 404 for a record that is not there', async () => {
    await ops
      .post('entries', {
        kind: 'vehicle',
        recordId: '00000000-0000-4000-8000-000000000000',
        values: { vintage: '2024' },
      })
      .expect(404);
  });
});
