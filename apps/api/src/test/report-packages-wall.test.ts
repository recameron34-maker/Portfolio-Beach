import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMonths, containingQuarterEnd, latestQuarterEndOnOrBefore } from '@pb/calc';
import {
  problemDetails,
  reportPackageDetail,
  reportPackageList,
  statisticName,
  statisticRegister,
} from '@pb/contracts';
import type { ReportPackageDetail } from '@pb/contracts';
import { approveStatistic, startHarness } from './harness.js';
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
    // A wall changes what the register's rule counts (a position of a walled sponsor is counted
    // as walled, finding R3), so each Approved statistic is withdrawn and approved again at the
    // recounted figure before the package cites it, as the product asks (finding 6).
    const register = statisticRegister.parse(
      (await get('head.one', '/api/v1/approved-statistics').expect(200)).body,
    );
    for (const live of register.statistics.filter((st) => st.state === 'Approved')) {
      await post('head.one', `/api/v1/approved-statistics/${live.id}/commands`, {
        command: 'withdraw',
        reason: 'Counted again once the sponsor went behind the wall.',
      }).expect(200);
      await approveStatistic(h, live.asOf, live.expiresAt, statisticName.parse(live.name));
    }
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

/**
 * An override's element in the change log walls a package as its lines do (migration 0044,
 * decision 0031 "Amended: D17"). An override names a position. While the package holds that
 * position its lines keep the package inside the position's wall; once a later generation no
 * longer holds it (the position left the quarter), the change log, the override and the
 * QA-OVR-01 finding still name it, so the package stays inside the wall.
 */
describe('reporting packages: an override on a walled position that a later generation drops', () => {
  let h: Harness;
  const MEMBER = 'ir.wall';
  const MEMBER_ID = '5e000000-0000-4000-8000-000000000067';
  // Entitled to the client or readers of every client, and none of them on the seeded wall.
  const OUTSIDE = ['ir.one', 'ops.one', 'audit.one'];
  const REASON = 'The sponsor signed the sale of the company in the quarter';
  let pkg: ReportPackageDetail;
  let position = { id: '', number: '', company: '' };
  let element = '';

  let keys = 0;
  const send = (
    method: 'get' | 'post' | 'put' | 'delete',
    who: string,
    path: string,
    body?: object,
  ) => {
    const req = h
      .http()
      [method](path)
      .set('authorization', h.as(who))
      .set('x-request-id', 'req-pkg-dropped')
      .set('idempotency-key', `pkg-dropped-${String(++keys).padStart(6, '0')}`);
    return body === undefined ? req : req.send(body);
  };
  const detailOf = (body: unknown): ReportPackageDetail => reportPackageDetail.parse(body);
  const run = async (command: string, reason?: string): Promise<ReportPackageDetail> =>
    detailOf(
      (
        await send('post', MEMBER, `${BASE}/${pkg.id}/commands`, {
          command,
          ...(reason === undefined ? {} : { reason }),
        }).expect(200)
      ).body,
    );
  const listed = async (who: string): Promise<string[]> =>
    reportPackageList.parse((await send('get', who, BASE).expect(200)).body).items.map((p) => p.id);

  beforeAll(async () => {
    // Investor relations entitled to the clients of ir.one, and a member of the seeded wall.
    h = await startHarness({
      extraUsers: (dataset) => [
        {
          id: MEMBER_ID,
          externalId: MEMBER,
          displayName: 'Test ir wall',
          email: 'ir.wall@portfolio-beach.example',
          roles: ['investor_relations'],
          clientIds: [...(dataset.users.find((u) => u.externalId === 'ir.one')?.clientIds ?? [])],
        },
      ],
    });
    const period = latestQuarterEndOnOrBefore(h.dataset.asOf);
    const priorQuarterEnd = containingQuarterEnd(addMonths(period, -3));
    const clientId = h.dataset.users.find((u) => u.externalId === 'ir.one')?.clientIds[0];
    const wall = h.dataset.walls[0];
    if (clientId === undefined || wall === undefined) throw new Error('the seed holds no wall');
    // Written as the database owner: walls have no route in the prototype.
    await h.runtime.db.query(
      'insert into core.wall_member (wall_id, user_id) values ($1::uuid, $2::uuid)',
      [wall.id, MEMBER_ID],
    );

    const created = detailOf(
      (
        await send('post', MEMBER, BASE, {
          clientId,
          periodEnd: period,
          asOf: h.dataset.asOf,
          basis: 'gross',
          label: 'final',
        }).expect(201)
      ).body,
    );
    pkg = created;
    pkg = await run('generate');
    // An override is set while the package is Draft or QA failed.
    if (pkg.state === 'QAPassed') pkg = await run('sendBack', 'To set an override');

    // A position of the package entered before the quarter and still held, on no wall, for which
    // no money moved in the quarter.
    const onWall = new Set(h.dataset.walls.flatMap((w) => w.records.map((r) => r.entityId)));
    const refs = new Set(pkg.content?.lines.map((l) => l.ref) ?? []);
    const pick = h.dataset.investments.find(
      (i) =>
        refs.has(i.investmentNumber) &&
        !onWall.has(i.id) &&
        i.exitDate === null &&
        i.entryDate < priorQuarterEnd &&
        !h.dataset.cashFlows.some((f) => f.investmentId === i.id && f.flowDate > priorQuarterEnd),
    );
    const company = h.dataset.portfolioCompanies.find((c) => c.id === pick?.portfolioCompanyId);
    if (pick === undefined || company === undefined) throw new Error('no position to wall');
    position = { id: pick.id, number: pick.investmentNumber, company: company.name };
    element = `realization:${position.number}`;

    // The position goes behind the wall, and the member overrides its realization.
    await h.runtime.db.query(
      "insert into core.walled_record (wall_id, entity, entity_id) values ($1::uuid, 'investment', $2::uuid)",
      [wall.id, position.id],
    );
    // A wall changes what the register's rule counts (it counts positions on no wall), so the
    // statistic the package cites is withdrawn and approved again, as the product asks (finding 6).
    for (const cited of pkg.content?.statistics ?? []) {
      await send('post', 'head.one', `/api/v1/approved-statistics/${cited.id}/commands`, {
        command: 'withdraw',
        reason: 'Counted again once the position went behind the wall.',
      }).expect(200);
      await approveStatistic(h, cited.asOf, cited.expiresAt);
    }
    const line = pkg.content?.lines.find((l) => l.ref === position.number);
    const value = line?.realization?.value === 'full' ? 'partial' : 'full';
    pkg = detailOf(
      (
        await send('put', MEMBER, `${BASE}/${pkg.id}/overrides/${element}`, {
          value,
          reason: REASON,
        }).expect(200)
      ).body,
    );
  });
  afterAll(async () => {
    await h.close();
  });

  it('while the package holds the walled position, a reader outside the wall does not read it', async () => {
    expect(pkg.content?.lines.map((l) => l.ref)).toContain(position.number);
    for (const who of OUTSIDE) await send('get', who, `${BASE}/${pkg.id}`).expect(404);
  });

  it('the position leaves the quarter, and the next generation no longer holds it', async () => {
    // Sold at the end of the quarter before with nothing owed from that day on (docs/08 section 2,
    // "After a sale"): its marks from then on are reopened and a zero is Locked. Written as the
    // database owner.
    const period = latestQuarterEndOnOrBefore(h.dataset.asOf);
    const exit = containingQuarterEnd(addMonths(period, -3));
    const query = (text: string, params: unknown[]) => h.runtime.db.query(text, params);
    await query(
      'update core.investment set exit_date = $1::date, is_active = false where id = $2::uuid',
      [exit, position.id],
    );
    await query(
      "update mon.valuation set state = 'Reopened', reopen_reason = 'Sold and paid in full' where investment_id = $1::uuid and state = 'Locked' and period_end >= $2::date",
      [position.id, exit],
    );
    await query(
      `insert into mon.valuation (investment_id, period_end, version, method, fair_value, state, lock_hash, approved_by, approved_at)
       select investment_id, $2::date, max(version) + 1, min(method), 0, 'Locked', 'hand-built-for-a-test', $3::uuid, now()
       from mon.valuation where investment_id = $1::uuid group by investment_id`,
      [position.id, exit, h.dataset.users.find((u) => u.externalId === 'head.one')?.id],
    );
    pkg = await run(pkg.state === 'Draft' ? 'generate' : 'regenerate');
    expect(pkg.content?.lines.map((l) => l.ref)).not.toContain(position.number);
    expect(Object.keys(pkg.content?.priorRelease?.endNav ?? {})).not.toContain(position.number);
    // The override, its entry in the change log and the finding of this run still name it.
    expect(pkg.overrides.map((o) => [o.elementId, o.reason, o.withdrawn])).toEqual([
      [element, REASON, null],
    ]);
    expect(pkg.changeLog.filter((e) => 'elementId' in e).map((e) => e.elementId)).toEqual([
      element,
    ]);
    const finding = pkg.findings.find(
      (f) => f.rule === 'QA-OVR-01' && f.entityRef === position.number,
    );
    expect(finding?.passed).toBe(false);
    expect(finding?.detail).toContain(position.company);
  });

  it('a reader outside the wall still gets 404 for the package, does not see it listed and cannot move it or its override', async () => {
    for (const who of OUTSIDE) {
      await send('get', who, `/api/v1/investments/${position.id}`).expect(404);
      const refused = await send('get', who, `${BASE}/${pkg.id}`).expect(404);
      expect(problemDetails.parse(refused.body).detail, who).toBe('Reporting package not found');
      expect(JSON.stringify(refused.body), who).not.toContain(position.number);
      expect(await listed(who), who).not.toContain(pkg.id);
    }
    await send('post', 'ir.one', `${BASE}/${pkg.id}/commands`, { command: 'regenerate' }).expect(
      404,
    );
    await send('post', 'ops.one', `${BASE}/${pkg.id}/commands`, { command: 'release' }).expect(404);
    await send('delete', 'ir.one', `${BASE}/${pkg.id}/overrides/${element}`, {
      reason: 'The buyer walked away from the sale',
    }).expect(404);
  });

  it('a member of the wall reads it as before, with the override and the finding', async () => {
    const seen = detailOf((await send('get', MEMBER, `${BASE}/${pkg.id}`).expect(200)).body);
    expect(seen.overrides.map((o) => o.elementId)).toEqual([element]);
    expect(seen.findings).toHaveLength(pkg.findings.length);
    expect(await listed(MEMBER)).toContain(pkg.id);
  });

  it('a withdrawal does not open it: the change log still names the position', async () => {
    const withdrawn = detailOf(
      (
        await send('delete', MEMBER, `${BASE}/${pkg.id}/overrides/${element}`, {
          reason: 'The buyer walked away from the sale',
        }).expect(200)
      ).body,
    );
    expect(withdrawn.overrides[0]?.withdrawn).not.toBeNull();
    for (const who of OUTSIDE) {
      await send('get', who, `${BASE}/${pkg.id}`).expect(404);
      expect(await listed(who), who).not.toContain(pkg.id);
    }
  });
});
