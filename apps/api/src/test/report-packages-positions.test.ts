import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { addMonths, containingQuarterEnd, latestQuarterEndOnOrBefore } from '@pb/calc';
import { problemDetails, reportPackageDetail } from '@pb/contracts';
import type { ReportPackageDetail } from '@pb/contracts';
import { withUserContext } from '@pb/db';
import type { SyntheticDataset } from '@pb/db';
import { PACKAGE_POSITIONS_PROBLEM, PACKAGE_POSITIONS_UNREAD } from '@pb/workflows';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

const BASE = '/api/v1/report-packages';

type User = SyntheticDataset['users'][number];

/**
 * Two people the seed does not hold, both investor relations: one entitled to ir.two's client
 * and one entitled to every client. Both join every wall of the seed (wallMembers below), so
 * each reads every position of the clients they are entitled to; ir.two, entitled to the same
 * client, stays outside the wall on one of its positions.
 */
function extraUsers(dataset: SyntheticDataset): User[] {
  const user = (n: number, externalId: string, clientIds: string[]): User => ({
    id: `5f000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    externalId,
    displayName: `Test ${externalId.replace(/\./g, ' ')}`,
    email: `${externalId}@portfolio-beach.example`,
    roles: ['investor_relations'],
    clientIds,
  });
  const clientsOf = (externalId: string): string[] =>
    dataset.users.find((u) => u.externalId === externalId)?.clientIds ?? [];
  return [
    user(1, 'ir.walled', clientsOf('ir.two')),
    user(
      2,
      'ir.every',
      dataset.clients.map((c) => c.id),
    ),
  ];
}

/**
 * Every position or no package (decision 0031 S11, docs/18 section 5, SEC-5.3). A package is
 * built from what its preparer reads, so a preparer outside a deal wall would leave the walled
 * positions of the client out. Generating compares, in the transaction that reads the book, the
 * count of pb.client_position_counts with the positions the preparer's own read returned, and
 * a preparer who reads fewer is refused with a problem of its own whose sentence names nothing.
 */
describe('reporting packages: every position or no package', () => {
  let h: Harness;
  let period: string;
  let prior: string;
  let walledClient: string;
  /** The position of the seed's wall, as the book holds it. */
  let walled: { number: string; company: string; sponsor: string; wall: string };

  beforeAll(async () => {
    h = await startHarness({ extraUsers, wallMembers: ['ir.walled', 'ir.every'] });
    period = latestQuarterEndOnOrBefore(h.dataset.asOf);
    prior = containingQuarterEnd(addMonths(period, -3));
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
  /** What pb.client_position_counts answers a person about a client on a date. */
  const countFor = async (
    who: string,
    clientId: string,
    onDate: string,
  ): Promise<number | null> => {
    const person = h.dataset.users.find((u) => u.externalId === who);
    if (person === undefined) throw new Error(`no user ${who}`);
    return withUserContext(
      h.runtime.db.db,
      { userId: person.id, roles: person.roles, clientIds: person.clientIds },
      async (tx) => {
        const r = await tx.execute<{ n: number | null }>(
          sql`select pb.client_position_counts(${clientId}::uuid, ${onDate}::date) as n`,
        );
        return r.rows[0]?.n ?? null;
      },
    );
  };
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
    const draft = await started('ir.two', walledClient, prior);
    // ir.two reads every position of the client but the walled one, and is told the count of
    // the book only as the refusal: the function answers it, and the package says nothing more.
    expect(await countFor('ir.two', walledClient, prior)).toBe(
      await countFor('ir.walled', walledClient, prior),
    );
    expectRefused((await command('ir.two', draft.id, { command: 'generate' }).expect(422)).body);
    // Nothing was written: the package is the Draft it was, with no content and no run.
    expect(await read('ir.two', draft.id)).toEqual(draft);
    expect(await generations(draft.id)).toBe(0);
  });

  it('a preparer who reads every position generates as before: the package holds every position of the client, the walled one too', async () => {
    const draft = await started('ir.walled', walledClient, period);
    const d = detailOf(
      (await command('ir.walled', draft.id, { command: 'generate' }).expect(200)).body,
    );
    expect(['QAPassed', 'QAFailed']).toContain(d.state);
    const refs = (d.content?.lines ?? []).map((l) => l.ref);
    expect(refs).toContain(walled.number);
    expect(refs).toHaveLength((await countFor('ir.walled', walledClient, period)) ?? -1);
    expect(await generations(draft.id)).toBe(1);
  });

  it('counts what a package holds: for every seeded client and quarter, the count on record is the line count a reader of every position gets', async () => {
    // The quarters in which seeded positions exit, so a position exited in its quarter is held
    // and one exited before it is not, and the latest quarter.
    const quarters = [period, '2023-12-31', '2023-09-30', '2020-09-30'];
    let exitedHeld = 0;
    for (const client of h.dataset.clients)
      for (const periodEnd of quarters) {
        const draft = await started('ir.every', client.id, periodEnd, 'net');
        const d = detailOf(
          (await command('ir.every', draft.id, { command: 'generate' }).expect(200)).body,
        );
        const lines = d.content?.lines ?? [];
        const counted = await countFor('ir.every', client.id, periodEnd);
        expect(lines.length, `${client.name} ${periodEnd}`).toBe(counted);
        exitedHeld += lines.filter(
          (l) =>
            (h.dataset.investments.find((i) => i.investmentNumber === l.ref)?.exitDate ?? null) !==
            null,
        ).length;
      }
    // Some line is a position exited in its quarter: the exit rule was exercised.
    expect(exitedHeld).toBeGreaterThan(0);
  });

  /**
   * Runs `test` with a stand-in for pb.client_position_counts, written as the database owner and
   * put back after: a PL/pgSQL function of the same name and arguments whose `body` may use
   * `kept`, the count the migration's own rule gives.
   */
  const withCountStandIn = async (body: string, test: () => Promise<void>): Promise<void> => {
    const [fn] = await h.runtime.db.query<{ definition: string; source: string }>(
      "select pg_get_functiondef(p.oid) as definition, p.prosrc as source from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'pb' and p.proname = 'client_position_counts'",
    );
    if (fn === undefined) throw new Error('no pb.client_position_counts');
    await h.runtime.db.exec(
      `create or replace function pb.client_position_counts(client uuid, on_date date) returns integer
       language plpgsql stable security definer set search_path = pg_catalog, public as $stand$
       declare kept integer := (${fn.source});
       begin ${body} end $stand$`,
    );
    try {
      await test();
    } finally {
      await h.runtime.db.exec(fn.definition);
    }
  };

  it('takes both counts from one snapshot: the book and the count are read at repeatable read', async () => {
    const draft = await started('ir.walled', walledClient, '2024-12-31');
    await withCountStandIn(
      `if current_setting('transaction_isolation') <> 'repeatable read' then
         raise exception 'the count was taken at %', current_setting('transaction_isolation');
       end if;
       return kept;`,
      async () => {
        const d = detailOf(
          (await command('ir.walled', draft.id, { command: 'generate' }).expect(200)).body,
        );
        expect(['QAPassed', 'QAFailed']).toContain(d.state);
      },
    );
  });

  it('answers a change made since the snapshot as the conflict of a package that changed while the step ran, and writes nothing', async () => {
    const draft = await started('ir.walled', walledClient, '2024-09-30');
    await withCountStandIn(
      `raise exception using errcode = 'serialization_failure'; return kept;`,
      async () => {
        const refused = problemDetails.parse(
          (await command('ir.walled', draft.id, { command: 'generate' }).expect(409)).body,
        );
        expect(refused.type.endsWith('/problems/workflow-transition')).toBe(true);
        expect(refused.detail).toBe('The package changed while this ran');
      },
    );
    expect(await read('ir.walled', draft.id)).toEqual(draft);
    expect(await generations(draft.id)).toBe(0);
  });

  it('refuses a count on record that is short of the read: a definer that reads no row never passes a preparer', async () => {
    const draft = await started('ir.walled', walledClient, '2024-06-30');
    await withCountStandIn('return 0;', async () => {
      expectRefused(
        (await command('ir.walled', draft.id, { command: 'generate' }).expect(422)).body,
      );
    });
    expect(await read('ir.walled', draft.id)).toEqual(draft);
    // With the count of the migration back, the same preparer generates the same package.
    await command('ir.walled', draft.id, { command: 'generate' }).expect(200);
  });

  // Last: it adds a position to the book.
  it('refuses regenerate likewise, and leaves the failed package as it was', async () => {
    const draft = await started('ir.walled', walledClient, prior, 'net');
    await command('ir.walled', draft.id, { command: 'generate' }).expect(200);
    // Whatever the checks of the quarter found, the package is put at QA failed, as the owner can.
    await h.runtime.db.query("update rpt.package set state = 'QAFailed' where id = $1", [draft.id]);
    // A position of the client's walled vehicle enters the book behind a second wall nobody is
    // on: ir.walled still reads the package, whose lines it read, and not that position.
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
    const failed = await read('ir.walled', draft.id);
    expect(failed.state).toBe('QAFailed');
    expectRefused(
      (await command('ir.walled', draft.id, { command: 'regenerate' }).expect(422)).body,
    );
    expect(await read('ir.walled', draft.id)).toEqual(failed);
    expect(await generations(draft.id)).toBe(1);
  });
});
