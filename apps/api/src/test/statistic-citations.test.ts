import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FixedClock } from '@pb/adapters';
import { addMonths, containingQuarterEnd, latestQuarterEndOnOrBefore } from '@pb/calc';
import { problemDetails, reportPackageDetail, statisticRegister } from '@pb/contracts';
import type { ApprovedStatistic, ReportPackageDetail } from '@pb/contracts';
import { approveStatistic, startHarness } from './harness.js';
import type { Harness } from './harness.js';

const PACKAGES = '/api/v1/report-packages';
const REGISTER = '/api/v1/approved-statistics';
const PRECONDITION = 'https://portfolio-beach.example/problems/workflow-precondition';

/**
 * A package cites the approved statistics register (decision 0031, As built: Group E, decision
 * 2): generation records the Approved statistic of each name its files cite with the latest
 * as-of date not after the period end, and refuses by name when there is none or it has
 * expired; approval reads each cited statistic again and refuses one withdrawn or expired since.
 * The clock reads 30 June 2025 at noon unless a test moves it, and puts it back. Each test
 * works on its own quarters, so their order does not matter.
 */
describe('a package cites the approved statistics register', () => {
  let h: Harness;
  let period: string;
  let prior: string;
  let clientA: string;
  let clientB: string;

  beforeAll(async () => {
    h = await startHarness();
    period = latestQuarterEndOnOrBefore(h.dataset.asOf);
    prior = containingQuarterEnd(addMonths(period, -3));
    const [a, b] = h.dataset.users.find((u) => u.externalId === 'ir.one')?.clientIds ?? [];
    if (a === undefined || b === undefined) throw new Error('ir.one has fewer than two clients');
    clientA = a;
    clientB = b;
  });
  afterAll(async () => {
    await h.close();
  });

  const clock = (): FixedClock => h.runtime.adapters.clock as FixedClock;
  const get = (who: string, path: string) => h.http().get(path).set('authorization', h.as(who));
  const post = (who: string, path: string, body: object) =>
    h
      .http()
      .post(path)
      .set('authorization', h.as(who))
      .set('idempotency-key', randomUUID())
      .send(body);
  const detailOf = (body: unknown): ReportPackageDetail => reportPackageDetail.parse(body);
  const command = (who: string, id: string, body: object) =>
    post(who, `${PACKAGES}/${id}/commands`, body);

  const register = async () =>
    statisticRegister.parse((await get('head.one', REGISTER).expect(200)).body).statistics;
  const cited = (s: ApprovedStatistic) => ({
    id: s.id,
    name: s.name,
    value: s.value,
    unit: s.unit,
    asOf: s.asOf,
    expiresAt: s.expiresAt,
  });

  /** One package in progress per client, quarter and basis: each test starts its own. */
  const started = async (periodEnd: string, basis: 'gross' | 'net' = 'gross', client = clientA) =>
    detailOf(
      (
        await post('ir.one', PACKAGES, {
          clientId: client,
          periodEnd,
          asOf: h.dataset.asOf,
          basis,
          label: 'preliminary',
        }).expect(201)
      ).body,
    );
  const generated = async (periodEnd: string, basis: 'gross' | 'net' = 'gross', client = clientA) =>
    detailOf(
      (
        await command('ir.one', (await started(periodEnd, basis, client)).id, {
          command: 'generate',
        }).expect(200)
      ).body,
    );
  /** Generated, its QA passed or overridden, and submitted: waiting for an approver. */
  const inReview = async (periodEnd: string): Promise<ReportPackageDetail> => {
    const d = await generated(periodEnd);
    if (d.state === 'QAFailed')
      await command('head.one', d.id, {
        command: 'overrideQa',
        reason: 'Reviewed with operations; the breaks are understood',
      }).expect(200);
    return detailOf((await command('ir.one', d.id, { command: 'submit' }).expect(200)).body);
  };

  it('generation cites the latest Approved statistic not after the period end, and records it', async () => {
    const seeded = (await register()).find((s) => s.asOf === prior && s.state === 'Approved');
    expect(seeded).toBeDefined();
    const before = await generated(period);
    expect(before.content?.contentVersion).toBe(5);
    expect(before.content?.statistics).toEqual([cited(seeded!)]);

    // A statistic as of the period end itself is the latest not after it; the earlier
    // quarter's package still cites the statistic as of its own quarter end.
    const latest = await approveStatistic(h, period);
    expect((await generated(period, 'gross', clientB)).content?.statistics).toEqual([
      cited(latest),
    ]);
    expect((await generated(prior)).content?.statistics).toEqual([cited(seeded!)]);
    // A net package becomes no file, so it cites no statistic.
    expect((await generated(period, 'net')).content?.statistics).toEqual([]);
  });

  it('with no Approved statistic as of the period end or earlier, generation is refused by name and nothing is written', async () => {
    const quarter = '2024-06-30';
    const draft = await started(quarter);
    const refused = problemDetails.parse(
      (await command('ir.one', draft.id, { command: 'generate' }).expect(422)).body,
    );
    expect(refused.type).toBe(PRECONDITION);
    expect(refused.detail).toBe(
      'Co-investments completed: no Approved statistic is as of Jun 30, 2024 or an earlier day, so the package cannot cite it. Investor relations propose one and another person approves it first.',
    );
    const after = detailOf((await get('ir.one', `${PACKAGES}/${draft.id}`).expect(200)).body);
    expect(after).toMatchObject({ state: 'Draft', content: null, rowVersion: 1, findings: [] });
  });

  it('an expired statistic refuses generation, and refuses approval if it expired since', async () => {
    const quarter = '2024-12-31';
    const short = await approveStatistic(h, quarter, '2025-07-31');
    const waiting = await inReview(quarter);
    expect(waiting.content?.statistics).toEqual([cited(short)]);
    try {
      // On its expiry day it may still be cited; the day after it may not.
      clock().set('2025-08-01T09:00:00Z');
      const refused = problemDetails.parse(
        (await command('head.one', waiting.id, { command: 'approve' }).expect(422)).body,
      );
      expect(refused.type).toBe(PRECONDITION);
      expect(refused.detail).toBe(
        'Co-investments completed as of Dec 31, 2024 expired on Jul 31, 2025, after the package cited it. Send the package back and generate it again to cite one that has not expired.',
      );
      const still = detailOf((await get('head.one', `${PACKAGES}/${waiting.id}`).expect(200)).body);
      expect(still).toMatchObject({ state: 'InReview', approvedAt: null });

      const draft = await started(quarter, 'gross', clientB);
      const again = problemDetails.parse(
        (await command('ir.one', draft.id, { command: 'generate' }).expect(422)).body,
      );
      expect(again.detail).toBe(
        'Co-investments completed as of Dec 31, 2024 expired on Jul 31, 2025, so the package cannot cite it. Investor relations propose it again with a later expiry and another person approves it first.',
      );
    } finally {
      clock().set(`${h.dataset.asOf}T12:00:00Z`);
    }
  });

  it('regenerate cites the register again, and is refused by name when the statistic was withdrawn since', async () => {
    const quarter = '2024-03-31';
    const statistic = await approveStatistic(h, quarter);
    const first = await generated(quarter);
    expect(first.content?.statistics).toEqual([cited(statistic)]);
    // Whatever the checks of the quarter found, the package is put at QA failed, as the owner can.
    await h.runtime.db.query("update rpt.package set state = 'QAFailed' where id = $1", [first.id]);
    await post('head.one', `${REGISTER}/${statistic.id}/commands`, {
      command: 'withdraw',
      reason: 'Counted before a late closing was booked.',
    }).expect(200);
    const failed = detailOf((await get('ir.one', `${PACKAGES}/${first.id}`).expect(200)).body);
    expect(failed.state).toBe('QAFailed');
    const refused = problemDetails.parse(
      (await command('ir.one', first.id, { command: 'regenerate' }).expect(422)).body,
    );
    expect(refused.type).toBe(PRECONDITION);
    expect(refused.detail).toBe(
      'Co-investments completed: no Approved statistic is as of Mar 31, 2024 or an earlier day, so the package cannot cite it. Investor relations propose one and another person approves it first.',
    );
    expect(detailOf((await get('ir.one', `${PACKAGES}/${first.id}`).expect(200)).body)).toEqual(
      failed,
    );
  });

  it('a withdrawn statistic refuses approval by name', async () => {
    const quarter = '2024-09-30';
    const statistic = await approveStatistic(h, quarter);
    const waiting = await inReview(quarter);
    expect(waiting.content?.statistics).toEqual([cited(statistic)]);
    await post('head.one', `${REGISTER}/${statistic.id}/commands`, {
      command: 'withdraw',
      reason: 'Counted before a late closing was booked.',
    }).expect(200);
    const refused = problemDetails.parse(
      (await command('head.one', waiting.id, { command: 'approve' }).expect(422)).body,
    );
    expect(refused.type).toBe(PRECONDITION);
    expect(refused.detail).toBe(
      'Co-investments completed as of Sep 30, 2024 is no longer Approved: it was withdrawn after the package cited it. Send the package back and generate it again to cite the statistic approved now.',
    );
    expect(
      detailOf((await get('head.one', `${PACKAGES}/${waiting.id}`).expect(200)).body).state,
    ).toBe('InReview');
  });
});
