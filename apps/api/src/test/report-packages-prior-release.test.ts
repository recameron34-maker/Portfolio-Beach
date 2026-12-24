import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { problemDetails, reportPackageDetail } from '@pb/contracts';
import type { ReportPackageDetail } from '@pb/contracts';
import type { SyntheticDataset } from '@pb/db';
import {
  PACKAGE_POSITIONS_PROBLEM,
  PACKAGE_POSITIONS_UNREAD,
  PACKAGE_PRIOR_RELEASE_PROBLEM,
  PACKAGE_PRIOR_RELEASE_UNREAD,
} from '@pb/workflows';
import { startHarness } from './harness.js';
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

// The walled position of the seed is sold in the third quarter of 2024, so a package of that
// quarter holds it. It leaves the client's vehicles after that package was released.
const SOLD = '2024-08-15';
const Q3 = '2024-09-30';
const Q4 = '2024-12-31';
const NEXT = '2025-03-31';
// A quarter before the walled position was entered: its package holds no walled position.
const OLDER = '2022-12-31';

/**
 * The true last release or no package (decision 0031, "Amended: S11, the prior release"; docs/18
 * section 5; docs/08 section 7, QA-TIE-01; SEC-5.3). A package ties each begin NAV to the last
 * package released to its client on its basis for an earlier quarter, and reads the releases as
 * its preparer does. A release that holds a position behind a wall is hidden from a preparer
 * outside it, also once the position has left the client's vehicles and that preparer reads every
 * position of them (a sale alone does not take it out: every position of a vehicle counts, sold
 * or not, migration 0056). Generating then asks, in the transaction that reads the book, whether
 * the last release on record is the last release the preparer reads, and refuses otherwise: the
 * package never ties to an older release, and never states that none was released.
 */
describe('reporting packages: the true last release or no package', () => {
  let h: Harness;
  let client: string;
  /** The position of the seed's wall, as the book holds it. */
  let walled: { number: string; company: string; sponsor: string; wall: string };

  beforeAll(async () => {
    h = await startHarness({ extraUsers });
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
    const found = h.dataset.users.find((u) => u.externalId === 'ir.two')?.clientIds[0];
    if (found === undefined) throw new Error('ir.two has no client');
    client = found;
    // The test is not vacuous: the client is committed to the walled position's vehicle, and the
    // position was entered after the older quarter and before the quarter it is sold in.
    expect(
      h.dataset.lpCommitments.some(
        (l) => l.clientId === client && l.vehicleId === investment.vehicleId,
      ),
    ).toBe(true);
    expect(investment.entryDate > OLDER && investment.entryDate < SOLD).toBe(true);
    // The sale, written as the database owner: no route of the prototype records an exit.
    await h.runtime.db.query(
      'update core.investment set exit_date = $2::date, is_active = false where id = $1',
      [investment.id, SOLD],
    );
  });
  afterAll(async () => {
    await h.close();
  });

  let keys = 0;
  const get = (who: string, path: string) =>
    h.http().get(path).set('authorization', h.as(who)).set('x-request-id', 'req-pkg-prior');
  const post = (who: string, path: string, body: unknown) =>
    h
      .http()
      .post(path)
      .set('authorization', h.as(who))
      .set('x-request-id', 'req-pkg-prior')
      .set('idempotency-key', `pkg-prior-${String(++keys).padStart(6, '0')}`)
      .send(body as object);
  const detailOf = (body: unknown): ReportPackageDetail => reportPackageDetail.parse(body);
  const read = async (who: string, id: string) =>
    detailOf((await get(who, `${BASE}/${id}`).expect(200)).body);
  const started = async (who: string, periodEnd: string): Promise<ReportPackageDetail> =>
    detailOf(
      (
        await post(who, BASE, {
          clientId: client,
          periodEnd,
          asOf: h.dataset.asOf,
          basis: 'net',
          label: 'preliminary',
        }).expect(201)
      ).body,
    );
  const command = (who: string, id: string, body: Record<string, unknown>) =>
    post(who, `${BASE}/${id}/commands`, body);
  const run = async (who: string, id: string, body: Record<string, unknown>) =>
    detailOf((await command(who, id, body).expect(200)).body);
  /** Started, generated and released by the wall members: ir.two prepares, head.one approves. */
  const releasedBy = async (periodEnd: string): Promise<ReportPackageDetail> => {
    const { id } = await started('ir.two', periodEnd);
    const made = await run('ir.two', id, { command: 'generate' });
    if (made.state === 'QAFailed')
      await run('head.one', id, { command: 'overrideQa', reason: 'Reviewed with operations' });
    await run('ir.two', id, { command: 'submit' });
    await run('head.one', id, { command: 'approve' });
    return run('ir.two', id, { command: 'release' });
  };
  const generations = async (id: string): Promise<number> =>
    (
      await h.runtime.db.query<{ n: number }>(
        "select count(*)::int as n from audit.event where entity_id = $1 and action in ('report_package.generate', 'report_package.regenerate')",
        [id],
      )
    )[0]?.n ?? -1;
  /** The refusal, checked to say who must prepare the package and to name nothing. */
  const expectRefused = (
    body: unknown,
    code: string = PACKAGE_PRIOR_RELEASE_PROBLEM,
    detail: string = PACKAGE_PRIOR_RELEASE_UNREAD,
  ): void => {
    const problem = problemDetails.parse(body);
    expect(problem.status).toBe(422);
    expect(problem.type.endsWith(`/problems/${code}`)).toBe(true);
    expect(problem.detail).toBe(detail);
    const said = JSON.stringify(problem);
    for (const name of Object.values(walled)) expect(said).not.toContain(name);
    expect(problem.detail).not.toMatch(/\d/);
  };
  /** The begin NAV a package ties to: the end NAV of each line of a release that showed one. */
  const endNavOf = (release: ReportPackageDetail): Record<string, string> =>
    Object.fromEntries(
      (release.content?.lines ?? []).flatMap((l): [string, string][] =>
        l.endNav === null ? [] : [[l.ref, l.endNav]],
      ),
    );

  let q3: ReportPackageDetail;
  let q4: ReportPackageDetail;
  let older: ReportPackageDetail;

  it('refuses generate, 422, to a preparer who cannot read the last release, though they read every position of the client: the package never states that none was released', async () => {
    // The wall members release the quarter the walled position is sold in. No earlier package
    // was released to the client on this basis, so theirs ties to nothing, as before.
    q3 = await releasedBy(Q3);
    expect(q3.state).toBe('Released');
    expect(q3.content?.lines.map((l) => l.ref)).toContain(walled.number);
    expect(q3.content?.priorRelease).toBeNull();
    // The entitled preparer outside the wall does not read that release.
    await get('ir.outside', `${BASE}/${q3.id}`).expect(404);

    // Sold in the quarter before, the walled position still counts: something may be owed for it.
    q4 = await started('ir.outside', Q4);
    expectRefused(
      (await command('ir.outside', q4.id, { command: 'generate' }).expect(422)).body,
      PACKAGE_POSITIONS_PROBLEM,
      PACKAGE_POSITIONS_UNREAD,
    );
    // It is moved to a vehicle the client holds nothing of, written as the database owner. The
    // outsider now reads every position of the client's vehicles, so "every position or no
    // package" lets them through, and the last release decides.
    const committed = h.dataset.lpCommitments
      .filter((l) => l.clientId === client)
      .map((l) => l.vehicleId);
    const elsewhere = h.dataset.vehicles.find((v) => !committed.includes(v.id));
    if (elsewhere === undefined) throw new Error('the client is in every vehicle');
    await h.runtime.db.query(
      'update core.investment set vehicle_id = $2 where investment_number = $1',
      [walled.number, elsewhere.id],
    );
    expectRefused((await command('ir.outside', q4.id, { command: 'generate' }).expect(422)).body);
    // Nothing was written: the package is the Draft it was, with no content and no run.
    expect(await read('ir.outside', q4.id)).toEqual(q4);
    expect(await generations(q4.id)).toBe(0);
  });

  it('refuses likewise with an older release the preparer does read: the package never ties to it in place of the last one', async () => {
    // An older quarter, from before the walled position was entered, released after the fact:
    // every entitled reader reads it. The pick is by quarter, not by the day of a release.
    older = await releasedBy(OLDER);
    expect(older.content?.lines.map((l) => l.ref)).not.toContain(walled.number);
    await get('ir.outside', `${BASE}/${older.id}`).expect(200);
    expectRefused((await command('ir.outside', q4.id, { command: 'generate' }).expect(422)).body);
    expect(await read('ir.outside', q4.id)).toEqual(q4);
    expect(await generations(q4.id)).toBe(0);
  });

  it('refuses regenerate likewise, and leaves the failed package as it was', async () => {
    // A later quarter, started by the outsider and put at QA failed as the database owner can,
    // with the content of the older release, whose positions the outsider reads: a package past
    // Draft has a content, and this one names no walled position, so the outsider reads it.
    const draft = await started('ir.outside', NEXT);
    await h.runtime.db.query(
      "update rpt.package set state = 'QAFailed', content = (select content from rpt.package where id = $2) where id = $1",
      [draft.id, older.id],
    );
    const failed = await read('ir.outside', draft.id);
    expect(failed.state).toBe('QAFailed');
    expectRefused(
      (await command('ir.outside', draft.id, { command: 'regenerate' }).expect(422)).body,
    );
    expect(await read('ir.outside', draft.id)).toEqual(failed);
    expect(await generations(draft.id)).toBe(0);
  });

  it('a preparer who reads the last release generates as before, and the package ties to that release, line by line', async () => {
    const made = await run('ir.two', q4.id, { command: 'generate' });
    expect(['QAPassed', 'QAFailed']).toContain(made.state);
    // The begin NAV of every line is tied to the release of the quarter before, not to the
    // older one and not to nothing.
    expect(made.content?.priorRelease?.endNav).toEqual(endNavOf(q3));
    expect(Object.keys(endNavOf(q3)).length).toBeGreaterThan(0);
    const ties = made.findings.filter((f) => f.rule === 'QA-TIE-01');
    expect(ties.length).toBeGreaterThan(0);
    expect(ties.filter((f) => !f.passed)).toEqual([]);
    expect(ties.map((f) => f.entityRef)).not.toContain('package');
    expect(await generations(q4.id)).toBe(1);
  });
});
