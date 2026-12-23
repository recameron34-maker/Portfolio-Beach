import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { addMonths, containingQuarterEnd, latestQuarterEndOnOrBefore } from '@pb/calc';
import { problemDetails, reportPackageDetail } from '@pb/contracts';
import type { ReportPackageDetail } from '@pb/contracts';
import { withUserContext } from '@pb/db';
import type { SyntheticDataset } from '@pb/db';
import { packagePreparers } from '@pb/synthetic';
import { PACKAGE_POSITIONS_PROBLEM, PACKAGE_POSITIONS_UNREAD } from '@pb/workflows';
import { approveStatistic, startHarness } from './harness.js';
import type { Harness } from './harness.js';

const BASE = '/api/v1/report-packages';

type User = SyntheticDataset['users'][number];

/**
 * A person the seed does not hold: investor relations entitled to ir.two's client and on no
 * wall, so outside the wall on one of its positions. The seed seats ir.two on that wall
 * (docs/14 section 3), so ir.two reads every position of the client.
 */
function extraUsers(dataset: SyntheticDataset): User[] {
  const clients = dataset.users.find((u) => u.externalId === 'ir.two')?.clientIds ?? [];
  return [
    {
      id: '5f000000-0000-4000-8000-000000000001',
      externalId: 'ir.outside',
      displayName: 'Test ir outside',
      email: 'ir.outside@portfolio-beach.example',
      roles: ['investor_relations'],
      clientIds: clients,
    },
  ];
}

/**
 * Every position or no package (decision 0031 S11, docs/18 section 5, SEC-5.3). A package is
 * built from what its preparer reads, so a preparer outside a deal wall would leave the walled
 * positions of the client out. Generating asks pb.client_position_counts, in the transaction
 * that reads the book, whether the positions the preparer's own read returned are every position
 * on record, sold ones too (migration 0056), and a preparer who reads fewer is refused with a
 * problem of its own whose sentence names nothing. The function answers yes or no and never the
 * number (migration 0044).
 */
describe('reporting packages: every position or no package', () => {
  let h: Harness;
  let period: string;
  let prior: string;
  let walledClient: string;
  /** The position of the seed's wall, as the book holds it. */
  let walled: { number: string; company: string; sponsor: string; wall: string };

  beforeAll(async () => {
    h = await startHarness({ extraUsers });
    period = latestQuarterEndOnOrBefore(h.dataset.asOf);
    prior = containingQuarterEnd(addMonths(period, -3));
    // The vehicle document cites a statistic of the register: one as of the oldest quarter here.
    await approveStatistic(h, '2024-06-30');
    const wall = h.dataset.walls[0];
    const investment = h.dataset.investments.find((i) => i.id === wall?.records[0]?.entityId);
    if (wall === undefined || investment === undefined) throw new Error('the seed holds no wall');
    walled = {
      number: investment.investmentNumber,
      company:
        h.dataset.portfolioCompanies.find((c) => c.id === investment.portfolioCompanyId)?.name ??
        '',
      sponsor: h.dataset.sponsors.find((s) => s.id === investment.sponsorId)?.name ?? '',
      wall: wall.name,
    };
    const client = h.dataset.users.find((u) => u.externalId === 'ir.two')?.clientIds[0];
    if (client === undefined) throw new Error('ir.two has no client');
    walledClient = client;
    // The test is not vacuous: ir.two's client is committed to the walled position's vehicle.
    expect(
      h.dataset.lpCommitments.some(
        (l) => l.clientId === walledClient && l.vehicleId === investment.vehicleId,
      ),
    ).toBe(true);
  });
  afterAll(async () => {
    await h.close();
  });

  let keys = 0;
  const get = (who: string, path: string) =>
    h.http().get(path).set('authorization', h.as(who)).set('x-request-id', 'req-pkg-positions');
  const post = (who: string, path: string, body: unknown) =>
    h
      .http()
      .post(path)
      .set('authorization', h.as(who))
      .set('x-request-id', 'req-pkg-positions')
      .set('idempotency-key', `pkg-positions-${String(++keys).padStart(6, '0')}`)
      .send(body as object);
  const detailOf = (body: unknown): ReportPackageDetail => reportPackageDetail.parse(body);
  const read = async (who: string, id: string) =>
    detailOf((await get(who, `${BASE}/${id}`).expect(200)).body);
  const started = async (
    who: string,
    clientId: string,
    periodEnd: string,
    basis: 'gross' | 'net' = 'gross',
  ): Promise<ReportPackageDetail> =>
    detailOf(
      (
        await post(who, BASE, {
          clientId,
          periodEnd,
          asOf: h.dataset.asOf,
          basis,
          label: 'preliminary',
        }).expect(201)
      ).body,
    );
  const command = (who: string, id: string, body: Record<string, unknown>) =>
    post(who, `${BASE}/${id}/commands`, body);
  /**
   * What pb.client_position_counts answers a person about a client on a date for each count from
   * none to more than the seed holds, given as their own read: whether it is the count on record
   * and they read each of those positions (yes, no, or null for no answer).
   */
  const TRIED = 80;
  const answersFor = async (
    who: string,
    clientId: string,
    onDate: string,
  ): Promise<(boolean | null)[]> => {
    const person = h.dataset.users.find((u) => u.externalId === who);
    if (person === undefined) throw new Error(`no user ${who}`);
    return withUserContext(
      h.runtime.db.db,
      { userId: person.id, roles: person.roles, clientIds: person.clientIds },
      async (tx) => {
        const r = await tx.execute<{ answer: boolean | null }>(
          sql`select pb.client_position_counts(${clientId}::uuid, ${onDate}::date, read) as answer
              from generate_series(0, ${TRIED}::integer) as read order by read`,
        );
        return r.rows.map((row) => row.answer);
      },
    );
  };
  /** The counts a person is told yes for: one, the count on record, or none. */
  const confirmedFor = async (who: string, clientId: string, onDate: string): Promise<number[]> =>
    (await answersFor(who, clientId, onDate)).flatMap((answer, read) =>
      answer === true ? [read] : [],
    );
  const generations = async (id: string): Promise<number> =>
    (
      await h.runtime.db.query<{ n: number }>(
        "select count(*)::int as n from audit.event where entity_id = $1 and action in ('report_package.generate', 'report_package.regenerate')",
        [id],
      )
    )[0]?.n ?? -1;
  /** The refusal, checked to say who must prepare the package and to name nothing. */
  const expectRefused = (body: unknown): void => {
    const problem = problemDetails.parse(body);
    expect(problem.status).toBe(422);
    expect(problem.type.endsWith(`/problems/${PACKAGE_POSITIONS_PROBLEM}`)).toBe(true);
    expect(problem.detail).toBe(PACKAGE_POSITIONS_UNREAD);
    const said = JSON.stringify(problem);
    for (const name of Object.values(walled)) expect(said).not.toContain(name);
    expect(problem.detail).not.toMatch(/\d/);
  };

  it('refuses generate, 422, when the preparer reads fewer positions of the client than are on record, and the sentence says who must prepare it and names nothing', async () => {
    const draft = await started('ir.outside', walledClient, prior);
    // ir.outside reads every position of the client but the walled one. The function tells them
    // no for every count they could give, so the count of the book cannot be found by trying; a
    // member of the wall is told yes for one count alone, the count on record.
    expect(await answersFor('ir.outside', walledClient, prior)).toEqual(
      Array.from({ length: TRIED + 1 }, () => false),
    );
    expect(await confirmedFor('ir.two', walledClient, prior)).toHaveLength(1);
    // Nobody else is answered at all: not operations, who read every client, nor the auditor.
    for (const who of ['ops.one', 'audit.one', 'head.one'])
      expect(await answersFor(who, walledClient, prior), who).toEqual(
        Array.from({ length: TRIED + 1 }, () => null),
      );
    expectRefused(
      (await command('ir.outside', draft.id, { command: 'generate' }).expect(422)).body,
    );
    // Nothing was written: the package is the Draft it was, with no content and no run.
    expect(await read('ir.outside', draft.id)).toEqual(draft);
    expect(await generations(draft.id)).toBe(0);
  });

  it('a preparer who reads every position generates as before: the package holds every position of the client, the walled one too', async () => {
    const draft = await started('ir.two', walledClient, period);
    const d = detailOf(
      (await command('ir.two', draft.id, { command: 'generate' }).expect(200)).body,
    );
    expect(['QAPassed', 'QAFailed']).toContain(d.state);
    const refs = (d.content?.lines ?? []).map((l) => l.ref);
    expect(refs).toContain(walled.number);
    // The count on record is of every position entered by then, the settled sales too.
    const [counted] = await confirmedFor('ir.two', walledClient, period);
    expect(counted).toBeGreaterThanOrEqual(refs.length);
    expect(await generations(draft.id)).toBe(1);
  });

  it('counts every position entered by the quarter end, sold since or not, and the package holds those that were held or moved in the quarter', async () => {
    // The quarters in which seeded positions exit, and the latest quarter.
    const quarters = [period, '2023-12-31', '2023-09-30', '2020-09-30'];
    let soldInIt = 0;
    let settledBefore = 0;
    for (const client of h.dataset.clients)
      for (const periodEnd of quarters) {
        const vehicles = new Set(
          h.dataset.lpCommitments.filter((l) => l.clientId === client.id).map((l) => l.vehicleId),
        );
        const entered = h.dataset.investments.filter(
          (i) => vehicles.has(i.vehicleId) && i.entryDate <= periodEnd,
        );
        const start = containingQuarterEnd(addMonths(periodEnd, -3));
        // Every seeded sale is settled by the end of its quarter (docs/14), so a later quarter has
        // a line for one only when money came in then.
        const moved = new Set(
          h.dataset.cashFlows
            .filter((f) => f.flowDate > start && f.flowDate <= periodEnd)
            .map((f) => f.investmentId),
        );
        const shown = entered.filter(
          (i) => i.exitDate === null || i.exitDate > start || moved.has(i.id),
        );
        // The seed gives every client a preparer who reads every position (docs/14 section 3).
        const preparer = packagePreparers(h.dataset, client.id)[0]?.externalId ?? 'none';
        const draft = await started(preparer, client.id, periodEnd, 'net');
        const d = detailOf(
          (await command(preparer, draft.id, { command: 'generate' }).expect(200)).body,
        );
        const about = `${client.name} ${periodEnd}`;
        expect(await confirmedFor(preparer, client.id, periodEnd), about).toEqual([entered.length]);
        expect(
          (d.content?.lines ?? []).map((l) => l.ref),
          about,
        ).toEqual(shown.map((i) => i.investmentNumber).sort());
        soldInIt += shown.filter((i) => i.exitDate !== null && i.exitDate <= periodEnd).length;
        settledBefore += entered.length - shown.length;
      }
    // Both kinds were met: a sale in the quarter with its line, and an earlier one without.
    expect(soldInIt).toBeGreaterThan(0);
    expect(settledBefore).toBeGreaterThan(0);
  });

  /**
   * Runs `test` with a stand-in for pb.client_position_counts, written as the database owner and
   * put back after: a PL/pgSQL function of the same name and arguments whose `body` may use
   * `kept`, the answer the migration's own rule gives, and `read`, the count the caller gave.
   */
  const withCountStandIn = async (body: string, test: () => Promise<void>): Promise<void> => {
    const [fn] = await h.runtime.db.query<{ definition: string; source: string }>(
      "select pg_get_functiondef(p.oid) as definition, p.prosrc as source from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'pb' and p.proname = 'client_position_counts'",
    );
    if (fn === undefined) throw new Error('no pb.client_position_counts');
    await h.runtime.db.exec(
      `create or replace function pb.client_position_counts(client uuid, on_date date, read integer) returns boolean
       language plpgsql stable security definer set search_path = pg_catalog, public as $stand$
       declare kept boolean := (${fn.source});
       begin ${body} end $stand$`,
    );
    try {
      await test();
    } finally {
      await h.runtime.db.exec(fn.definition);
    }
  };

  it('takes both counts from one snapshot: the book and the count are read at repeatable read', async () => {
    const draft = await started('ir.two', walledClient, '2024-12-31');
    await withCountStandIn(
      `if current_setting('transaction_isolation') <> 'repeatable read' then
         raise exception 'the count was taken at %', current_setting('transaction_isolation');
       end if;
       return kept;`,
      async () => {
        const d = detailOf(
          (await command('ir.two', draft.id, { command: 'generate' }).expect(200)).body,
        );
        expect(['QAPassed', 'QAFailed']).toContain(d.state);
      },
    );
  });

  it('answers a change made since the snapshot as the conflict of a package that changed while the step ran, and writes nothing', async () => {
    const draft = await started('ir.two', walledClient, '2024-09-30');
    await withCountStandIn(
      `raise exception using errcode = 'serialization_failure'; return kept;`,
      async () => {
        const refused = problemDetails.parse(
          (await command('ir.two', draft.id, { command: 'generate' }).expect(409)).body,
        );
        expect(refused.type.endsWith('/problems/workflow-transition')).toBe(true);
        expect(refused.detail).toBe('The package changed while this ran');
      },
    );
    expect(await read('ir.two', draft.id)).toEqual(draft);
    expect(await generations(draft.id)).toBe(0);
  });

  it('refuses a count on record that is short of the read: a definer that reads no row never passes a preparer', async () => {
    const draft = await started('ir.two', walledClient, '2024-06-30');
    // A definer that reads no row counts none on record, and says so of any read but an empty one.
    await withCountStandIn('return client_position_counts.read = 0;', async () => {
      expectRefused((await command('ir.two', draft.id, { command: 'generate' }).expect(422)).body);
    });
    expect(await read('ir.two', draft.id)).toEqual(draft);
    // With the count of the migration back, the same preparer generates the same package.
    await command('ir.two', draft.id, { command: 'generate' }).expect(200);
  });

  it('answers a start over a package the caller cannot read as it answers any other start: 409 while that package is in progress, 422 without a reason once it is released, the next version with one, and never an internal error', async () => {
    const quarter = '2024-03-31';
    const body = {
      clientId: walledClient,
      periodEnd: quarter,
      asOf: h.dataset.asOf,
      basis: 'net',
      label: 'preliminary',
    };
    // A member of the wall starts and generates the package: it holds the walled position, so
    // the entitled preparer outside the wall neither reads it nor finds it listed.
    const held = await started('ir.two', walledClient, quarter, 'net');
    const made = detailOf(
      (await command('ir.two', held.id, { command: 'generate' }).expect(200)).body,
    );
    expect((made.content?.lines ?? []).map((l) => l.ref)).toContain(walled.number);
    await get('ir.outside', `${BASE}/${held.id}`).expect(404);
    const listed = (await get('ir.outside', BASE).expect(200)).body as { items: { id: string }[] };
    expect(listed.items.map((p) => p.id)).not.toContain(held.id);

    // The outsider starts a package for the same client, quarter and basis: the answer the
    // member of the wall gets, in the same words. One package is in progress per key, whoever
    // reads it.
    for (const who of ['ir.outside', 'ir.two']) {
      const refused = problemDetails.parse((await post(who, BASE, body).expect(409)).body);
      expect(refused.type.endsWith('/problems/workflow-transition'), who).toBe(true);
      expect(refused.detail, who).toBe(
        'A package for this client, period and basis is already in progress',
      );
      for (const name of Object.values(walled)) expect(JSON.stringify(refused)).not.toContain(name);
    }

    // Released by the members of the wall, the key takes a new version, with a reason.
    if (made.state === 'QAFailed')
      await command('head.one', held.id, { command: 'overrideQa', reason: 'Reviewed' }).expect(200);
    await command('ir.two', held.id, { command: 'submit' }).expect(200);
    await command('head.one', held.id, { command: 'approve' }).expect(200);
    await command('ir.two', held.id, { command: 'release' }).expect(200);
    await get('ir.outside', `${BASE}/${held.id}`).expect(404);
    for (const who of ['ir.outside', 'ir.two']) {
      const refused = problemDetails.parse((await post(who, BASE, body).expect(422)).body);
      expect(refused.type.endsWith('/problems/workflow-precondition'), who).toBe(true);
      expect(refused.detail, who).toBe(
        'A package for this client, period and basis was released; a new version needs a reason',
      );
    }
    const next = detailOf(
      (
        await post('ir.outside', BASE, {
          ...body,
          correctionReason: 'Restated after the release',
        }).expect(201)
      ).body,
    );
    expect(next).toMatchObject({ version: 2, state: 'Draft', content: null });
    // The new version is in progress in its turn.
    await post('ir.two', BASE, { ...body, correctionReason: 'Another reason' }).expect(409);
  });

  // Last: it adds a position to the book.
  it('refuses regenerate likewise, and leaves the failed package as it was', async () => {
    const draft = await started('ir.two', walledClient, prior, 'net');
    await command('ir.two', draft.id, { command: 'generate' }).expect(200);
    // Whatever the checks of the quarter found, the package is put at QA failed, as the owner can.
    await h.runtime.db.query("update rpt.package set state = 'QAFailed' where id = $1", [draft.id]);
    // A position of the client's walled vehicle enters the book behind a second wall nobody is
    // on: ir.two still reads the package, whose lines it read, and not that position.
    await h.runtime.db.query(
      `with added as (
         insert into core.investment (investment_number, vehicle_id, portfolio_company_id, sponsor_fund_id, sponsor_id, deal_type, entry_date)
         select 'INV-9901', vehicle_id, portfolio_company_id, sponsor_fund_id, sponsor_id, deal_type, entry_date
         from core.investment where investment_number = $1
         returning id
       ), wall as (
         insert into core.wall (name, description) values ('Test wall', 'Nobody is on it') returning id
       )
       insert into core.walled_record (wall_id, entity, entity_id)
       select wall.id, 'investment', added.id from wall, added`,
      [walled.number],
    );
    const failed = await read('ir.two', draft.id);
    expect(failed.state).toBe('QAFailed');
    expectRefused((await command('ir.two', draft.id, { command: 'regenerate' }).expect(422)).body);
    expect(await read('ir.two', draft.id)).toEqual(failed);
    expect(await generations(draft.id)).toBe(1);
  });
});
