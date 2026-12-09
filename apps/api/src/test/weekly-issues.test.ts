import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  canonicalJson,
  problemDetails,
  weeklyIssueDetail,
  weeklyIssueList,
  weeklyReport,
} from '@pb/contracts';
import type { WeeklyIssueDetail, WeeklyReport } from '@pb/contracts';
import { buildWeeklyIssueContent, parseWeeklyNotes } from '@pb/report-engine';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

const LIVE = '/api/v1/reports/weekly';
const ISSUES = `${LIVE}/issues`;

/**
 * The weekly issue (docs/04 M12, docs/18 section 23, decision 0031 D29). Operations issue the
 * weekly report: the issue is the report as its issuer read it, with its hash, and never
 * changes. It says how many positions it holds of how many are on record, and is read by
 * whoever reads every position in it; anyone else gets 404 and still has the live page.
 */
describe('weekly issues', () => {
  let h: Harness;
  let first: WeeklyIssueDetail;
  let issuerReport: WeeklyReport;

  let keys = 0;
  const get = (who: string, path: string) =>
    h.http().get(path).set('authorization', h.as(who)).set('x-request-id', 'req-weekly-issue');
  const issue = (who: string, body: Record<string, unknown> = {}) =>
    h
      .http()
      .post(ISSUES)
      .set('authorization', h.as(who))
      .set('x-request-id', 'req-weekly-issue')
      .set('idempotency-key', `weekly-issue-${String(++keys).padStart(6, '0')}`)
      .send(body);
  const listed = async (who: string): Promise<string[]> =>
    weeklyIssueList.parse((await get(who, ISSUES).expect(200)).body).items.map((i) => i.id);
  const count = async (statement: string, params: unknown[] = []): Promise<number> =>
    (await h.runtime.db.query<{ n: number }>(statement, params))[0]?.n ?? -1;

  beforeAll(async () => {
    h = await startHarness();
    issuerReport = weeklyReport.parse((await get('ops.one', LIVE).expect(200)).body);
    first = weeklyIssueDetail.parse((await issue('ops.one').expect(201)).body);
  });
  afterAll(async () => {
    await h.close();
  });

  it('an issue is the report as its issuer reads it, with its hash', async () => {
    expect(first.report).toEqual(issuerReport);
    expect(first.asOf).toBe(h.dataset.asOf);
    expect(first.periodEnd).toBe(issuerReport.periodEnd);
    expect(first.version).toBe(1);
    const issuer = h.dataset.users.find((u) => u.externalId === 'ops.one');
    expect(first.issuedBy).toBe(issuer?.displayName);
    expect(first.report.preparedFor).toBe(issuer?.displayName);
    // The hash is that of the content: the report with its positions as the lines.
    // With the sentence its files print, as config words it on the day (decision 0031, D15).
    const reporting = (h.runtime.definitions as { reporting: { weeklyNotes?: unknown } }).reporting;
    const content = buildWeeklyIssueContent(first.report, {
      notes: parseWeeklyNotes(reporting.weeklyNotes),
    });
    expect(content.notes.map((n) => n.code)).toEqual(['classification']);
    expect(first.contentHash).toBe(
      createHash('sha256').update(canonicalJson(content)).digest('hex'),
    );
    // The page ranks its movers with the ranking a package uses: read again, the issue is the same.
    const again = weeklyIssueDetail.parse(
      (await get('ops.one', `${ISSUES}/${first.id}`).expect(200)).body,
    );
    expect(again).toEqual(first);
  });

  it('says how many positions it holds of how many on record', async () => {
    const onRecord = await count(
      'select count(*)::int as n from core.investment where entry_date <= $1 and (exit_date is null or exit_date > $1)',
      [first.asOf],
    );
    const held = first.report.positions.filter((p) => p.held).length;
    expect(first.positionsHeld).toBe(held);
    expect(first.positionsHeld).toBe(first.report.summary.activeInvestments);
    expect(first.positionsOnRecord).toBe(onRecord);
    // The seed walls a position operations do not read: the issue holds fewer than are on record.
    expect(first.positionsHeld).toBeLessThan(first.positionsOnRecord);
    // Every position the report names is listed: its movers, its stale marks, its notices.
    const refs = new Set(first.report.positions.map((p) => p.ref));
    for (const named of [
      ...first.report.movers,
      ...first.report.staleValuations,
      ...first.report.capitalActivity,
    ])
      if (named.investmentNumber !== null) expect(refs.has(named.investmentNumber)).toBe(true);
  });

  it('a second issue of a date is a new version, an explicit date issues that date, and both are listed newest first', async () => {
    const second = weeklyIssueDetail.parse(
      (await issue('ops.one', { asOf: first.asOf }).expect(201)).body,
    );
    expect(second.version).toBe(2);
    expect(second.id).not.toBe(first.id);
    const earlier = weeklyIssueDetail.parse(
      (await issue('ops.one', { asOf: '2025-05-15' }).expect(201)).body,
    );
    expect(earlier).toMatchObject({ asOf: '2025-05-15', periodEnd: '2025-03-31', version: 1 });
    expect(await listed('ops.one')).toEqual([second.id, first.id, earlier.id]);
    // The first issue is as it was.
    expect((await get('ops.one', `${ISSUES}/${first.id}`).expect(200)).body).toEqual(first);
  });

  it('a repeat with the same Idempotency-Key answers the first issue and issues nothing', async () => {
    const send = () =>
      h
        .http()
        .post(ISSUES)
        .set('authorization', h.as('ops.one'))
        .set('idempotency-key', 'weekly-issue-repeat-01')
        .send({ asOf: '2025-02-14' });
    const one = await send().expect(201);
    const two = await send().expect(201);
    expect(two.body).toEqual(one.body);
    expect(
      await count("select count(*)::int as n from rpt.weekly_issue where as_of = '2025-02-14'"),
    ).toBe(1);
  });

  it('is issued by operations alone; a body that is not a date is refused', async () => {
    for (const who of ['viewer', 'deal.three', 'head.one', 'ir.one', 'audit.one']) {
      expect(problemDetails.parse((await issue(who).expect(403)).body).status, who).toBe(403);
    }
    await h.http().post(ISSUES).send({}).expect(401);
    await issue('ops.one', { asOf: 'yesterday' }).expect(400);
    await issue('ops.one', { asOf: first.asOf, note: 'extra' }).expect(400);
  });

  it('writes one audit event with the version, the hash and the counts, and no content', async () => {
    const events = await h.runtime.db.query<{ details: Record<string, unknown>; actor_id: string }>(
      "select details, actor_id from audit.event where action = 'weekly_report.issue' and entity_id = $1",
      [first.id],
    );
    const issuer = h.dataset.users.find((u) => u.externalId === 'ops.one');
    expect(events).toHaveLength(1);
    expect(events[0]?.actor_id).toBe(issuer?.id);
    expect(events[0]?.details).toEqual({
      asOf: first.asOf,
      version: 1,
      contentHash: first.contentHash,
      positionsHeld: first.positionsHeld,
      positionsOnRecord: first.positionsOnRecord,
      state: { before: 'NotIssued', after: 'Issued' },
    });
  });

  it('an unknown issue is not found', async () => {
    await get('ops.one', `${ISSUES}/not-an-id`).expect(404);
    await get('ops.one', `${ISSUES}/00000000-0000-4000-8000-000000000000`).expect(404);
  });

  describe('once a position of the issue is behind a wall', () => {
    beforeAll(async () => {
      // Every signed-in reader of the open positions reads the issue until then.
      for (const who of ['viewer', 'audit.one', 'deal.three'])
        expect(await listed(who)).toContain(first.id);
      const ref = first.report.positions.find((p) => p.held)?.ref;
      if (ref === undefined) throw new Error('the issue holds no position');
      // Written as the database owner: walls have no route in the prototype.
      const wall = h.dataset.walls[0];
      if (wall === undefined) throw new Error('the seed holds no wall');
      await h.runtime.db.query(
        "insert into core.walled_record (wall_id, entity, entity_id) select $1::uuid, 'investment', i.id from core.investment i where i.investment_number = $2",
        [wall.id, ref],
      );
    });

    it('a reader who does not read every position in an issue gets 404 and still has the live page', async () => {
      for (const who of ['ops.one', 'viewer', 'audit.one', 'ir.one']) {
        const refused = await get(who, `${ISSUES}/${first.id}`).expect(404);
        expect(problemDetails.parse(refused.body).detail, who).toBe('Issued report not found');
        expect(await listed(who)).not.toContain(first.id);
        const live = weeklyReport.parse((await get(who, LIVE).expect(200)).body);
        expect(live.summary.activeInvestments).toBe(first.positionsHeld - 1);
      }
    });

    it('a reader inside the wall reads the issue as it was issued, whatever the live page shows now', async () => {
      // The seeded wall's members: a deal team member and the approver.
      for (const who of ['deal.three', 'head.one']) {
        const read = weeklyIssueDetail.parse(
          (await get(who, `${ISSUES}/${first.id}`).expect(200)).body,
        );
        expect(read, who).toEqual(first);
        expect(await listed(who), who).toContain(first.id);
      }
    });

    it('the next issue of the date holds one position fewer, of the same number on record', async () => {
      const next = weeklyIssueDetail.parse((await issue('ops.one').expect(201)).body);
      // The system actor numbers versions over every issue of the date, read or not.
      expect(next.version).toBe(3);
      expect(next.positionsHeld).toBe(first.positionsHeld - 1);
      expect(next.positionsOnRecord).toBe(first.positionsOnRecord);
    });
  });
});
