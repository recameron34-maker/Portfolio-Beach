import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { latestQuarterEndOnOrBefore } from '@pb/calc';
import { problemDetails, reportPackageDetail, reportPackageList } from '@pb/contracts';
import type { ReportPackageDetail } from '@pb/contracts';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

const BASE = '/api/v1/report-packages';

/**
 * The wall on reading a package (migration 0027, SEC-5.3, decision 0031 D17). A package is read
 * by whoever reads its client and every position its content holds. Anyone else gets 404 from
 * the detail, with its findings, from the list and from every command, as if the package did
 * not exist. A package with no content is read as before.
 */
describe('reporting packages: the wall on reading a package', () => {
  let h: Harness;
  let walled: ReportPackageDetail;
  let walledRef: string;
  let draft: ReportPackageDetail;

  let keys = 0;
  const get = (who: string, path: string) =>
    h.http().get(path).set('authorization', h.as(who)).set('x-request-id', 'req-pkg-wall');
  const post = (who: string, path: string, body: Record<string, unknown>) =>
    h
      .http()
      .post(path)
      .set('authorization', h.as(who))
      .set('x-request-id', 'req-pkg-wall')
      .set('idempotency-key', `pkg-wall-${String(++keys).padStart(6, '0')}`)
      .send(body);
  const listed = async (who: string): Promise<string[]> =>
    reportPackageList.parse((await get(who, BASE).expect(200)).body).items.map((p) => p.id);

  beforeAll(async () => {
    h = await startHarness();
    const period = latestQuarterEndOnOrBefore(h.dataset.asOf);
    const clientId = h.dataset.users.find((u) => u.externalId === 'ir.one')?.clientIds[0];
    if (clientId === undefined) throw new Error('ir.one has no client');
    const start = (basis: string) =>
      post('ir.one', BASE, {
        clientId,
        periodEnd: period,
        asOf: h.dataset.asOf,
        basis,
        label: 'preliminary',
      }).expect(201);
    const created = reportPackageDetail.parse((await start('gross')).body);
    walled = reportPackageDetail.parse(
      (await post('ir.one', `${BASE}/${created.id}/commands`, { command: 'generate' }).expect(200))
        .body,
    );
    const ref = walled.content?.lines[0]?.ref;
    if (ref === undefined) throw new Error('the generated package holds no position');
    walledRef = ref;
    draft = reportPackageDetail.parse((await start('net')).body);
    expect(draft.content).toBeNull();

    // The seeded wall is placed on one position of the package after it was generated. Written
    // as the database owner: walls have no route in the prototype.
    const wall = h.dataset.walls[0];
    if (wall === undefined) throw new Error('the seed holds no wall');
    await h.runtime.db.query(
      "insert into core.walled_record (wall_id, entity, entity_id) select $1::uuid, 'investment', i.id from core.investment i where i.investment_number = $2",
      [wall.id, walledRef],
    );
  });
  afterAll(async () => {
    await h.close();
  });

  it('an entitled reader outside the wall does not read a package that holds a walled position, nor its findings', async () => {
    // Investor relations entitled to the client, who prepared it; operations and the auditor,
    // who read every client.
    for (const who of ['ir.one', 'ops.one', 'audit.one']) {
      const refused = await get(who, `${BASE}/${walled.id}`).expect(404);
      expect(problemDetails.parse(refused.body).detail, who).toBe('Reporting package not found');
      expect(await listed(who), who).not.toContain(walled.id);
    }
  });

  it('a wall member reads it, with its lines and its findings', async () => {
    // The seeded wall names a deal team member and the approver.
    for (const who of ['deal.three', 'head.one']) {
      const seen = reportPackageDetail.parse(
        (await get(who, `${BASE}/${walled.id}`).expect(200)).body,
      );
      expect(seen.content?.lines.map((l) => l.ref)).toContain(walledRef);
      expect(seen.findings).toHaveLength(walled.findings.length);
      expect(seen.findings.length).toBeGreaterThan(0);
      expect(await listed(who), who).toContain(walled.id);
    }
  });

  it('a reader outside the wall cannot move it: every command is 404', async () => {
    const commands = `${BASE}/${walled.id}/commands`;
    await post('ir.one', commands, { command: 'regenerate' }).expect(404);
    await post('ir.one', commands, { command: 'submit' }).expect(404);
    await post('ops.one', commands, { command: 'release' }).expect(404);
    // Nothing moved: a member reads the state and the row version the generation left.
    const seen = reportPackageDetail.parse(
      (await get('head.one', `${BASE}/${walled.id}`).expect(200)).body,
    );
    expect(seen.state).toBe(walled.state);
    expect(seen.rowVersion).toBe(walled.rowVersion);
  });

  it('a package with no content is read as before', async () => {
    for (const who of ['ir.one', 'ops.one', 'audit.one', 'deal.three', 'head.one']) {
      await get(who, `${BASE}/${draft.id}`).expect(200);
      expect(await listed(who), who).toContain(draft.id);
    }
  });
});

/**
 * The wall on a sponsor is the wall on its positions (migration 0044, SEC-5.3, SEC-5.5, decision
 * 0031 D17 as amended). A position's row asks only its own wall, and every screen reads a
 * position with its sponsor, so a reader outside the wall of a sponsor is shown none of that
 * sponsor's positions. A package follows the screens: whoever does not read the sponsor of a
 * position in it gets 404 from the detail, the list and every command, as if it did not exist.
 */
describe('reporting packages: the wall on the sponsor of a position', () => {
  let h: Harness;
  let held: ReportPackageDetail;
  let position = { id: '', number: '' };
  let sponsor = { id: '', name: '' };
  // Readers of every client and of every position's own wall but this sponsor's: operations,
  // the auditor and the approver.
  const OUTSIDE = ['ops.one', 'audit.one', 'head.one'];
  // On the sponsor's wall: investor relations entitled to the client, who prepares the package,
  // and the second operator.
  const INSIDE = ['ir.one', 'ops.two'];

  let keys = 0;
  const get = (who: string, path: string) =>
    h.http().get(path).set('authorization', h.as(who)).set('x-request-id', 'req-pkg-sponsor');
  const post = (who: string, path: string, body: Record<string, unknown>) =>
    h
      .http()
      .post(path)
      .set('authorization', h.as(who))
      .set('x-request-id', 'req-pkg-sponsor')
      .set('idempotency-key', `pkg-sponsor-${String(++keys).padStart(6, '0')}`)
      .send(body);
  const listed = async (who: string): Promise<string[]> =>
    reportPackageList.parse((await get(who, BASE).expect(200)).body).items.map((p) => p.id);

  beforeAll(async () => {
    h = await startHarness();
    const period = latestQuarterEndOnOrBefore(h.dataset.asOf);
    const clientId = h.dataset.users.find((u) => u.externalId === 'ir.one')?.clientIds[0];
    if (clientId === undefined) throw new Error('ir.one has no client');
    // A position of the client held in the quarter and on no wall of its own.
    const vehicles = new Set(
      h.dataset.lpCommitments.filter((l) => l.clientId === clientId).map((l) => l.vehicleId),
    );
    const onWall = new Set(h.dataset.walls.flatMap((w) => w.records.map((r) => r.entityId)));
    const pick = h.dataset.investments.find(
      (i) =>
        vehicles.has(i.vehicleId) &&
        !onWall.has(i.id) &&
        i.entryDate <= period &&
        i.exitDate === null,
    );
    const named = h.dataset.sponsors.find((s) => s.id === pick?.sponsorId);
    if (pick === undefined || named === undefined) throw new Error('the seed holds no position');
    position = { id: pick.id, number: pick.investmentNumber };
    sponsor = { id: named.id, name: named.name };
    // Until the wall, a reader of every client reads the sponsor and the position.
    await get('ops.one', `/api/v1/sponsors/${sponsor.id}`).expect(200);
    await get('ops.one', `/api/v1/investments/${position.id}`).expect(200);

    // Written as the database owner: walls have no route in the prototype. A wall of the
    // sponsor alone, with the preparer and the second operator on it.
    await h.runtime.db.query(
      `with wall as (
         insert into core.wall (name, description) values ('Sponsor of a position test wall', 'One sponsor alone.') returning id
       ), members as (
         insert into core.wall_member (wall_id, user_id)
         select wall.id, u.id from wall, core.app_user u where u.external_id = any($2::text[])
       )
       insert into core.walled_record (wall_id, entity, entity_id) select id, 'sponsor', $1::uuid from wall`,
      [sponsor.id, INSIDE],
    );
    const created = reportPackageDetail.parse(
      (
        await post('ir.one', BASE, {
          clientId,
          periodEnd: period,
          asOf: h.dataset.asOf,
          basis: 'gross',
          label: 'preliminary',
        }).expect(201)
      ).body,
    );
    held = reportPackageDetail.parse(
      (await post('ir.one', `${BASE}/${created.id}/commands`, { command: 'generate' }).expect(200))
        .body,
    );
  });
  afterAll(async () => {
    await h.close();
  });

  it('the package holds the position and names its sponsor, as its preparer inside the wall read them', () => {
    expect(held.content?.lines.map((l) => l.ref)).toContain(position.number);
    expect(held.content?.names?.lines[position.number]?.sponsor).toBe(sponsor.name);
  });

  it('no screen shows the sponsor or the position to a reader outside the wall', async () => {
    for (const who of OUTSIDE) {
      await get(who, `/api/v1/sponsors/${sponsor.id}`).expect(404);
      await get(who, `/api/v1/investments/${position.id}`).expect(404);
    }
  });

  it('a reader outside the wall of the sponsor does not read the package, nor see it listed', async () => {
    for (const who of OUTSIDE) {
      const refused = await get(who, `${BASE}/${held.id}`).expect(404);
      expect(problemDetails.parse(refused.body).detail, who).toBe('Reporting package not found');
      expect(await listed(who), who).not.toContain(held.id);
    }
  });

  it('a reader outside the wall cannot move it: every command is 404, and nothing moved', async () => {
    const commands = `${BASE}/${held.id}/commands`;
    await post('head.one', commands, {
      command: 'overrideQa',
      reason: 'Reviewed with operations; the breaks are understood',
    }).expect(404);
    await post('head.one', commands, { command: 'approve' }).expect(404);
    await post('ops.one', commands, { command: 'release' }).expect(404);
    const seen = reportPackageDetail.parse(
      (await get('ops.two', `${BASE}/${held.id}`).expect(200)).body,
    );
    expect(seen.state).toBe(held.state);
    expect(seen.rowVersion).toBe(held.rowVersion);
  });

  it('a member of the wall reads it, with its lines and its findings', async () => {
    for (const who of INSIDE) {
      const seen = reportPackageDetail.parse(
        (await get(who, `${BASE}/${held.id}`).expect(200)).body,
      );
      expect(
        seen.content?.lines.map((l) => l.ref),
        who,
      ).toContain(position.number);
      expect(seen.findings, who).toHaveLength(held.findings.length);
      expect(await listed(who), who).toContain(held.id);
    }
  });
});
