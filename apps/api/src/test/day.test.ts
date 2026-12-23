import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { FixedClock } from '@pb/adapters';
import { addDays, latestQuarterEndOnOrBefore } from '@pb/calc';
import {
  capitalNoticeControlDetail,
  problemDetails,
  reportPackageDetail,
  reportPackageDistribution,
  tradeTicketPage,
  tradeTicketRow,
  wireInstructionPage,
} from '@pb/contracts';
import type { ReportPackageDetail } from '@pb/contracts';
import { readWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

const PACKAGES = '/api/v1/report-packages';
const NOTICES = '/api/v1/capital-notices';
const TICKETS = '/api/v1/trade-tickets';
const WIRES = '/api/v1/wire-instructions';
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
  const read = async (who: string, path: string): Promise<unknown> =>
    (await h.http().get(path).set('authorization', h.as(who)).expect(200)).body;
  /** The portal at a moment, set to a zone. */
  const setTo = (moment: string, zone: string): void => {
    h.runtime.adapters.clock = new FixedClock(moment, zone);
  };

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

    it('prints in its file the day it was approved on', async () => {
      const { body } = await h
        .http()
        .get(`${PACKAGES}/${released.id}/files/${WORKBOOK}`)
        .set('authorization', h.as('ir.one'))
        .responseType('blob')
        .expect(200);
      const { sheets } = await readWorkbook(new Uint8Array(body as Buffer), {
        inflateRaw: nodeInflateRaw,
      });
      expect(released.approvedAt).toBe('2025-07-01T01:00:00.000Z');
      expect(sheets[0]!.rows).toContainEqual(['Approved on', 'Jun 30, 2025']);
    });

    it('was sent that same evening', async () => {
      const { sentOn } = reportPackageDistribution.parse((await sent(today).expect(201)).body);
      expect(sentOn).toBe(today);
    });

    it('was not sent the day before: the refusal names both days', async () => {
      expect(released.releasedAt).toBe('2025-07-01T01:00:00.000Z');
      const { detail } = problemDetails.parse((await sent(addDays(today, -1)).expect(422)).body);
      expect(detail).toBe(
        'Jun 29, 2025 is before the package was released on Jun 30, 2025: a file is not sent before its package is released.',
      );
    });
  });

  describe('a change of wire instructions (SEC-12.3)', () => {
    const EVERYWHERE = ['UTC', 'Asia/Tokyo', 'Pacific/Auckland', CHICAGO];
    // The seed changes the instructions of one position on June 30, by the day in UTC, and the
    // change holds every release for 30 days: these are the last second of it and the first after.
    const LAST = '2025-07-29T23:59:59Z';
    const FREE = '2025-07-30T00:00:00Z';
    /** A call on that position whose ticket operations have drafted. */
    let call: string;

    const command = (who: string, body: object) => post(who, `${NOTICES}/${call}/commands`, body);
    const detail = async (who: string) =>
      capitalNoticeControlDetail.parse(await read(who, `${NOTICES}/${call}`));
    /** Why the ticket is not released, as its notice says it, the list and the ticket by itself. */
    const blockers = async (who: string): Promise<(readonly string[] | undefined)[]> => {
      const { ticket } = await detail(who);
      const list = tradeTicketPage.parse(await read(who, `${TICKETS}?limit=200`));
      const alone = tradeTicketRow.parse(await read(who, `${TICKETS}/${ticket!.id}`));
      return [ticket, list.items.find(({ id }) => id === ticket!.id), alone].map(
        (row) => row?.release.blockers,
      );
    };

    beforeAll(async () => {
      const changed = h.dataset.capitalNotices.find((n) => n.scenarioTag === 'wire_change')!;
      const [made] = await h.runtime.db.query<{ id: string }>(
        `insert into mon.capital_notice (notice_type, vehicle_id, investment_id, issue_date, due_date, amount, state)
         values ('notice_type.capital_call', $1, $2, $3, $4, '100000.00', 'Reviewed') returning id`,
        [changed.vehicleId, changed.investmentId, today, addDays(today, 45)],
      );
      call = made!.id;
      await command('ops.one', { command: 'draftTicket' }).expect(200);
    });
    afterEach(() => setTo(`${addDays(today, 1)}T01:00:00Z`, CHICAGO));

    it('holds a release until one and the same moment, whatever zone the portal is set to', async () => {
      const held = ['changed_within_hold'];
      for (const zone of EVERYWHERE) {
        setTo(LAST, zone);
        expect((await detail('head.one')).wireChangeHold, zone).toEqual({
          until: '2025-07-30',
          holdDays: 30,
        });
        expect(await blockers('head.one'), zone).toEqual([held, held, held]);
        await command('head.one', { command: 'approveTicket' }).expect(422);
        setTo(FREE, zone);
        expect((await detail('head.one')).wireChangeHold, zone).toBeNull();
        expect(await blockers('head.one'), zone).toEqual([[], [], []]);
      }
    });

    it('asks for a third person until that same moment once it is verified', async () => {
      const { items } = wireInstructionPage.parse(
        await read('ops.one', `${WIRES}?state=Proposed&limit=200`),
      );
      const change = items.find(({ version }) => version === 2)!;
      await post('ops.two', `${WIRES}/${change.id}/commands`, {
        command: 'verify',
        callbackNumberSource: 'sponsor_website',
        callbackResult: 'confirmed',
      }).expect(200);
      const third = ['verifier_within_hold'];
      for (const zone of EVERYWHERE) {
        setTo(LAST, zone);
        expect(await blockers('ops.two'), zone).toEqual([third, third, third]);
        await command('ops.two', { command: 'approveTicket' }).expect(422);
        setTo(FREE, zone);
        expect(await blockers('ops.two'), zone).toEqual([[], [], []]);
      }
      // The command reads the same moment, where it is still the day before as well.
      setTo(FREE, CHICAGO);
      await command('ops.two', { command: 'approveTicket' }).expect(200);
    });

    it('was made on the day it was in the zone, and holds to the day its hold ends in UTC', async () => {
      const { counterparty } = (await detail('ops.one')).activeWireInstruction!;
      await post('ops.one', WIRES, {
        sponsorFundId: counterparty.id,
        counterpartyName: counterparty.name,
        bankDetails: {
          bankName: 'Meridian Clearing',
          accountName: 'Synthetic counterparty',
          accountNumber: '5550001234',
          routingCode: '021000021',
        },
      }).expect(201);
      expect((await detail('head.one')).notes).toContain(
        'Wire instructions changed on Jun 30, 2025; release is held until Jul 31, 2025 (SEC-12.3).',
      );
    });
  });
});
