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
