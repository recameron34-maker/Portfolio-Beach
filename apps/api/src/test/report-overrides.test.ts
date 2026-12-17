import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addMonths, containingQuarterEnd, latestQuarterEndOnOrBefore } from '@pb/calc';
import { isPackageRun, problemDetails, reportPackageDetail } from '@pb/contracts';
import type { ReportPackageDetail } from '@pb/contracts';
import type { SyntheticDataset } from '@pb/db';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { readZipDirectory, readZipEntry } from '@pb/xlsx/package';
import { approveStatistic, startHarness } from './harness.js';
import type { Harness } from './harness.js';

const BASE = '/api/v1/report-packages';
const PROBLEM = 'https://portfolio-beach.example/problems/';
const SET = 'The sponsor signed the sale of the company';
const WITHDRAWN = 'The buyer walked away from the sale';

type User = SyntheticDataset['users'][number];

/** An approver who is also investor relations on ir.one's clients, and investor relations with operations and no client. */
function extraUsers(dataset: SyntheticDataset): User[] {
  const clients = dataset.users.find((u) => u.externalId === 'ir.one')?.clientIds ?? [];
  return (
    [
      [1, 'both.entitled', ['investor_relations', 'approver'], clients],
      [4, 'ir.ops', ['investor_relations', 'operations'], []],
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
 * Report overrides (docs/18 section 19, decision 0031 D23): investor relations entitled to the
 * client set one on an element a template of the package's files marks, with a value of its
 * closed list and a reason, while the package is Draft or QA failed, and withdraw it with a
 * reason; a new override after a withdrawal is a new row. The package's read lists them and its
 * change log names each one. An override takes effect at the next generation, so until then the
 * failed checks are not overridden and whoever set or withdrew one neither overrides them nor
 * approves the package (SEC-5.6). Each test starts its own packages.
 */
describe('report overrides: set and withdrawn with a reason while a package is prepared', () => {
  let h: Harness;
  let period: string;
  let prior: string;
  let earlier: string;
  let clientA: string;
  let clientB: string;

  beforeAll(async () => {
    h = await startHarness({ extraUsers });
    period = latestQuarterEndOnOrBefore(h.dataset.asOf);
    prior = containingQuarterEnd(addMonths(period, -3));
    earlier = containingQuarterEnd(addMonths(prior, -3));
    // A gross package here becomes a document for each vehicle, which cites the latest approved
    // statistic as of its period end or an earlier day (decision 0031 S29). The seeded one is as
    // of the prior quarter, so one as of the oldest quarter a test here starts a package for
    // serves each quarter from that one to the prior.
    await approveStatistic(h, containingQuarterEnd(addMonths(earlier, -3)));
    const [a, b] = h.dataset.users.find((u) => u.externalId === 'ir.one')?.clientIds ?? [];
    if (a === undefined || b === undefined) throw new Error('ir.one has two clients');
    [clientA, clientB] = [a, b];
  });
  afterAll(async () => {
    await h.close();
  });

  let keys = 0;
  const keyOf = () => `pkg-ovr-${String(++keys).padStart(6, '0')}`;
  const send = (
    method: 'get' | 'post' | 'put' | 'delete',
    who: string,
    path: string,
    body?: object,
    headers: Record<string, string> = { 'idempotency-key': keyOf() },
  ) => {
    const req = h.http()[method](path).set('authorization', h.as(who)).set(headers);
    return body === undefined ? req : req.send(body);
  };
  const detailOf = (body: unknown): ReportPackageDetail => reportPackageDetail.parse(body);
  const read = async (who: string, id: string) =>
    detailOf((await send('get', who, `${BASE}/${id}`).expect(200)).body);
  const command = (who: string, id: string, body: object) =>
    send('post', who, `${BASE}/${id}/commands`, body);
  const run = async (who: string, id: string, body: object) =>
    detailOf((await command(who, id, body).expect(200)).body);
  const idOf = (externalId: string): string => {
    const id = h.dataset.users.find((u) => u.externalId === externalId)?.id;
    if (id === undefined) throw new Error(`no user ${externalId}`);
    return id;
  };
  const by = (externalId: string) => ({ id: idOf(externalId), name: expect.any(String) });
  /** Started by ir.one and generated: QA failed, or sent back to Draft once QA passed, with its content either way. */
  const prepared = async (clientId: string, periodEnd: string, basis: string, label: string) => {
    const body = { clientId, periodEnd, asOf: h.dataset.asOf, basis, label };
    const { id } = detailOf((await send('post', 'ir.one', BASE, body).expect(201)).body);
    const d = await run('ir.one', id, { command: 'generate' });
    return d.state === 'QAPassed' ? run('ir.one', id, { command: 'sendBack', reason: SET }) : d;
  };
  const elementOf = (d: ReportPackageDetail, n = 0): string => {
    const ref = d.content?.lines[n]?.ref;
    if (ref === undefined) throw new Error('the package holds no such line');
    return `realization:${ref}`;
  };
  const at = (id: string, element: string) => `${BASE}/${id}/overrides/${element}`;
  const set = (who: string, id: string, element: string, value = 'partial', headers?: object) =>
    send('put', who, at(id, element), { value, reason: SET }, headers as Record<string, string>);
  const withdraw = (who: string, id: string, element: string) =>
    send('delete', who, at(id, element), { reason: WITHDRAWN });
  const refusal = async (req: ReturnType<typeof send>, status: number) => {
    const { type, detail } = problemDetails.parse((await req.expect(status)).body);
    return { type, detail };
  };
  const refused = (detail: string) => ({ type: `${PROBLEM}workflow-precondition`, detail });

  it('investor relations set an override and withdraw it, each with a reason; a new one after a withdrawal is a new row, and every reader of the package reads them', async () => {
    const d = await prepared(clientA, period, 'gross', 'final');
    expect(d.state).toBe('QAFailed');
    const element = elementOf(d);
    const info = vi.spyOn(h.runtime.logger, 'info');
    const one = detailOf((await set('ir.one', d.id, element).expect(200)).body);
    expect(one.state).toBe('QAFailed');
    const live = {
      elementId: element,
      value: 'partial',
      reason: SET,
      setBy: by('ir.one'),
      setAt: expect.any(String),
      withdrawn: null,
    };
    expect(one.overrides).toEqual([live]);
    expect(one.changeLog.at(-1)).toEqual({
      at: expect.any(String),
      by: by('ir.one'),
      override: 'set',
      elementId: element,
      value: 'partial',
    });
    // One live override of an element: a second is refused, as is withdrawing what is not live.
    expect(await refusal(set('ir.one', d.id, element, 'full'), 409)).toEqual({
      type: `${PROBLEM}workflow-transition`,
      detail: 'report_override: set is not allowed from Set',
    });
    const off = detailOf((await withdraw('ir.one', d.id, element).expect(200)).body);
    const gone = {
      ...live,
      withdrawn: { by: by('ir.one'), at: expect.any(String), reason: WITHDRAWN },
    };
    expect(off.overrides).toEqual([gone]);
    expect((await refusal(withdraw('ir.one', d.id, element), 409)).detail).toBe(
      'report_override: withdraw is not allowed from NotSet',
    );
    const again = detailOf((await set('ir.one', d.id, element, 'full').expect(200)).body);
    expect(again.overrides).toEqual([gone, { ...live, value: 'full' }]);
    expect(
      again.changeLog.flatMap((e) => (isPackageRun(e) ? [] : [[e.override, e.value]])),
    ).toEqual([
      ['set', 'partial'],
      ['withdraw', 'partial'],
      ['set', 'full'],
    ]);
    for (const who of ['head.one', 'ops.one', 'ir.ops'])
      expect((await read(who, d.id)).overrides, who).toEqual(again.overrides);
    // The audit trail keeps who, the element, the value before and after, and the reason.
    expect(
      await h.runtime.db.query(
        `select action, actor_id, reason, details from audit.event where entity_id = $1 and action like 'report_package.override%' order by id`,
        [d.id],
      ),
    ).toEqual(
      [
        ['set', SET, null, 'partial'],
        ['withdraw', WITHDRAWN, 'partial', null],
        ['set', SET, null, 'full'],
      ].map(([action, reason, before, after]) => ({
        action: `report_package.override_${String(action)}`,
        actor_id: idOf('ir.one'),
        reason,
        details: { elementId: element, value: { before, after } },
      })),
    );
    // The telemetry counts them by kind: no package, no position, no value and no reason.
    expect(
      info.mock.calls
        .map((call) => call[0] as { event?: unknown } | undefined)
        .filter((line) => String(line?.event).startsWith('report_package.override')),
    ).toEqual([
      { event: 'report_package.override_set', kind: 'realization' },
      { event: 'report_package.override_withdraw', kind: 'realization' },
      { event: 'report_package.override_set', kind: 'realization' },
    ]);
    info.mockRestore();
  });

  it('refuses at once, in words, a position the content does not hold, an element no template marks and a value outside its list (422); nothing is written', async () => {
    const d = await prepared(clientA, prior, 'gross', 'preliminary');
    const ref = elementOf(d).slice('realization:'.length);
    expect(await refusal(set('ir.one', d.id, 'realization:INV-9999'), 422)).toEqual(
      refused(
        "report_override: the realization of INV-9999 names a position the package's latest content does not hold",
      ),
    );
    expect(await refusal(set('ir.one', d.id, `commentary:${ref}`), 422)).toEqual(
      refused(
        `report_override: the templates of this package do not let the commentary of ${ref} be overridden`,
      ),
    );
    expect(await refusal(set('ir.one', d.id, `realization:${ref}`, 'sold'), 422)).toEqual(
      refused(
        `report_override: sold is not a value of the realization of ${ref}, which takes none, partial or full`,
      ),
    );
    // Before its first generation a package holds no position; a net package has no file, so no
    // template of it marks anything.
    const body = {
      clientId: clientB,
      periodEnd: prior,
      asOf: h.dataset.asOf,
      basis: 'gross',
      label: 'preliminary',
    };
    const fresh = detailOf((await send('post', 'ir.one', BASE, body).expect(201)).body);
    expect((await refusal(set('ir.one', fresh.id, `realization:${ref}`), 422)).detail).toBe(
      `report_override: the realization of ${ref} names a position the package's latest content does not hold`,
    );
    const net = await prepared(clientA, period, 'net', 'final');
    expect((await refusal(set('ir.one', net.id, elementOf(net)), 422)).detail).toBe(
      `report_override: the templates of this package do not let the ${elementOf(net).replace(':', ' of ')} be overridden`,
    );
    for (const id of [d.id, fresh.id, net.id])
      expect((await read('ir.one', id)).overrides).toEqual([]);
  });

  it('answers 404 to whoever may not read the package as investor relations of its client, 403 to other roles, 400 to a body without a reason or a value in another shape', async () => {
    const d = await prepared(clientA, earlier, 'gross', 'preliminary');
    const element = elementOf(d);
    await set('ir.one', d.id, element).expect(200);
    const notFound = { type: `${PROBLEM}not-found`, detail: 'Reporting package not found' };
    for (const who of ['ir.two', 'ir.ops']) {
      expect(await refusal(set(who, d.id, elementOf(d, 1)), 404), who).toEqual(notFound);
      expect(await refusal(withdraw(who, d.id, element), 404), who).toEqual(notFound);
    }
    for (const who of ['head.one', 'ops.one', 'auditor', 'deal_team']) {
      await set(who, d.id, elementOf(d, 1)).expect(403);
      await withdraw(who, d.id, element).expect(403);
    }
    for (const body of [
      { value: 'none' },
      { value: 'none', reason: '   ' },
      { value: 'Sold out', reason: SET },
      { value: 'none', reason: SET, note: 'more' },
    ])
      await send('put', 'ir.one', at(d.id, elementOf(d, 1)), body).expect(400);
    await send('delete', 'ir.one', at(d.id, element), {}).expect(400);
    expect((await read('ir.one', d.id)).overrides.map((o) => o.withdrawn)).toEqual([null]);
  });

  it('refuses an element id the contract does not take as a 400 on its path, before the package is read, and never an internal error', async () => {
    const d = await prepared(clientB, prior, 'net', 'preliminary');
    for (const bad of ['realization:%00', 'nonsense', `realization:${'X'.repeat(65)}`]) {
      for (const req of [
        send('put', 'ir.one', at(d.id, bad), { value: 'partial', reason: SET }),
        send('delete', 'ir.one', at(d.id, bad), { reason: WITHDRAWN }),
      ]) {
        const { body } = await req.expect(400);
        expect(problemDetails.parse(body), bad).toMatchObject({
          type: `${PROBLEM}validation`,
          errors: [{ path: 'elementId' }],
        });
      }
    }
    expect((await read('ir.one', d.id)).overrides).toEqual([]);
  });

  it('keeps to the row version it was sent and answers a repeat of one key once', async () => {
    const d = await prepared(clientB, earlier, 'gross', 'preliminary');
    const element = elementOf(d);
    const stale = await refusal(
      set('ir.one', d.id, element, 'none', { 'if-match': '"1"', 'idempotency-key': keyOf() }),
      412,
    );
    expect(stale.type).toBe(`${PROBLEM}stale-row-version`);
    const fresh = { 'if-match': `"${d.rowVersion}"`, 'idempotency-key': keyOf() };
    const first = await set('ir.one', d.id, element, 'none', fresh).expect(200);
    const repeat = await set('ir.one', d.id, element, 'none', fresh).expect(200);
    expect(repeat.headers['idempotency-replayed']).toBe('true');
    expect(repeat.body).toEqual(first.body);
    expect(detailOf(first.body).rowVersion).toBeGreaterThan(d.rowVersion);
    expect((await read('ir.one', d.id)).overrides).toHaveLength(1);
  });

  it('takes effect at the next generation: until then the failed checks are not overridden, and whoever set or withdrew one never overrides them or approves the package (SEC-5.6)', async () => {
    const d = await prepared(clientB, period, 'gross', 'preliminary');
    expect(d.state).toBe('QAFailed');
    const element = elementOf(d);
    // The refusal names the box by its position as the package page does: the number, then the
    // company the content names it with.
    const ref = element.slice(element.indexOf(':') + 1);
    const company = d.content?.names?.lines[ref]?.company;
    expect(company).toEqual(expect.any(String));
    await set('both.entitled', d.id, element).expect(200);
    expect(
      await refusal(command('head.one', d.id, { command: 'overrideQa', reason: SET }), 422),
    ).toEqual(
      refused(
        `reporting_package: The override of the realization box of ${ref} ${company ?? ''} was set or withdrawn after the package was last generated, so no file shows the change yet. Investor relations entitled to this client must generate the package again. An approver can override the checks that still fail after that.`,
      ),
    );
    expect((await run('ir.one', d.id, { command: 'regenerate' })).state).toBe('QAFailed');
    expect(
      (await refusal(command('both.entitled', d.id, { command: 'overrideQa', reason: SET }), 422))
        .detail,
    ).toBe(
      'reporting_package: whoever set or withdrew an override of the package cannot override its failed checks (SEC-5.6)',
    );
    expect((await run('head.one', d.id, { command: 'overrideQa', reason: SET })).state).toBe(
      'QAPassed',
    );
    // Past QA nothing is set or withdrawn.
    const closed = refused(
      'report_override: an override is set or withdrawn only while the package is Draft or QA failed',
    );
    expect(await refusal(set('ir.one', d.id, elementOf(d, 1)), 422)).toEqual(closed);
    expect(await refusal(withdraw('ir.one', d.id, element), 422)).toEqual(closed);
    await run('ir.one', d.id, { command: 'submit' });
    expect(
      (await refusal(command('both.entitled', d.id, { command: 'approve' }), 422)).detail,
    ).toBe(
      'reporting_package: whoever set or withdrew an override of the package cannot approve it (SEC-5.6)',
    );
    expect((await run('head.one', d.id, { command: 'approve' })).state).toBe('Approved');
  });

  it('the next generation writes the override into its line and the outlook on record into every other, QA-OVR-01 passes, and no approved file holds the reason', async () => {
    const marker = 'MARKER-NEVER-ECHOED-0031';
    // A quarter no other test here starts a package for.
    const d = await prepared(
      clientA,
      containingQuarterEnd(addMonths(earlier, -3)),
      'gross',
      'final',
    );
    // Generation read the outlook on record for each position, under the preparer's rights:
    // none on record is none, never a guess.
    const recorded = await h.runtime.db.query<{ ref: string; outlook: string }>(
      `select i.investment_number as ref, o.outlook from mon.realization_outlook o
         join core.investment i on i.id = o.investment_id`,
    );
    const onRecord = new Map(
      recorded.map((r) => [r.ref, r.outlook.replace('realization_outlook.', '')]),
    );
    const lines = d.content?.lines ?? [];
    for (const line of lines)
      expect(line.realization, line.ref).toEqual(
        onRecord.has(line.ref) ? { value: onRecord.get(line.ref), source: 'record' } : null,
      );
    expect(lines.some((line) => line.realization !== null)).toBe(true);

    const element = elementOf(d);
    const ref = element.slice('realization:'.length);
    const value = lines[0]?.realization?.value === 'full' ? 'partial' : 'full';
    const reason = `${SET} ${marker}`;
    await send('put', 'ir.one', at(d.id, element), { value, reason }).expect(200);
    // Nothing moves until the next generation: the content still shows what generation found.
    expect((await read('ir.one', d.id)).content?.lines[0]?.realization).toEqual(
      lines[0]?.realization,
    );

    const again = d.state === 'Draft' ? 'generate' : 'regenerate';
    const next = await run('ir.one', d.id, { command: again });
    expect(next.content?.lines.map((line) => line.realization)).toEqual(
      lines.map((line) => (line.ref === ref ? { value, source: 'override' } : line.realization)),
    );
    expect(
      next.findings.filter((f) => f.rule === 'QA-OVR-01').map((f) => [f.entityRef, f.passed]),
    ).toEqual([[ref, true]]);
    // The content keeps the value and its source, never the reason.
    expect(JSON.stringify(next.content)).not.toContain(marker);

    if (next.state === 'QAFailed')
      await run('head.one', d.id, { command: 'overrideQa', reason: SET });
    await run('ir.one', d.id, { command: 'submit' });
    const approved = await run('head.one', d.id, { command: 'approve' });
    expect(approved.state).toBe('Approved');
    const words = value === 'full' ? 'Full' : 'Partial';
    let boxes = 0;
    for (const file of approved.files) {
      const path = `${BASE}/${d.id}/files/${file.code}${
        file.vehicleRef === null ? '' : `?vehicle=${encodeURIComponent(file.vehicleRef)}`
      }`;
      const bytes = new Uint8Array(
        (await send('get', 'ir.one', path).responseType('blob').expect(200)).body as Buffer,
      );
      for (const [name, entry] of readZipDirectory(bytes)) {
        const part = new TextDecoder().decode(
          await readZipEntry(bytes, entry, nodeInflateRaw, 50_000_000),
        );
        expect(part, `${file.fileName} ${name}`).not.toContain(marker);
        if (file.code !== 'client_summary_deck' || !name.startsWith('ppt/slides/slide')) continue;
        // Each shape of a slide by its name, with its words: the row of the position carries the
        // override in its box.
        const shapes = new Map(
          [...part.matchAll(/<p:sp>.*?name="([^"]+)".*?<\/p:sp>/gs)].map(([shape, named]) => [
            named,
            [...(shape ?? '').matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(([, t]) => t).join(''),
          ]),
        );
        for (const [named, text] of shapes) {
          const row = /^row\.(\d+)\.1$/.exec(named ?? '')?.[1];
          if (row === undefined || text !== ref || !shapes.has(`row.${row}.7`)) continue;
          expect(shapes.get(`row.${row}.7`)).toBe(words);
          boxes += 1;
        }
      }
    }
    expect(boxes).toBe(1);
  });
});
