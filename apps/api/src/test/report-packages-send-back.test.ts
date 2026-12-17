import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FixedClock } from '@pb/adapters';
import { addMonths, containingQuarterEnd, latestQuarterEndOnOrBefore } from '@pb/calc';
import { problemDetails, reportPackageDetail } from '@pb/contracts';
import type { ReportPackageDetail } from '@pb/contracts';
import type { SyntheticDataset } from '@pb/db';
import { approveStatistic, startHarness } from './harness.js';
import type { Harness } from './harness.js';

const BASE = '/api/v1/report-packages';
const PROBLEM = 'https://portfolio-beach.example/problems/';
const REPLAYED = 'idempotency-replayed';
const REASON = 'The cover letter names the wrong quarter';

type User = SyntheticDataset['users'][number];

/** An approver who is also investor relations, a second approver, investor relations with operations and no client, and a second investor relations user, on ir.one's clients. */
function extraUsers(dataset: SyntheticDataset): User[] {
  const clients = dataset.users.find((u) => u.externalId === 'ir.one')?.clientIds ?? [];
  return (
    [
      [1, 'both.entitled', ['investor_relations', 'approver'], clients],
      [5, 'head.two', ['approver'], []],
      [4, 'ir.ops', ['investor_relations', 'operations'], []],
      [6, 'ir.three', ['investor_relations'], clients],
    ] as const
  ).map(([n, externalId, roles, clientIds]) => ({
    id: `5e000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    externalId,
    displayName: `Test ${externalId.replace(/\./g, ' ')}`,
    email: `${externalId}@portfolio-beach.example`,
    roles: [...roles],
    clientIds: [...clientIds],
  }));
}

/**
 * Send back with a reason (docs/18 section 5, decision 0031 D18): a package found wrong at QA
 * passed, In review or Approved returns to Draft. The submitter, the reviewer, the approval
 * time and the content hash are cleared, the history keeps the earlier row, the reason is in
 * the audit trail and on the package, and the files of the approval sent back stay as records
 * that are no longer listed or served. Each test starts its own packages, for a client, quarter
 * and basis no other test of this file uses.
 */
describe('reporting packages: send back with a reason', () => {
  let h: Harness;
  let period: string;
  let prior: string;
  let earlier: string;
  let clientA: string;
  let clientB: string;
  let clientC: string;

  beforeAll(async () => {
    h = await startHarness({ extraUsers });
    period = latestQuarterEndOnOrBefore(h.dataset.asOf);
    prior = containingQuarterEnd(addMonths(period, -3));
    earlier = containingQuarterEnd(addMonths(prior, -3));
    // The vehicle document cites a statistic of the register: one as of the oldest quarter here.
    await approveStatistic(h, earlier);
    const [a, b] = h.dataset.users.find((u) => u.externalId === 'ir.one')?.clientIds ?? [];
    const c = h.dataset.users.find((u) => u.externalId === 'ir.two')?.clientIds[0];
    if (a === undefined || b === undefined || c === undefined) throw new Error('the seed clients');
    [clientA, clientB, clientC] = [a, b, c];
  });
  afterAll(async () => {
    await h.close();
  });

  let keys = 0;
  const keyOf = () => `pkg-back-${String(++keys).padStart(6, '0')}`;
  const get = (who: string, path: string) =>
    h.http().get(path).set('authorization', h.as(who)).set('x-request-id', 'req-pkg-back');
  const post = (who: string, path: string, body: unknown, key = keyOf()) =>
    h
      .http()
      .post(path)
      .set('authorization', h.as(who))
      .set('x-request-id', 'req-pkg-back')
      .set('idempotency-key', key)
      .send(body as object);
  const command = (who: string, id: string, body: Record<string, unknown>, key?: string) =>
    post(who, `${BASE}/${id}/commands`, body, key);
  const detailOf = (body: unknown): ReportPackageDetail => reportPackageDetail.parse(body);
  const read = async (who: string, id: string): Promise<ReportPackageDetail> =>
    detailOf((await get(who, `${BASE}/${id}`).expect(200)).body);
  const run = async (
    who: string,
    id: string,
    body: Record<string, unknown>,
  ): Promise<ReportPackageDetail> => detailOf((await command(who, id, body).expect(200)).body);
  const refusal = async (who: string, id: string, body: object, status: number) => {
    const { type, detail } = problemDetails.parse(
      (await command(who, id, body as Record<string, unknown>).expect(status)).body,
    );
    return { type, detail };
  };
  const sendBack = (who: string, id: string, reason = REASON) =>
    run(who, id, { command: 'sendBack', reason });
  const idOf = (externalId: string): string => {
    const id = h.dataset.users.find((u) => u.externalId === externalId)?.id;
    if (id === undefined) throw new Error(`no user ${externalId}`);
    return id;
  };
  const started = async (
    who: string,
    clientId: string,
    periodEnd: string,
    basis: string,
    label = 'preliminary',
  ) => {
    const body = { clientId, periodEnd, asOf: h.dataset.asOf, basis, label };
    return detailOf((await post(who, BASE, body).expect(201)).body);
  };
  /** Generated by `who` until QA passed, the approver overriding a failed gate. */
  const generated = async (who: string, id: string) => {
    const d = await run(who, id, { command: 'generate' });
    return d.state === 'QAFailed'
      ? run('head.one', id, { command: 'overrideQa', reason: 'Understood with operations' })
      : d;
  };
  const passed = async (who: string, clientId: string, periodEnd: string, basis: string) =>
    generated(who, (await started(who, clientId, periodEnd, basis)).id);
  const inReview = async (who: string, clientId: string, periodEnd: string, basis: string) =>
    run(who, (await passed(who, clientId, periodEnd, basis)).id, { command: 'submit' });
  const approved = async (who: string, clientId: string, periodEnd: string, basis: string) =>
    run('head.one', (await inReview(who, clientId, periodEnd, basis)).id, { command: 'approve' });
  const stored = async (id: string) =>
    (
      await h.runtime.db.query(
        'select state, submitted_by, reviewer_id, approved_at, content_hash, content is not null as has_content from rpt.package where id = $1',
        [id],
      )
    )[0];
  const keptRows = (id: string) =>
    h.runtime.db.query<{ code: string; sha256: string; content_hash: string; current: boolean }>(
      `select f.code, f.sha256, f.content_hash, f.locked_at is not distinct from p.approved_at as current
         from rpt.report_file f join rpt.package p on p.id = f.package_id where f.package_id = $1
        order by f.locked_at, f.code, f.vehicle_ref`,
      [id],
    );
  const filePath = (id: string, code: string, vehicleRef: string | null) =>
    `${BASE}/${id}/files/${code}${vehicleRef === null ? '' : `?vehicle=${vehicleRef}`}`;
  const download = (who: string, id: string, code: string, vehicleRef: string | null) =>
    get(who, filePath(id, code, vehicleRef)).responseType('blob');

  it('sends a package back from QA passed: investor relations entitled to the client, or an approver; 404 to investor relations not entitled', async () => {
    const byPreparer = await passed('ir.one', clientB, period, 'net');
    expect(byPreparer.state).toBe('QAPassed');
    // Investor relations not entitled to the client, whatever other role they hold: not found.
    for (const who of ['ir.ops', 'ir.two'])
      expect(
        await refusal(who, byPreparer.id, { command: 'sendBack', reason: REASON }, 404),
      ).toEqual({
        type: `${PROBLEM}not-found`,
        detail: 'Reporting package not found',
      });
    const back = await sendBack('ir.one', byPreparer.id);
    expect(back).toMatchObject({ state: 'Draft', reviewer: null, approvedAt: null });
    expect(back.sendBacks).toEqual([
      {
        at: expect.any(String),
        by: { id: idOf('ir.one'), name: expect.any(String) },
        from: 'QAPassed',
        reason: REASON,
      },
    ]);
    const byApprover = await passed('ir.one', clientB, prior, 'net');
    expect((await sendBack('head.one', byApprover.id)).state).toBe('Draft');
  });

  it('sends a package back from In review and from Approved: an approver, and no one else', async () => {
    for (const [d, from] of [
      [await inReview('ir.one', clientB, earlier, 'net'), 'InReview'],
      [await approved('ir.one', clientB, earlier, 'gross'), 'Approved'],
    ] as const) {
      expect(d.state).toBe(from);
      for (const who of ['ir.one', 'ops.one', 'ir.three'])
        expect(await refusal(who, d.id, { command: 'sendBack', reason: REASON }, 403), who).toEqual(
          {
            type: `${PROBLEM}forbidden`,
            detail: `reporting_package: sendBack from ${from} requires one of: approver`,
          },
        );
      expect((await read('ir.one', d.id)).state).toBe(from);
      const back = await sendBack('head.two', d.id);
      expect(back.state).toBe('Draft');
      expect(back.sendBacks.map((s) => [s.from, s.by.id])).toEqual([[from, idOf('head.two')]]);
    }
  });

  it('refuses a send back with no reason or a blank one (400), and from Draft, QA failed or Released (409); nothing moves', async () => {
    const draft = await started('ir.one', clientA, earlier, 'net');
    for (const body of [
      { command: 'sendBack' },
      { command: 'sendBack', reason: '    ' },
      { command: 'sendBack', reason: ' ok ' },
    ])
      await command('head.one', draft.id, body).expect(400);
    expect(
      await refusal('head.one', draft.id, { command: 'sendBack', reason: REASON }, 409),
    ).toEqual({
      type: `${PROBLEM}workflow-transition`,
      detail: 'reporting_package: sendBack is not allowed from Draft',
    });
    // Labelled final over the stale position, so the gate fails: QA failed has regenerate.
    const failed = await started('ir.one', clientA, period, 'net', 'final');
    expect((await run('ir.one', failed.id, { command: 'generate' })).state).toBe('QAFailed');
    expect(
      (await refusal('head.one', failed.id, { command: 'sendBack', reason: REASON }, 409)).detail,
    ).toBe('reporting_package: sendBack is not allowed from QAFailed');
    // Released is immutable: a correction is a new version. (Generated is a state the system
    // leaves within the generation's own step, so no person ever finds a package in it.)
    const released = await run('ir.two', (await approved('ir.two', clientC, earlier, 'net')).id, {
      command: 'release',
    });
    expect(
      (await refusal('head.one', released.id, { command: 'sendBack', reason: REASON }, 409)).detail,
    ).toBe('reporting_package: sendBack is not allowed from Released');
    for (const d of [draft, failed, released])
      expect((await read('head.one', d.id)).sendBacks).toEqual([]);
  });

  it('a send back clears the submitter, the reviewer, the approval time and the content hash; the history keeps the earlier row and the audit trail the reason', async () => {
    const d = await approved('ir.two', clientC, period, 'net');
    expect(await stored(d.id)).toMatchObject({
      state: 'Approved',
      submitted_by: idOf('ir.two'),
      reviewer_id: idOf('head.one'),
      content_hash: d.contentHash,
    });
    const info = vi.spyOn(h.runtime.logger, 'info');
    const back = await sendBack('head.one', d.id);
    const lines = info.mock.calls
      .map((call) => call[0])
      .filter((line) => (line as { event?: unknown }).event === 'report_package.sent_back');
    info.mockRestore();
    expect(back).toMatchObject({
      state: 'Draft',
      reviewer: null,
      approvedAt: null,
      contentHash: null,
    });
    // The content stays: Draft is where a person generates from.
    const cleared = { state: 'Draft', submitted_by: null, reviewer_id: null, content_hash: null };
    expect(await stored(d.id)).toEqual({ ...cleared, approved_at: null, has_content: true });
    const images = await h.runtime.db.query(
      `select row_image ->> 'state' as state, row_image ->> 'submitted_by' as submitted_by, row_image ->> 'reviewer_id' as reviewer_id, row_image ->> 'content_hash' as content_hash
         from rpt.package_history where row_id = $1 order by history_id`,
      [d.id],
    );
    expect(images).toContainEqual({
      state: 'Approved',
      submitted_by: idOf('ir.two'),
      reviewer_id: idOf('head.one'),
      content_hash: d.contentHash,
    });
    expect(images.at(-1)).toEqual(cleared);
    expect(
      await h.runtime.db.query(
        `select actor_id, reason, details from audit.event where action = 'report_package.send_back' and entity_id = $1`,
        [d.id],
      ),
    ).toEqual([
      {
        actor_id: idOf('head.one'),
        reason: REASON,
        details: {
          state: { before: 'Approved', after: 'Draft' },
          contentHash: { before: d.contentHash, after: null },
        },
      },
    ]);
    // The telemetry counts it by the state it left: no reason, no package and no person.
    expect(lines).toEqual([{ event: 'report_package.sent_back', from: 'Approved' }]);
  });

  it('after a send back from Approved the kept files are no longer listed or served, and a new approval keeps new ones, also when the content did not change', async () => {
    const first = await approved('ir.one', clientA, period, 'gross');
    expect(first.files.length).toBeGreaterThan(1);
    for (const f of first.files)
      await download('ir.one', first.id, f.code, f.vehicleRef).expect(200);

    const back = await sendBack('head.one', first.id);
    expect(back.files).toEqual([]);
    for (const who of ['ir.one', 'head.one', 'ops.one'])
      for (const f of first.files) {
        const refused = await get(who, filePath(first.id, f.code, f.vehicleRef)).expect(404);
        expect(problemDetails.parse(refused.body).detail, who).toBe('Report file not found');
      }
    // The files stay as records: none is deleted.
    const records = await keptRows(first.id);
    expect(records).toHaveLength(first.files.length);
    expect(records.every((r) => !r.current)).toBe(true);

    // Generated again from the same figures a minute later, submitted and approved: the same
    // content hash, a new approval time, and files of its own.
    (h.runtime.adapters.clock as FixedClock).advance(60_000);
    await generated('ir.one', first.id);
    await run('ir.one', first.id, { command: 'submit' });
    const again = await run('head.one', first.id, { command: 'approve' });
    expect(again.contentHash).toBe(first.contentHash);
    expect(again.approvedAt).not.toBe(first.approvedAt);
    expect(again.files.map((f) => [f.code, f.vehicleRef])).toEqual(
      first.files.map((f) => [f.code, f.vehicleRef]),
    );
    const kept = await keptRows(first.id);
    expect(kept).toHaveLength(2 * first.files.length);
    expect(
      kept
        .filter((r) => r.current)
        .map((r) => r.sha256)
        .sort(),
    ).toEqual(again.files.map((f) => f.sha256).sort());
    expect(kept.every((r) => r.content_hash === first.contentHash)).toBe(true);
    // The file served is the new approval's. Approved the same day, it prints the same lock (the
    // day, the version and the hash), so its bytes may equal the record's: it is a row of its own.
    for (const f of again.files) {
      const served = await download('ir.one', first.id, f.code, f.vehicleRef).expect(200);
      expect(
        createHash('sha256')
          .update(served.body as Buffer)
          .digest('hex'),
      ).toBe(f.sha256);
    }
  });

  it('never lets whoever generated a package approve it after it was sent back (SEC-5.6)', async () => {
    const d = await inReview('ir.one', clientB, prior, 'gross');
    // An approver who is also investor relations sends it back, then generates it again.
    await sendBack('both.entitled', d.id);
    await generated('both.entitled', d.id);
    await run('ir.three', d.id, { command: 'submit' });
    expect(await refusal('both.entitled', d.id, { command: 'approve' }, 422)).toEqual({
      type: `${PROBLEM}workflow-precondition`,
      detail:
        'reporting_package: whoever ran a generation of the package cannot approve it (SEC-5.6)',
    });
    // Whoever ran the first generation is refused too: a send back does not clear the change log.
    expect((await read('ir.one', d.id)).changeLog.map((r) => r.by.id)).toEqual([
      idOf('ir.one'),
      idOf('both.entitled'),
    ]);
    expect((await run('head.one', d.id, { command: 'approve' })).state).toBe('Approved');
  });

  it('never lets an approver who generated a package before its send back approve it after another person generated it again (SEC-5.6)', async () => {
    const d = await started('ir.one', clientB, period, 'gross');
    await generated('both.entitled', d.id);
    await run('ir.one', d.id, { command: 'submit' });
    await sendBack('head.one', d.id);
    await generated('ir.three', d.id);
    await run('ir.one', d.id, { command: 'submit' });
    expect(await refusal('both.entitled', d.id, { command: 'approve' }, 422)).toEqual({
      type: `${PROBLEM}workflow-precondition`,
      detail:
        'reporting_package: whoever ran a generation of the package cannot approve it (SEC-5.6)',
    });
    expect((await read('ir.one', d.id)).state).toBe('InReview');
  });

  it('a package sent back to Draft tells no reason for having no file that its next generation settles; a net package still says why', async () => {
    const old = await passed('ir.one', clientA, prior, 'gross');
    // Content as it was stored before names, notes, realizations and files (version 1),
    // written as the database owner.
    await h.runtime.db.exec(
      `update rpt.package set content = (content - 'contentVersion' - 'calcVersion' - 'totals' - 'sinceInception' - 'names' - 'notes' - 'statistics' - 'template' - 'files')
        || jsonb_build_object('lines', (select coalesce(jsonb_agg(l.line - 'realization' order by l.n), '[]'::jsonb)
          from jsonb_array_elements(content -> 'lines') with ordinality as l(line, n)))
        where id = '${old.id}'`,
    );
    expect((await read('ir.one', old.id)).fileRefusal).toBe('content_before_files');
    // Back in Draft the content is kept, but the next generation builds it anew.
    expect(await sendBack('ir.one', old.id)).toMatchObject({ state: 'Draft', fileRefusal: null });
    expect(await generated('ir.one', old.id)).toMatchObject({
      state: 'QAPassed',
      fileRefusal: null,
    });
    // The basis is the package's own, so a net package says why in Draft as in every state.
    const net = await passed('ir.one', clientA, prior, 'net');
    expect(net.fileRefusal).toBe('net_basis');
    expect(await sendBack('ir.one', net.id)).toMatchObject({
      state: 'Draft',
      fileRefusal: 'net_basis',
    });
  });

  it('the journey: passed, found wrong, sent back, generated again, approved', async () => {
    const d = await passed('ir.one', clientA, earlier, 'gross');
    expect(d.state).toBe('QAPassed');
    // The preparer finds it wrong before submitting it, and sends it back with a reason.
    let now = await sendBack('ir.one', d.id, 'A position is missing its sponsor note');
    expect(now.state).toBe('Draft');
    now = await generated('ir.one', d.id);
    expect(now.state).toBe('QAPassed');
    expect((await run('ir.one', d.id, { command: 'submit' })).state).toBe('InReview');
    now = await run('head.one', d.id, { command: 'approve' });
    expect(now).toMatchObject({ state: 'Approved', reviewer: { id: idOf('head.one') } });
    expect(now.changeLog).toHaveLength(2);
    expect(now.sendBacks).toEqual([
      {
        at: expect.any(String),
        by: { id: idOf('ir.one'), name: expect.any(String) },
        from: 'QAPassed',
        reason: 'A position is missing its sponsor note',
      },
    ]);
    // Everyone who reads the package reads the reason on it.
    for (const who of ['ir.three', 'ops.one', 'head.two'])
      expect(
        (await read(who, d.id)).sendBacks.map((s) => s.reason),
        who,
      ).toEqual(['A position is missing its sponsor note']);
  });

  it('replays a send back for the same key: it moves once and is audited once', async () => {
    const d = await inReview('ir.two', clientC, earlier, 'gross');
    const key = keyOf();
    const body = { command: 'sendBack', reason: REASON };
    const first = await command('head.one', d.id, body, key).expect(200);
    const count = async () =>
      (
        await h.runtime.db.query<{ n: number }>(
          `select count(*)::int as n from audit.event where action = 'report_package.send_back' and entity_id = $1`,
          [d.id],
        )
      )[0]?.n;
    expect(await count()).toBe(1);
    const again = await command('head.one', d.id, body, key).expect(200);
    expect(again.headers[REPLAYED]).toBe('true');
    expect(again.body).toEqual(first.body);
    expect(await count()).toBe(1);
    expect((await refusal('head.one', d.id, body, 409)).type).toBe(`${PROBLEM}workflow-transition`);
  });
});
