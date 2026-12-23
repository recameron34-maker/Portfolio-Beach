import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addDays, addMonths, containingQuarterEnd, latestQuarterEndOnOrBefore } from '@pb/calc';
import {
  auditPage,
  problemDetails,
  reportPackageDetail,
  reportPackageDistribution,
} from '@pb/contracts';
import type { ReportPackageDetail, ReportPackageDistribution } from '@pb/contracts';
import type { SyntheticDataset } from '@pb/db';
import { approveStatistic, startHarness } from './harness.js';
import type { Harness } from './harness.js';

const BASE = '/api/v1/report-packages';
const PROBLEM = 'https://portfolio-beach.example/problems/';
const REPLAYED = 'idempotency-replayed';
const WORKBOOK = 'client_quarterly_workbook';
const DOCUMENT = 'vehicle_quarterly_document';
const NOT_FOUND = 'Reporting package not found';
const MISSING = 'f3000000-0000-4000-8000-0000000000ff';
/** Synthetic names of the people a file was sent to. */
const RECIPIENT = 'Avery Lindqvist';
const SECOND = 'Rowan Castellanos';

type User = SyntheticDataset['users'][number];

/** Investor relations who are also an approver, entitled to no client: they read every package and record none. */
function extraUsers(): User[] {
  return [
    {
      id: '5e000000-0000-4000-8000-000000000031',
      externalId: 'both.roles',
      displayName: 'Test both roles',
      email: 'both.roles@portfolio-beach.example',
      roles: ['investor_relations', 'approver'],
      clientIds: [],
    },
  ];
}

/**
 * The distribution log (docs/04 M19, docs/18 section 18, decision 0031 D27): a person records
 * that a kept file of a Released package was sent to someone on a day; the product sends
 * nothing. The clock reads the dataset's as-of date at noon, so a package released in a test is
 * released that day, and a file is sent that day or not at all.
 */
describe('reporting packages: the distribution log', () => {
  let h: Harness;
  let today: string;
  let released: ReportPackageDetail;
  let draft: ReportPackageDetail;

  const idOf = (externalId: string): string => {
    const user = h.dataset.users.find((u) => u.externalId === externalId);
    if (user === undefined) throw new Error(`no user ${externalId}`);
    return user.id;
  };
  const personOf = (externalId: string) => ({
    id: idOf(externalId),
    name: h.dataset.users.find((u) => u.externalId === externalId)?.displayName ?? '',
  });
  const post = (who: string, path: string, body: object, key: string = randomUUID()) =>
    h.http().post(path).set('authorization', h.as(who)).set('idempotency-key', key).send(body);
  const command = (who: string, id: string, body: object) =>
    post(who, `${BASE}/${id}/commands`, body);
  const detailOf = (body: unknown): ReportPackageDetail => reportPackageDetail.parse(body);
  const read = async (who: string, id: string): Promise<ReportPackageDetail> =>
    detailOf(
      (await h.http().get(`${BASE}/${id}`).set('authorization', h.as(who)).expect(200)).body,
    );
  const record = (who: string, id: string, body: object, key?: string) =>
    post(who, `${BASE}/${id}/distributions`, body, key);
  const recorded = async (who: string, body: object): Promise<ReportPackageDistribution> =>
    reportPackageDistribution.parse((await record(who, released.id, body).expect(201)).body);
  const problem = (body: unknown) => problemDetails.parse(body);
  const rows = (packageId: string) =>
    h.runtime.db.query<{ id: string }>(
      'select id from rpt.distribution_log where package_id = $1',
      [packageId],
    );
  const events = (entityId: string) =>
    h.runtime.db.query<{ actor_id: string; entity: string; details: unknown }>(
      "select actor_id, entity, details from audit.event where action = 'distribution.record' and entity_id = $1",
      [entityId],
    );

  beforeAll(async () => {
    h = await startHarness({ extraUsers });
    today = h.dataset.asOf;
    const period = latestQuarterEndOnOrBefore(today);
    const prior = containingQuarterEnd(addMonths(period, -3));
    // The vehicle document cites a statistic of the register: one as of the oldest quarter here.
    await approveStatistic(h, containingQuarterEnd(addMonths(prior, -6)));
    const clientA = h.dataset.users.find((u) => u.externalId === 'ir.one')?.clientIds[0] ?? '';
    const start = async (periodEnd: string) =>
      detailOf(
        (
          await post('ir.one', BASE, {
            clientId: clientA,
            periodEnd,
            asOf: today,
            basis: 'gross',
            label: 'preliminary',
          }).expect(201)
        ).body,
      );
    const { id } = await start(period);
    const generated = detailOf(
      (await command('ir.one', id, { command: 'generate' }).expect(200)).body,
    );
    if (generated.state === 'QAFailed')
      await command('head.one', id, {
        command: 'overrideQa',
        reason: 'Reviewed with operations; the breaks are understood',
      }).expect(200);
    await command('ir.one', id, { command: 'submit' }).expect(200);
    await command('head.one', id, { command: 'approve' }).expect(200);
    released = detailOf((await command('ops.one', id, { command: 'release' }).expect(200)).body);
    draft = await start(prior);
  });
  afterAll(async () => {
    await h.close();
  });

  it('records that the served file of a Released package was sent, keeping its version and hash, with an event of ids alone', async () => {
    expect(released.state).toBe('Released');
    expect(released.distributions).toEqual([]);
    const workbook = released.files.find((f) => f.code === WORKBOOK && f.vehicleRef === null)!;
    const info = vi.spyOn(h.runtime.logger, 'info');
    const entry = await recorded('ir.one', {
      code: WORKBOOK,
      recipient: `  ${RECIPIENT} `,
      sentOn: today,
    });
    const lines = info.mock.calls.map((call) => JSON.stringify(call));
    info.mockRestore();
    expect(entry).toEqual({
      id: entry.id,
      code: WORKBOOK,
      vehicleRef: null,
      format: 'xlsx',
      fileName: workbook.fileName,
      version: released.version,
      sha256: workbook.sha256,
      recipient: RECIPIENT,
      sentOn: today,
      note: null,
      recordedBy: personOf('ir.one'),
      recordedAt: `${today}T12:00:00.000Z`,
    });
    // Which package, which file and which record: never the recipient (decision 5, SEC-11.4).
    const [event] = await events(entry.id);
    expect(event).toEqual({
      actor_id: idOf('ir.one'),
      entity: 'rpt.distribution_log',
      details: { packageId: released.id, fileId: expect.any(String) as unknown },
    });
    expect(JSON.stringify(event)).not.toContain(RECIPIENT);
    // On the page of the trail it is the sending of that client's report, on that day.
    const trail = await h
      .http()
      .get(`/api/v1/audit/events?entityId=${entry.id}`)
      .set('authorization', h.as('ops.one'))
      .expect(200);
    expect(auditPage.parse(trail.body).items.map((e) => e.record)).toEqual([
      { name: released.client.name, date: today },
    ]);
    expect(trail.text).not.toContain(RECIPIENT);
    expect(lines.some((line) => line.includes('distribution.recorded'))).toBe(true);
    for (const line of lines) expect(line).not.toContain(RECIPIENT);
  });

  it('lists the records on the package to whoever reads it, in the order they were sent', async () => {
    const document = released.files.find((f) => f.code === DOCUMENT && f.vehicleRef === '1')!;
    const second = await recorded('ops.one', {
      code: DOCUMENT,
      vehicle: '1',
      recipient: SECOND,
      sentOn: today,
      note: 'Sent by courier.',
    });
    expect(second).toMatchObject({
      code: DOCUMENT,
      vehicleRef: '1',
      format: document.format,
      sha256: document.sha256,
      recordedBy: personOf('ops.one'),
      note: 'Sent by courier.',
    });
    for (const who of ['ir.one', 'ops.one', 'head.one', 'audit.one', 'deal.one', 'both.roles']) {
      const listed = (await read(who, released.id)).distributions;
      expect(
        listed.map((d) => d.recipient),
        who,
      ).toEqual([RECIPIENT, SECOND]);
      expect(listed[1], who).toEqual(second);
    }
    expect((await read('ir.one', draft.id)).distributions).toEqual([]);
  });

  it('records once per key: the same request again is the same record', async () => {
    const key = randomUUID();
    const body = { code: WORKBOOK, recipient: 'Morgan Ellery', sentOn: today };
    const first = await record('ops.two', released.id, body, key).expect(201);
    const before = (await rows(released.id)).length;
    const again = await record('ops.two', released.id, body, key).expect(201);
    expect(again.headers[REPLAYED]).toBe('true');
    expect(again.body).toEqual(first.body);
    expect(await rows(released.id)).toHaveLength(before);
  });

  it('answers 404 for a package the caller may not record for, and 403 to a role that records none', async () => {
    const body = { code: WORKBOOK, recipient: RECIPIENT, sentOn: today };
    const before = (await rows(released.id)).length;
    // Investor relations of another client do not read it; investor relations entitled to no
    // client read it as an approver, and it is not theirs to record (decision 6).
    for (const [who, id] of [
      ['ir.two', released.id],
      ['both.roles', released.id],
      ['ops.one', MISSING],
      ['ops.one', 'not-a-uuid'],
    ] as const) {
      const res = await record(who, id, body).expect(404);
      expect(problem(res.body), who).toMatchObject({
        type: `${PROBLEM}not-found`,
        detail: NOT_FOUND,
      });
    }
    for (const who of ['viewer.one', 'deal.one', 'head.one', 'audit.one', 'admin.one'])
      expect(problem((await record(who, released.id, body).expect(403)).body).type, who).toBe(
        `${PROBLEM}forbidden`,
      );
    expect(await rows(released.id)).toHaveLength(before);
  });

  it('refuses with a sentence a package not Released, a file it does not serve and a day out of range', async () => {
    const before = (await rows(released.id)).length;
    const refused = async (id: string, body: object) =>
      problem((await record('ir.one', id, body).expect(422)).body);
    const body = { code: WORKBOOK, recipient: RECIPIENT, sentOn: today };
    expect(await refused(draft.id, body)).toMatchObject({
      type: `${PROBLEM}workflow-precondition`,
      detail:
        'A distribution is recorded only for a Released package, and this package is not released yet.',
    });
    for (const file of [
      { code: 'no_such_template' },
      { code: WORKBOOK, vehicle: '1' },
      { code: DOCUMENT },
      { code: DOCUMENT, vehicle: '99' },
    ])
      expect((await refused(released.id, { ...body, ...file })).detail, JSON.stringify(file)).toBe(
        'The package serves no such file: record one of the files the package lists.',
      );
    expect((await refused(released.id, { ...body, sentOn: addDays(today, 1) })).detail).toMatch(
      /is after today, .*: record a distribution once the file has been sent\.$/,
    );
    expect((await refused(released.id, { ...body, sentOn: addDays(today, -1) })).detail).toMatch(
      /is before the package was released on .*: a file is not sent before its package is released\.$/,
    );
    const blank = await record('ir.one', released.id, { ...body, recipient: '  ' }).expect(400);
    expect(problem(blank.body).type).toBe(`${PROBLEM}validation`);
    expect(await rows(released.id)).toHaveLength(before);
  });
});
