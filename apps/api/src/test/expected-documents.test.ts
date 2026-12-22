import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays } from '@pb/calc';
import {
  expectedDocumentGenerateResult,
  expectedDocumentPage,
  expectedReminderResult,
  lateDocuments,
  monitoringBoard,
  problemDetails,
} from '@pb/contracts';
import type { ExpectedDocument, ExpectedDocumentPage, LateDocuments } from '@pb/contracts';
import { isLate } from '@pb/workflows';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

const REPORT = 'doc_type.quarterly_financials';
const STATEMENT = 'doc_type.capital_account_statement';
const AUDITED = 'doc_type.audited_financials';
const K1 = 'doc_type.k1';
const Q1 = '2025-03-31';
const Q2 = '2025-06-30';

/**
 * What the quarters wait for (docs/18 section 6, decision 0041 D32), on 2025-06-30: a book that
 * was begun in the first quarter of 2025, with the made-up reports and statements on file.
 */
describe('expected documents that open by themselves', () => {
  let h: Harness;
  const get = (who: string, path: string) =>
    h.http().get(`/api/v1${path}`).set('authorization', h.as(who));
  const post = (who: string, path: string, body: object = {}, requestId = 'req-expected') =>
    h
      .http()
      .post(`/api/v1${path}`)
      .set('authorization', h.as(who))
      .set('x-request-id', requestId)
      .send(body);
  const page = async (who: string, query = ''): Promise<ExpectedDocumentPage> =>
    expectedDocumentPage.parse(
      (await get(who, `/expected-documents?limit=200${query}`).expect(200)).body,
    );
  const lines = async (who: string, query = ''): Promise<ExpectedDocument[]> =>
    (await page(who, query)).items;
  const late = async (who: string): Promise<LateDocuments> =>
    lateDocuments.parse((await get(who, '/expected-documents/late').expect(200)).body);
  const user = (externalId: string) => h.dataset.users.find((u) => u.externalId === externalId)!;
  const byNumber = (number: string) =>
    h.dataset.investments.find((i) => i.investmentNumber === number)!;
  const walledId = (): string => h.dataset.scenarios.walled_deal![0]!;
  const held = (on: string) =>
    h.dataset.investments.filter((i) => i.entryDate <= on && (i.exitDate ?? '9999') > on);
  const committed = (on: string) => h.dataset.commitments.filter((c) => c.commitmentDate <= on);
  const stored = async (): Promise<number> =>
    (
      await h.runtime.db.query<{ n: number }>(
        'select count(*)::int as n from doc.expected_document',
      )
    )[0]!.n;
  /** Everybody who sees the whole book: inside the wall, with every client. */
  const ALL = 'deal.three';
  /** The day the first rows were written is kept by a trigger, so that rests while it is set here. */
  const begin = async (at: string): Promise<void> => {
    for (const table of ['core.investment', 'core.commitment'])
      await h.runtime.db.exec(
        `alter table ${table} disable trigger user;
         update ${table} set created_at = '${at}';
         alter table ${table} enable trigger user;`,
      );
  };
  const BEGUN = '2025-03-10T09:00:00Z';

  beforeAll(async () => {
    h = await startHarness();
    // The made-up rows were written just now; the book they stand for was begun in March.
    await begin(BEGUN);
    await post('ops.one', '/documents/index').expect(200);
  });
  afterAll(async () => {
    await h.close();
  });

  it('has every quarter since the book was begun, with nothing pressed and nothing written', async () => {
    const all = await page(ALL);
    expect(all.nextCursor).toBeNull();
    // The quarter that had last ended when the book was begun, and each since: not the one that
    // ends today.
    expect(all.followedFrom).toBe('2024-12-31');
    expect([...new Set(all.items.map((r) => r.periodEnd))].toSorted()).toEqual(['2024-12-31', Q1]);
    expect(await stored()).toBe(0);
    // The day after, the quarter that ended is there.
    const tomorrow = await lines(ALL, `&asOf=2025-07-01`);
    expect(new Set(tomorrow.map((r) => r.periodEnd))).toEqual(new Set(['2024-12-31', Q1, Q2]));
  });

  it('follows the same quarters whatever later day it is looked at for', async () => {
    // Rows that say they were written after today: the book was begun today at the latest.
    await begin('2026-02-10T09:00:00Z');
    try {
      expect((await page(ALL)).followedFrom).toBe(Q1);
      const later = await page(ALL, '&asOf=2025-10-29');
      expect(later.followedFrom).toBe(Q1);
      expect([...new Set(later.items.map((r) => r.periodEnd))].toSorted()).toEqual([
        Q1,
        Q2,
        '2025-09-30',
      ]);
    } finally {
      await begin(BEGUN);
    }
  });

  it('waits for a report of each company and loan held, and for one account of each commitment', async () => {
    const rows = await lines(ALL, `&periodEnd=${Q1}`);
    const of = (docType: string) => rows.filter((r) => r.docType === docType);
    expect(
      of(REPORT)
        .map((r) => r.investmentId)
        .toSorted(),
    ).toEqual(
      held(Q1)
        .map((i) => i.id)
        .toSorted(),
    );
    expect(
      of(STATEMENT)
        .map((r) => r.commitmentId)
        .toSorted(),
    ).toEqual(
      committed(Q1)
        .map((c) => c.id)
        .toSorted(),
    );
    // No year ended: no audited accounts and no tax form.
    expect(rows).toHaveLength(of(REPORT).length + of(STATEMENT).length);

    const loan = of(REPORT).find((r) => r.investmentNumber === 'INV-0009')!;
    expect(loan).toMatchObject({
      companyName: 'Quill Brands Group',
      sponsorFundId: null,
      vehicleName: 'Beach Credit Partners I',
      dueDate: '2025-05-15',
      // No paper of it is on file; its figures are on record since the day they were approved.
      receivedDocumentId: null,
      receivedOn: '2025-05-10',
      status: 'received',
      ageDays: -5,
    });
    const accounts = of(STATEMENT).filter((r) => r.sponsorFundName === 'Skerry Fund I');
    expect(accounts.map((r) => r.vehicleName).toSorted()).toEqual([
      'Beach Primary Program',
      'Client Gamma Separate Account',
    ]);
    expect(accounts.map((r) => r.dueDate)).toEqual(['2025-05-30', '2025-05-30']);
    // An id says what the line is, so it is the same in every answer.
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
    expect((await lines(ALL, `&periodEnd=${Q1}&asOf=2025-12-31`)).map((r) => r.id)).toEqual(
      rows.map((r) => r.id),
    );
  });

  it('waits at year end for audited accounts of each fund and one tax form for each vehicle in it', async () => {
    const rows = await lines(ALL, '&periodEnd=2024-12-31');
    const funds = [...new Set(committed('2024-12-31').map((c) => c.sponsorFundId))];
    const audited = rows.filter((r) => r.docType === AUDITED);
    expect(audited.map((r) => r.sponsorFundId).toSorted()).toEqual(funds.toSorted());
    expect(audited.every((r) => r.vehicleId === null && r.dueDate === '2025-04-30')).toBe(true);
    const forms = rows.filter((r) => r.docType === K1);
    expect(forms.map((r) => `${r.vehicleId} ${r.sponsorFundId}`).toSorted()).toEqual(
      [
        ...new Set(committed('2024-12-31').map((c) => `${c.vehicleId} ${c.sponsorFundId}`)),
      ].toSorted(),
    );
    // The company reports keep the one day they are due after; the statements take the later one.
    expect(new Set(rows.filter((r) => r.docType === REPORT).map((r) => r.dueDate))).toEqual(
      new Set(['2025-02-14']),
    );
    expect(new Set(rows.filter((r) => r.docType === STATEMENT).map((r) => r.dueDate))).toEqual(
      new Set(['2025-04-30']),
    );
  });

  it('counts what is on file for the quarter, whichever came first', async () => {
    const rows = await lines(ALL, `&periodEnd=${Q1}`);
    const reports = h.documents.documents.filter(
      ({ truth }) => truth.docType === REPORT && truth.periodEnd === Q1,
    );
    expect(reports.length).toBeGreaterThan(5);
    for (const { truth } of reports) {
      const row = rows.find((r) => r.investmentId === truth.investmentId && r.docType === REPORT)!;
      expect(row.status, truth.fileNames[0]).toBe('received');
      expect(row.receivedDocumentId).not.toBeNull();
      expect(row.receivedOn).not.toBeNull();
      expect(row.fundOnly).toBe(false);
    }
    // A report dated March 28 is the report of that quarter.
    const early = h.documents.documents.find(({ truth }) => truth.periodEnd === '2025-03-28')!;
    expect(rows.find((r) => r.investmentId === early.truth.investmentId)?.status).toBe('received');

    // A fund's statement that does not say whose account it is counts for each of ours in the
    // fund, and says so where there is more than one.
    const quarter = await lines(ALL, `&periodEnd=${Q2}&asOf=2025-08-15`);
    const statement = (fund: string) =>
      quarter.filter((r) => r.docType === STATEMENT && r.sponsorFundName === fund);
    expect(statement('Skerry Fund I').map((r) => [r.status, r.fundOnly])).toEqual([
      ['received', true],
      ['received', true],
    ]);
    expect(new Set(statement('Skerry Fund I').map((r) => r.receivedDocumentId)).size).toBe(1);
    expect(statement('Marram Fund I').map((r) => [r.status, r.fundOnly])).toEqual([
      ['received', false],
    ]);
  });

  it('counts figures somebody approved without a paper, from the day they did', async () => {
    const position = byNumber('INV-0009');
    const of = async () =>
      (await lines(ALL, `&periodEnd=${Q1}&investmentId=${position.id}`)).find(
        (r) => r.docType === REPORT,
      )!;
    const approvedAt = (at: string | null) =>
      h.runtime.db.query(
        'update mon.credit_performance set approved_at = $3 where investment_id = $1 and period_end = $2',
        [position.id, Q1, at],
      );
    // A record that says neither when it came nor when it was approved answers nothing.
    await approvedAt(null);
    try {
      expect((await of()).status).toBe('late');
      await approvedAt('2025-06-20T15:00:00Z');
      expect(await of()).toMatchObject({
        status: 'received',
        receivedDocumentId: null,
        receivedOn: '2025-06-20',
        ageDays: 36,
      });
      const board = monitoringBoard.parse(
        (await get(ALL, `/monitoring/board?periodEnd=${Q1}`).expect(200)).body,
      );
      expect(board.rows.find((r) => r.investmentId === position.id)).toMatchObject({
        documentStatus: 'received',
        approval: 'approved',
      });
    } finally {
      await approvedAt('2025-05-10T10:00:00Z');
    }
  });

  it('is what Monitoring shows, for whatever quarter it is asked', async () => {
    for (const quarter of [Q1, Q2, '2023-09-30']) {
      const board = monitoringBoard.parse(
        (await get(ALL, `/monitoring/board?periodEnd=${quarter}&asOf=2025-08-30`).expect(200)).body,
      );
      expect(board.rows.length).toBe(held(quarter).length);
      expect(board.rows.every((r) => r.expectedDocumentId !== null && r.dueDate !== null)).toBe(
        true,
      );
      const rows = await lines(ALL, `&periodEnd=${quarter}&asOf=2025-08-30`);
      // 2023 was never followed here: Monitoring works it out, the tracker does not ask for it.
      expect(rows.length === 0).toBe(quarter === '2023-09-30');
      for (const row of rows.filter((r) => r.docType === REPORT))
        expect(board.rows.find((r) => r.investmentId === row.investmentId)).toMatchObject({
          expectedDocumentId: row.id,
          documentStatus: row.status,
          dueDate: row.dueDate,
          ageDays: row.ageDays,
        });
    }
  });

  it('keeps a walled position out of an outsider\u2019s lines, wherever they are read', async () => {
    const inside = await lines(ALL);
    expect(inside.some((r) => r.investmentId === walledId())).toBe(true);
    const name = inside.find((r) => r.investmentId === walledId())!.companyName!;
    for (const who of ['deal.one', 'ops.one', 'viewer.one']) {
      const outside = await page(who);
      expect(outside.followedFrom).toBe('2024-12-31');
      expect(outside.items.some((r) => r.investmentId === walledId())).toBe(false);
      expect(JSON.stringify(outside)).not.toContain(name);
      expect(await lines(who, `&investmentId=${walledId()}`)).toEqual([]);
    }
    const own = await lines(ALL, `&investmentId=${walledId()}`);
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((r) => r.investmentId === walledId())).toBe(true);
    expect(JSON.stringify(await late('ops.one'))).not.toContain(name);
  });

  it('is narrowed to a fund, a manager or a standing, and read page by page', async () => {
    const all = await lines(ALL);
    const one = all.find((r) => r.docType === STATEMENT)!;
    const same = (rows: ExpectedDocument[]) => rows.map((r) => r.id);
    expect(same(await lines(ALL, `&sponsorId=${one.sponsorId}`))).toEqual(
      same(all.filter((r) => r.sponsorId === one.sponsorId)),
    );
    expect(same(await lines(ALL, `&sponsorFundId=${one.sponsorFundId}`))).toEqual(
      same(all.filter((r) => r.sponsorFundId === one.sponsorFundId)),
    );
    expect(same(await lines(ALL, '&status=missing'))).toEqual(
      same(all.filter((r) => r.status === 'missing')),
    );
    const read: string[] = [];
    let cursor: string | null = '';
    while (cursor !== null) {
      const next: ExpectedDocumentPage = expectedDocumentPage.parse(
        (
          await get(
            ALL,
            `/expected-documents?limit=17${cursor === '' ? '' : `&cursor=${cursor}`}`,
          ).expect(200)
        ).body,
      );
      read.push(...same(next.items));
      cursor = next.nextCursor;
    }
    expect(read).toEqual(same(all));
    await get(ALL, '/expected-documents?cursor=bm90LWEtY3Vyc29y').expect(400);
  });

  describe('a quarter from before the book was begun', () => {
    it('is opened by operations, alone, once', async () => {
      const older = '2023-09-30';
      for (const who of ['deal.one', 'head.one', 'viewer.one'])
        await post(who, '/expected-documents/generate', { periodEnd: older }).expect(403);
      const wanted = held(older).length + committed(older).length;
      const first = expectedDocumentGenerateResult.parse(
        (await post('ops.one', '/expected-documents/generate', { periodEnd: older }, 'req-older'))
          .body,
      );
      expect(first).toEqual({ periodEnd: older, created: wanted, existing: 0 });
      const again = expectedDocumentGenerateResult.parse(
        (await post('ops.one', '/expected-documents/generate', { periodEnd: older })).body,
      );
      expect(again).toEqual({ periodEnd: older, created: 0, existing: wanted });
      // It is asked for from now on, walls kept; the quarters between it and the book are not.
      const all = await page(ALL);
      expect(all.followedFrom).toBe('2024-12-31');
      expect([...new Set(all.items.map((r) => r.periodEnd))].toSorted()).toEqual([
        older,
        '2024-12-31',
        Q1,
      ]);
      expect(all.items.filter((r) => r.periodEnd === older)).toHaveLength(wanted);
      const events = await h.runtime.db.query<{ details: Record<string, unknown> }>(
        "select details from audit.event where action = 'expected_documents.generate' and request_id = 'req-older'",
      );
      expect(events.map((e) => e.details)).toEqual([
        { periodEnd: older, created: wanted, existing: 0 },
      ]);
    });

    it('is stored for no quarter that is followed by itself', async () => {
      const before = await stored();
      const rows = (await lines(ALL, `&periodEnd=${Q1}`)).length;
      const result = expectedDocumentGenerateResult.parse(
        (await post('ops.one', '/expected-documents/generate', { periodEnd: Q1 })).body,
      );
      expect(result).toEqual({ periodEnd: Q1, created: 0, existing: rows });
      expect(await stored()).toBe(before);
    });
  });

  describe('what is late', () => {
    const remind = (who: string, body: object, requestId = 'req-remind') =>
      post(who, '/expected-documents/reminders', body, requestId);

    it('is listed by the manager to ask, with the contacts on record, longest wait first', async () => {
      const { asOf, managers } = await late('ops.one');
      expect(asOf).toBe(h.dataset.asOf);
      const all = (await lines('ops.one')).filter((r) => isLate(r.status));
      expect(managers.flatMap((m) => m.items.map((r) => r.id)).toSorted()).toEqual(
        all.map((r) => r.id).toSorted(),
      );
      expect(managers.length).toBeGreaterThan(1);
      const oldest = managers.map((m) => m.items[0]!.dueDate);
      expect(oldest).toEqual([...oldest].toSorted());
      for (const manager of managers) {
        expect(manager.items.every((r) => r.sponsorId === manager.sponsorId)).toBe(true);
        const due = manager.items.map((r) => r.dueDate);
        expect(due).toEqual([...due].toSorted());
        expect(manager.contacts.map((c) => c.email).toSorted()).toEqual(
          h.dataset
            .contacts!.filter((c) => c.sponsorId === manager.sponsorId)
            .map((c) => c.email)
            .toSorted(),
        );
      }
      for (const who of ['viewer.one', 'head.one', 'ir.one', 'audit.one', 'admin.one'])
        await get(who, '/expected-documents/late').expect(403);
    });

    it('is recorded as asked for, on the day somebody says, and nothing is sent', async () => {
      const { managers } = await late('ops.one');
      const manager = managers.find((m) => m.contacts.length > 0)!;
      const asked = manager.items.slice(0, 2);
      const body = {
        sponsorId: manager.sponsorId,
        contactId: manager.contacts[0]!.id,
        lines: asked.map((r) => r.id),
        sentOn: '2025-06-27',
      };
      expect(asked.every((r) => r.reminded === null)).toBe(true);
      const result = expectedReminderResult.parse(
        (await remind('ops.one', body, 'req-remind-1').expect(201)).body,
      );
      expect(result).toMatchObject({ recorded: asked.length, sentOn: '2025-06-27' });
      const by = user('ops.one').displayName;
      const read = async (who: string) =>
        (await lines(who)).filter((r) => body.lines.includes(r.id)).map((r) => r.reminded);
      expect(await read('viewer.one')).toEqual(asked.map(() => ({ on: '2025-06-27', by })));
      // Asked again, by somebody else: the later day is the one that shows.
      await remind('deal.one', { ...body, contactId: null, sentOn: '2025-06-30' }).expect(201);
      expect(await read('ops.one')).toEqual(
        asked.map(() => ({ on: '2025-06-30', by: user('deal.one').displayName })),
      );
      // The record of it names the manager and the count, never a company or a person.
      const [event] = await h.runtime.db.query<{ entity_id: string; details: unknown }>(
        "select entity_id, details from audit.event where action = 'expected_documents.remind' and request_id = 'req-remind-1'",
      );
      expect(event).toEqual({
        entity_id: result.sendingId,
        details: { sponsorId: manager.sponsorId, sentOn: '2025-06-27', documents: asked.length },
      });
    });

    it('takes no reminder of what is not late, of another manager, or for a day to come', async () => {
      const { managers } = await late('ops.one');
      // A manager one of whose papers came while another of them is late.
      const came = (await lines('ops.one')).filter((r) => r.status === 'received');
      const one = managers.find((m) => came.some((r) => r.sponsorId === m.sponsorId));
      const other = managers.find((m) => m !== one);
      const received = came.find((r) => r.sponsorId === one!.sponsorId)!;
      const body = {
        sponsorId: one!.sponsorId,
        contactId: null,
        lines: [one!.items[0]!.id],
        sentOn: '2025-06-30',
      };
      for (const who of ['viewer.one', 'head.one', 'ir.one']) await remind(who, body).expect(403);
      const refused = async (over: object, status: number): Promise<string> =>
        problemDetails.parse((await remind('ops.one', { ...body, ...over }).expect(status)).body)
          .detail ?? '';
      expect(await refused({ lines: [body.lines[0], received.id] }, 409)).toMatch(/not late/);
      expect(await refused({ lines: [other!.items[0]!.id] }, 409)).toMatch(/not from this manager/);
      expect(await refused({ lines: [user('ops.one').id] }, 409)).toMatch(/not late/);
      await refused({ sentOn: '2025-07-02' }, 400);
      await refused(
        { contactId: h.dataset.contacts!.find((c) => c.sponsorId !== one!.sponsorId)!.id },
        400,
      );
      await refused({ lines: [] }, 400);
      // A reader ahead of the clock is a day ahead of it.
      await remind('ops.one', { ...body, sentOn: '2025-07-01' }).expect(201);
    });

    it('takes no reminder about a walled position from somebody outside', async () => {
      // The report of the walled position is on file and its figures are approved; without them, its
      // line is late.
      const approvedAt = (at: string | null) =>
        h.runtime.db.query(
          'update mon.quarterly_performance set approved_at = $3 where investment_id = $1 and period_end = $2',
          [walledId(), Q1, at],
        );
      await approvedAt(null);
      const [report] = await h.runtime.db.query<{ id: string }>(
        `select id from doc.document where investment_id = $1 and period_end = $2 and doc_type = $3`,
        [walledId(), Q1, REPORT],
      );
      await h.runtime.db.query('update doc.document set period_end = $2 where id = $1', [
        report!.id,
        '2001-03-31',
      ]);
      try {
        const line = (await lines(ALL, `&investmentId=${walledId()}&periodEnd=${Q1}`))[0]!;
        expect(isLate(line.status)).toBe(true);
        const body = {
          sponsorId: line.sponsorId,
          contactId: null,
          lines: [line.id],
          sentOn: '2025-06-30',
        };
        await remind('ops.one', body).expect(409);
        await remind('deal.one', body).expect(409);
        await remind(ALL, body).expect(201);
        expect((await lines(ALL, `&investmentId=${walledId()}&periodEnd=${Q1}`))[0]).toMatchObject({
          id: line.id,
          reminded: { on: '2025-06-30', by: user(ALL).displayName },
        });
      } finally {
        await h.runtime.db.query('update doc.document set period_end = $2 where id = $1', [
          report!.id,
          Q1,
        ]);
        await approvedAt('2025-05-10T10:00:00Z');
      }
    });
  });

  it('says when a manager usually sends, from its last papers on record', async () => {
    // The made-up files all came at once; three of one manager's reports get days of their own.
    const reports = await h.runtime.db.query<{ id: string; period_end: string; sponsor: string }>(
      `select distinct on (d.period_end) d.id, d.period_end::text, i.sponsor_id as sponsor
         from doc.document d join core.investment i on i.id = d.investment_id
        where i.investment_number = 'INV-0004' and d.doc_type = $1 and d.review_status = 'Classified'
        order by d.period_end desc, d.indexed_at, d.id`,
      [REPORT],
    );
    const [one, two] = reports;
    const others = (await lines(ALL)).filter((r) => r.sponsorId !== one!.sponsor);
    expect((await lines(ALL)).every((r) => r.usualOn === null)).toBe(true);
    const older = await h.runtime.db.query<{ id: string; period_end: string }>(
      `select d.id, d.period_end::text from doc.document d join core.investment i on i.id = d.investment_id
        where i.sponsor_id = $1 and d.doc_type = $2 and d.review_status = 'Classified'
          and d.period_end not in ($3, $4)
        order by d.period_end desc, d.id limit 1`,
      [one!.sponsor, REPORT, one!.period_end, two!.period_end],
    );
    const days = [40, 58, 47];
    for (const [n, report] of [one!, two!, older[0]!].entries())
      await h.runtime.db.query(
        "update doc.document set received_at = ($2::date + $3::int) + time '12:00' where id = $1",
        [report.id, report.period_end, days[n]],
      );
    // The one in the middle: 47 days after a quarter ends.
    const usual = (await lines(ALL)).filter((r) => r.usualOn !== null);
    expect(usual.length).toBeGreaterThan(0);
    for (const row of usual) {
      expect([row.sponsorId, row.docType]).toEqual([one!.sponsor, REPORT]);
      expect(row.usualOn).toBe(addDays(row.periodEnd, 47));
    }
    expect(others.length).toBeGreaterThan(0);
  });
});
