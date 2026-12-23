import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FixedClock } from '@pb/adapters';
import { addDays, latestQuarterEndOnOrBefore } from '@pb/calc';
import { problemDetails, reportPackageDetail } from '@pb/contracts';
import type { ReportPackageDetail } from '@pb/contracts';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

const PACKAGES = '/api/v1/report-packages';
const WORKBOOK = 'client_quarterly_workbook';
const CHICAGO = 'America/Chicago';

/**
 * The day of the firm (decision 0041, D47). It is eight in the evening of the quarter's last day in
 * Chicago, June 30, 2025, and one in the morning of July 1 in UTC. Whatever happens now happened on
 * June 30 to the people it happened to, and that is the day the portal says and judges by.
 */
describe('the day is the day of the zone the portal is set to', () => {
  let h: Harness;
  let today: string;

  const post = (who: string, path: string, body: object) =>
    h
      .http()
      .post(path)
      .set('authorization', h.as(who))
      .set('idempotency-key', randomUUID())
      .send(body);

  beforeAll(async () => {
    h = await startHarness({
      clock: (asOf) => new FixedClock(`${addDays(asOf, 1)}T01:00:00Z`, CHICAGO),
    });
    today = h.dataset.asOf;
  });
  afterAll(async () => {
    await h.close();
  });

  it('is the evening of the as-of date, and tomorrow in UTC', () => {
    const { clock } = h.runtime.adapters;
    expect(today).toBe('2025-06-30');
    expect(clock.today()).toBe(today);
    expect(clock.now()).toBe('2025-07-01T01:00:00.000Z');
  });

  describe('a package released this evening', () => {
    let released: ReportPackageDetail;

    const detailOf = (body: unknown): ReportPackageDetail => reportPackageDetail.parse(body);
    const command = async (who: string, id: string, body: object): Promise<ReportPackageDetail> =>
      detailOf((await post(who, `${PACKAGES}/${id}/commands`, body).expect(200)).body);

    beforeAll(async () => {
      const period = latestQuarterEndOnOrBefore(today);
      const clientId = h.dataset.users.find((u) => u.externalId === 'ir.one')?.clientIds[0] ?? '';
      const about = { clientId, periodEnd: period, asOf: today, basis: 'gross' };
      const { id } = detailOf(
        (await post('ir.one', PACKAGES, { ...about, label: 'preliminary' }).expect(201)).body,
      );
      const generated = await command('ir.one', id, { command: 'generate' });
      if (generated.state === 'QAFailed')
        await command('head.one', id, {
          command: 'overrideQa',
          reason: 'Reviewed with operations; the breaks are understood',
        });
      await command('ir.one', id, { command: 'submit' });
      await command('head.one', id, { command: 'approve' });
      released = await command('ops.one', id, { command: 'release' });
    });

    const sent = (sentOn: string) =>
      post('ir.one', `${PACKAGES}/${released.id}/distributions`, {
        code: WORKBOOK,
        recipient: 'Avery Lindqvist',
        sentOn,
      });

    it('was not sent the day before: the refusal names both days', async () => {
      expect(released.releasedAt).toBe('2025-07-01T01:00:00.000Z');
      const { detail } = problemDetails.parse((await sent(addDays(today, -1)).expect(422)).body);
      expect(detail).toBe(
        'Jun 29, 2025 is before the package was released on Jun 30, 2025: a file is not sent before its package is released.',
      );
    });
  });
});
