import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { FixedClock } from '@pb/adapters';
import { addDays, latestQuarterEndOnOrBefore } from '@pb/calc';
import {
  capitalNoticeControlDetail,
  expectedDocumentPage,
  monitoringBoard,
  opportunityDetail,
  opportunityPage,
  openNextStepList,
  problemDetails,
  reportPackageDetail,
  reportPackageDistribution,
  sponsorContactList,
  sponsorInteractionPage,
  tradeTicketPage,
  tradeTicketRow,
  weeklyReport,
  wireInstructionPage,
} from '@pb/contracts';
import type { ReportPackageDetail } from '@pb/contracts';
import { readWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { doublesAs, enterAsNew, idOf } from './doubles-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { takeBackAs } from './take-back-kit.js';

const PACKAGES = '/api/v1/report-packages';
const NOTICES = '/api/v1/capital-notices';
const TICKETS = '/api/v1/trade-tickets';
const WIRES = '/api/v1/wire-instructions';
const DEALS = '/api/v1/opportunities';
const SPONSORS = '/api/v1/sponsors';
const WEEKLY = '/api/v1/reports/weekly';
const EXPECTED = '/api/v1/expected-documents';
const BOARD = '/api/v1/monitoring/board';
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
  const evening = (): void => setTo(`${addDays(today, 1)}T01:00:00Z`, CHICAGO);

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

    afterEach(evening);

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

    it.each([
      ['UTC', '2025-07-01T01:00:00Z', '2025-07-01'],
      [CHICAGO, '2025-07-01T01:00:00Z', '2025-06-30'],
      ['Pacific/Honolulu', '2025-07-01T09:59:00Z', '2025-06-30'],
      ['Asia/Tokyo', '2025-07-01T01:00:00Z', '2025-07-01'],
    ])(
      'says the day it was released in %s, on which a file can be sent',
      async (zone, now, day) => {
        setTo(now, zone);
        const detail = detailOf(await read('ir.one', `${PACKAGES}/${released.id}`));
        expect(detail.releasedOn).toBe(day);
        await sent(day).expect(201);
        const { detail: refusal } = problemDetails.parse(
          (await sent(addDays(day, -1)).expect(422)).body,
        );
        expect(refusal).toContain('a file is not sent before its package is released');
      },
    );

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

  describe('what was entered and said this evening', () => {
    const FIRST = 'Sample Evening Partners';

    it('is on the page of its form by the day it was, for whoever would take it back', async () => {
      const form = await enterAsNew(h, 'sponsor', { sponsor: FIRST });
      await enterAsNew(h, 'fund', { fund: 'Sample Evening Fund I', sponsor: FIRST });
      // The database stamps a form with its own clock, which no test sets.
      await h.runtime.db.query(
        `update stg.intake_file set received_at = '2025-07-01T01:00:00Z' where source = 'entry'`,
      );
      const { stays } = await takeBackAs(h, 'ops.one').show(form.id);
      expect(stays.map(({ words }) => words)).toEqual([
        'A form filled in on Jun 30, 2025 (Sponsor fund form) is about them or changed them since. Take that back first to take these back too.',
      ]);
    });

    it('is a call of that day, where two records are laid side by side', async () => {
      await enterAsNew(h, 'sponsor', { sponsor: `${FIRST} LLC` }, 'sponsor');
      const [stays, leaves] = [
        await idOf(h, 'sponsor', `${FIRST} LLC`),
        await idOf(h, 'sponsor', FIRST),
      ];
      await h.runtime.db.query(
        `insert into rel.interaction (sponsor_id, type, occurred_at, note, captured_by)
         select $1, 'call', '2025-07-01T01:00:00Z', 'A test call', id
           from core.app_user where external_id = 'ops.one'`,
        [leaves],
      );
      const shown = await doublesAs(h, 'ops.one').show(['sponsor', stays, leaves]);
      expect(shown.leaves.holds).toContainEqual({
        called: 'call, meeting or note',
        count: 1,
        titles: ['Call, Jun 30, 2025'],
      });
    });
  });

  describe('a deal moved this evening', () => {
    let deal: string;

    beforeAll(async () => {
      deal = h.dataset.opportunities!.find((o) => o.scenarioTag === 'sourced_deal')!.id;
      await h.runtime.db.query(
        `insert into deal.opportunity_stage_history (opportunity_id, from_stage, to_stage, command, changed_by, changed_at)
         select id, 'Sourced', 'Screening', 'advance', owner_id, '2025-07-01T01:00:00Z' from deal.opportunity where id = $1`,
        [deal],
      );
      await h.runtime.db.query(`update deal.opportunity set stage = 'Screening' where id = $1`, [
        deal,
      ]);
    });

    it('has been in its stage since today', async () => {
      const row = opportunityDetail.parse(await read('viewer.one', `${DEALS}/${deal}`));
      expect(row).toMatchObject({ stage: 'Screening', stageEnteredOn: today, daysInStage: 0 });
    });

    it('is found by today and not by tomorrow', async () => {
      const found = async (day: string): Promise<string[]> =>
        opportunityPage
          .parse(await read('viewer.one', `${DEALS}?enteredFrom=${day}&enteredTo=${day}&limit=200`))
          .items.map(({ id }) => id);
      expect(await found(today)).toContain(deal);
      expect(await found(addDays(today, 1))).toEqual([]);
    });

    it('stands in its new stage in the weekly report of today', async () => {
      const { pipeline } = weeklyReport.parse(await read('viewer.one', `${WEEKLY}?asOf=${today}`));
      expect(pipeline?.opportunities.find((o) => o.opportunityId === deal)).toMatchObject({
        stage: 'Screening',
        stageEnteredOn: today,
        daysInStage: 0,
      });
    });
  });

  it('counts a document that came in this evening as received today', async () => {
    const { investmentId, periodEnd } = h.dataset.quarterlyPerformance.find(
      (q) => q.periodEnd === today && !h.dataset.scenarios.walled_deal!.includes(q.investmentId),
    )!;
    await h.runtime.db.query(
      `with received as (
         insert into doc.document (source_system, source_item_id, file_name, folder, title, doc_type,
           investment_id, period_end, content_hash, size_bytes, received_at, review_status)
         values ('local_folder', 'inbox/evening.pdf', 'evening.pdf', 'inbox', 'evening',
           'doc_type.quarterly_financials', $1, $2, repeat('e', 64), 1, '2025-07-01T01:00:00Z', 'Classified')
         returning id)
       insert into doc.expected_document (investment_id, period_end, doc_type, due_date, received_document_id)
       select $1, $2, 'doc_type.quarterly_financials', $2, id from received`,
      [investmentId, periodEnd],
    );
    // Due on August 14 (the quarter's end and the days its papers have): 45 days early when it was
    // received on June 30, 44 when the evening counted as July 1.
    const late = { dueDate: '2025-08-14', ageDays: -45 };
    const { items } = expectedDocumentPage.parse(
      await read('ops.one', `${EXPECTED}?investmentId=${investmentId}&periodEnd=${periodEnd}`),
    );
    expect(items).toEqual([expect.objectContaining(late)]);
    const board = monitoringBoard.parse(
      await read('ops.one', `${BOARD}?periodEnd=${periodEnd}&asOf=${today}`),
    );
    expect(board.rows.find((r) => r.investmentId === investmentId)).toMatchObject(late);
  });

  describe('what was said to a sponsor this evening', () => {
    const [mail, note] = [randomUUID(), 'They would like to close before the summer.'];
    let sponsor: string;
    /** Who was on the message, and who was on the call somebody wrote down. */
    let writer: string;
    let caller: string;

    beforeAll(async () => {
      const contacts = h.dataset.contacts ?? [];
      const [one, two] = h.dataset.sponsors
        .map(({ id }) => contacts.filter(({ sponsorId }) => sponsorId === id))
        .find((people) => people.length > 1)!;
      sponsor = one!.sponsorId;
      writer = one!.id;
      caller = two!.id;
      const me = h.dataset.users.find(({ externalId }) => externalId === 'deal.one')!.id;
      await h.runtime.db.query(
        `insert into rel.interaction (id, sponsor_id, type, occurred_at, subject_hash, captured_by, source_message_id)
         values ($1, $2, 'email', '2025-07-01T01:00:00Z', repeat('a', 64), $3, 'evening')`,
        [mail, sponsor, me],
      );
      await h.runtime.db.query(
        `insert into rel.interaction_attendee (interaction_id, sponsor_id, contact_id) values ($1, $2, $3)`,
        [mail, sponsor, writer],
      );
      await post('deal.one', `${SPONSORS}/${sponsor}/interactions`, {
        type: 'call',
        occurredOn: today,
        contactIds: [caller],
        note,
        nextStep: { title: 'Send the draft', dueDate: addDays(today, 7), ownerId: me },
      }).expect(201);
    });
    afterEach(evening);

    /** The day of the message, the day of the call, and the day the next step says of its call. */
    const days = async (): Promise<Record<string, string | null | undefined>> => {
      const { items } = sponsorInteractionPage.parse(
        await read('deal.one', `${SPONSORS}/${sponsor}/interactions?limit=200`),
      );
      const people = sponsorContactList.parse(
        await read('deal.one', `${SPONSORS}/${sponsor}/contacts`),
      ).items;
      const steps = openNextStepList.parse(await read('deal.one', '/api/v1/next-steps')).items;
      const lastWith = (id: string) => people.find((p) => p.id === id)?.lastInteractionOn;
      return {
        message: items.find(({ id }) => id === mail)?.occurredOn,
        lastWithWriter: lastWith(writer),
        call: items.find((item) => item.note === note)?.occurredOn,
        lastWithCaller: lastWith(caller),
        step: steps.find(({ title }) => title === 'Send the draft')?.occurredOn,
      };
    };

    it('was said today, in a message and on a call alike', async () => {
      expect(await days()).toEqual({
        message: today,
        lastWithWriter: today,
        call: today,
        lastWithCaller: today,
        step: today,
      });
    });

    it('keeps the day somebody gave wherever it is read, and a message goes by its moment', async () => {
      // One in the afternoon of July 1 in Auckland, where the noon a note is kept at is midnight.
      setTo('2025-07-01T01:00:00Z', 'Pacific/Auckland');
      const tomorrow = addDays(today, 1);
      expect(await days()).toEqual({
        message: tomorrow,
        lastWithWriter: tomorrow,
        call: today,
        lastWithCaller: today,
        step: today,
      });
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
    afterEach(evening);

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
