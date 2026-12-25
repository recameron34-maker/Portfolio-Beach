import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { latestQuarterEndOnOrBefore } from '@pb/calc';
import {
  auditPage,
  documentAddResult,
  documentDetail,
  documentPage,
  problemDetails,
} from '@pb/contracts';
import type {
  AuditEventRow,
  DocumentAddBody,
  DocumentAddResult,
  DocumentDetail,
  OpportunityDetail,
} from '@pb/contracts';
import type { Response } from 'supertest';
import { CAST, dealKit } from './deal-kit.js';
import type { DealKit, NewDeal } from './deal-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { deckFile, wordFile } from './office-files.js';

/*
 * The papers of a deal (decision 0041, D24): kept with the deal from the day they come, behind the
 * wall of the deal, and found from each position the deal became once it has closed. One deal of
 * these tests stands behind the seeded wall (deal.three, head.one, and operations with ops.two),
 * so every way to a document is asked by somebody inside and by somebody outside.
 */

const MEMO = 'doc_type.investment_memo';
const CIM = 'doc_type.cim';
const LETTER = 'doc_type.side_letter';
const NO_SUCH_ID = '00000000-0000-4000-8000-00000000abcd';
/** People who may not open the walled deal, by role. */
const OUTSIDE = ['deal.one', 'ops.one', 'viewer.one', 'auditor'];

const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');
const memo = (mark: string): Uint8Array => wordFile(['Investment memo', mark]);
/** One whose words do not say what kind of document it is, so that a person is asked. */
const notes = (mark: string): Uint8Array => wordFile(['Notes of a visit', mark]);

describe('the papers of a deal (decision 0041, D24)', () => {
  let h: Harness;
  let kit: DealKit;
  let inside: DealKit;
  /** Two deals everybody may open, and one behind the wall. */
  let open: OpportunityDetail;
  let other: OpportunityDetail;
  let walled: OpportunityDetail;

  const aDeal = (label: string): NewDeal => {
    const fund = h.dataset.sponsorFunds.find((f) => f.strategy !== 'strategy.credit')!;
    return {
      name: `Project ${label}`,
      companyName: `${label} Holdings Co`,
      sponsorId: fund.sponsorId,
      sponsorFundId: fund.id,
      dealType: 'deal_type.co_invest_equity',
      sector: 'sector.software',
    };
  };

  beforeAll(async () => {
    h = await startHarness({ enableFlags: ['ai.extraction'] });
    kit = dealKit(h);
    inside = dealKit(h, { ...CAST, team: 'deal.three', ops: 'ops.two' });
    const wall = h.dataset.walls[0]!;
    await h.runtime.db.query(
      'insert into core.wall_member (wall_id, user_id) values ($1, $2) on conflict do nothing',
      [wall.id, h.dataset.users.find((u) => u.externalId === 'ops.two')!.id],
    );
    open = await kit.create(aDeal('Causeway'));
    other = await kit.create(aDeal('Jetty'));
    walled = await inside.create(aDeal('Floodgate'));
    await h.runtime.db.query(
      "insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'opportunity', $2)",
      [wall.id, walled.id],
    );
  });
  afterAll(async () => {
    await h.close();
  });

  const query = <T extends object>(sql: string, params: unknown[] = []): Promise<T[]> =>
    h.runtime.db.query<T>(sql, params);
  const add = async (
    who: string,
    body: DocumentAddBody,
    requestId?: string,
  ): Promise<DocumentAddResult> => {
    const res = await kit.send(who, 'post', '/api/v1/documents', body, requestId);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return documentAddResult.parse(res.body);
  };
  const paper = (
    opportunityId: string,
    fileName: string,
    bytes: Uint8Array,
    docType = MEMO,
  ): DocumentAddBody => ({
    fileName,
    contentBase64: base64(bytes),
    filedAs: { docType, opportunityId },
  });
  /** A paper that was not here before, as the one who added it is shown it. */
  const added = async (
    who: string,
    body: DocumentAddBody,
    requestId?: string,
  ): Promise<DocumentDetail> => {
    const { document, alreadyHere } = await add(who, body, requestId);
    expect(alreadyHere).toBe(false);
    return document!;
  };
  const refused = (res: Response, status: number) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return problemDetails.parse(res.body);
  };
  const found = async (who: string, search: string): Promise<string[]> => {
    const res = await kit.send(who, 'get', `/api/v1/documents?limit=200&${search}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return documentPage.parse(res.body).items.map((d) => d.id);
  };
  const trail = async (who: string, entityId: string): Promise<AuditEventRow[]> =>
    auditPage.parse(
      (await kit.send(who, 'get', `/api/v1/audit/events?limit=100&entityId=${entityId}`)).body,
    ).items;
  const rowsOf = (bytes: Uint8Array) =>
    query<{ id: string; opportunity_id: string | null; investment_id: string | null }>(
      'select id, opportunity_id, investment_id from doc.document where content_hash = $1 order by indexed_at, id',
      [createHash('sha256').update(bytes).digest('hex')],
    );
  const classify = (who: string, id: string, facts: object) =>
    kit.send(who, 'post', `/api/v1/documents/${id}/commands`, { command: 'classify', ...facts });

  it('is kept with its type and its deal, and under no position and no fund', async () => {
    const document = await added(
      'deal.one',
      paper(open.id, 'IC memo.docx', memo('Causeway')),
      'req-deal-paper',
    );
    expect(document).toMatchObject({
      reviewStatus: 'Classified',
      docType: MEMO,
      opportunityId: open.id,
      opportunityName: 'Project Causeway',
      investmentId: null,
      sponsorFundId: null,
      classifiedBy: h.dataset.users.find((u) => u.externalId === 'deal.one')!.displayName,
    });
    expect(await found('viewer.one', `opportunityId=${open.id}`)).toEqual([document.id]);
    expect(await found('viewer.one', `opportunityId=${other.id}`)).toEqual([]);
    const sponsor = await query<{ sponsor_id: string }>(
      'select sponsor_id from doc.document where id = $1',
      [document.id],
    );
    expect(sponsor).toEqual([{ sponsor_id: aDeal('Causeway').sponsorId }]);
    const events = await query<{ action: string; details: Record<string, unknown> }>(
      "select action, details from audit.event where request_id = 'req-deal-paper' order by id",
    );
    expect(events.map((e) => e.action)).toEqual(['document.add', 'document.classify']);
    expect(events[1]!.details).toMatchObject({ after: { docType: MEMO, opportunityId: open.id } });
  });

  it('shows nobody outside the wall of the deal that it exists', async () => {
    const bytes = memo('Floodgate, the terms');
    const document = await added(
      'deal.three',
      paper(walled.id, 'Floodgate memo.docx', bytes),
      'req-walled-paper',
    );
    const path = `/api/v1/documents/${document.id}`;
    for (const way of ['', '/file'])
      expect((await kit.send('ops.two', 'get', path + way)).status).toBe(200);
    for (const who of ['deal.three', 'ops.two', 'head.one']) {
      expect(await found(who, `opportunityId=${walled.id}`), who).toEqual([document.id]);
      expect(await found(who, 'q=floodgate'), who).toEqual([document.id]);
    }

    for (const who of OUTSIDE) {
      expect(await found(who, `opportunityId=${walled.id}`), who).toEqual([]);
      expect(await found(who, 'q=floodgate'), who).toEqual([]);
      expect(await found(who, `docType=${MEMO}`), who).not.toContain(document.id);
      expect(await found(who, ''), who).not.toContain(document.id);
      for (const way of ['', '/file', '/pages'])
        refused(await kit.send(who, 'get', path + way), 404);
      refused(await kit.send(who, 'get', `/api/v1/opportunities/${walled.id}`), 404);
    }
    for (const who of ['deal.one', 'ops.one'])
      refused(await classify(who, document.id, { docType: CIM }), 404);

    // The trail is whole for those who read it, and says of such a record only that something was
    // done, by whom and when (docs/05 SEC-5.3).
    const seen = await trail('head.one', document.id);
    expect(seen.map((e) => e.action).toReversed()).toEqual([
      'document.add',
      'document.classify',
      'document.read',
      'document.file.read',
    ]);
    for (const event of seen)
      expect(event.record).toEqual({ name: 'Floodgate memo.docx', date: null });
    for (const who of ['ops.one', 'auditor']) {
      const outside = await trail(who, document.id);
      expect(outside.map((e) => e.action)).toEqual(seen.map((e) => e.action));
      for (const event of outside)
        expect(event).toMatchObject({ record: null, changes: [], reason: null });
      expect(JSON.stringify(outside)).not.toMatch(/floodgate|memo/i);
    }
  });

  it('gives somebody outside the wall who has the same file a document of their own', async () => {
    const bytes = notes('Floodgate, second round');
    const theirs = await added('deal.three', paper(walled.id, 'Second round.docx', bytes));
    // Nothing said about it, or said to be another deal's: never that it is here.
    const mine = await added('deal.one', {
      fileName: 'Second round.docx',
      contentBase64: base64(bytes),
    });
    expect(mine).toMatchObject({ reviewStatus: 'NeedsReview', opportunityId: null });
    expect(mine.id).not.toBe(theirs.id);
    const ours = await add('deal.one', paper(open.id, 'Second round.docx', bytes));
    // The one that waited for somebody to say what it is takes the deal they name.
    expect(ours).toMatchObject({
      alreadyHere: true,
      document: { id: mine.id, opportunityId: open.id, reviewStatus: 'Classified' },
    });
    expect(await rowsOf(bytes)).toEqual([
      { id: theirs.id, opportunity_id: walled.id, investment_id: null },
      { id: mine.id, opportunity_id: open.id, investment_id: null },
    ]);
  });

  it('is one document of each deal it is added to, however often', async () => {
    const bytes = deckFile([{ title: 'Management presentation' }]);
    const body = paper(open.id, 'Management.pptx', bytes, 'doc_type.management_presentation');
    const first = await added('deal.one', body);
    const again = await add('ops.one', { ...body, fileName: 'Management (1).pptx' });
    expect(again).toEqual({ document: first, alreadyHere: true });
    const second = await added('deal.one', {
      ...body,
      filedAs: { ...body.filedAs!, opportunityId: other.id },
    });
    expect(second.id).not.toBe(first.id);
    expect(second.opportunityId).toBe(other.id);
    expect(await rowsOf(bytes)).toHaveLength(2);
    // Somebody who says nothing of it is shown the one they can open.
    const known = await add('ops.one', {
      fileName: 'renamed.pptx',
      contentBase64: base64(bytes),
    });
    expect(known.alreadyHere).toBe(true);
    expect([first.id, second.id]).toContain(known.document?.id);
  });

  it('belongs to a deal or to a position or a fund, and to a deal its adder can open', async () => {
    const before = await query('select id from doc.document');
    const investment = h.dataset.investments[0]!;
    const both = (more: object): DocumentAddBody => ({
      fileName: 'Both.docx',
      contentBase64: base64(memo('Both')),
      filedAs: { docType: MEMO, opportunityId: open.id, ...more },
    });
    for (const more of [
      { investmentId: investment.id },
      { sponsorFundId: h.dataset.sponsorFunds[0]!.id },
    ])
      expect(
        refused(await kit.send('deal.one', 'post', '/api/v1/documents', both(more)), 400).errors,
      ).toEqual([
        {
          path: 'filedAs.opportunityId',
          message: 'A document belongs to a deal, or to a position or a fund. Name one of them.',
        },
      ]);
    for (const opportunityId of [walled.id, NO_SUCH_ID])
      expect(
        refused(
          await kit.send('deal.one', 'post', '/api/v1/documents', both({ opportunityId })),
          400,
        ).errors,
      ).toEqual([{ path: 'filedAs.opportunityId', message: 'Unknown deal' }]);
    expect(await query('select id from doc.document')).toEqual(before);
  });

  it("may leave its type to its own words, and is the deal's all the same", async () => {
    const told = (opportunityId: string, fileName: string, bytes: Uint8Array): DocumentAddBody => ({
      fileName,
      contentBase64: base64(bytes),
      filedAs: { opportunityId },
    });
    // A quarterly report of a position on record says what it is; whose it is was said with it.
    const report = h.documents.documents.find((d) => d.truth.docType.endsWith('financials'))!;
    const read = await added(
      'deal.one',
      told(open.id, 'What the sponsor sent.pdf', Buffer.concat([report.bytes, Buffer.from('\n')])),
    );
    expect(read).toMatchObject({
      reviewStatus: 'Classified',
      docType: report.truth.docType,
      periodEnd: report.truth.periodEnd,
      opportunityId: open.id,
      investmentId: null,
      sponsorFundId: null,
    });
    // One that does not say waits for a person, with the deal, and one that waited takes the deal.
    const untold = notes('of the site');
    const waiting = await added('deal.one', {
      fileName: 'Notes.docx',
      contentBase64: base64(untold),
    });
    expect(waiting).toMatchObject({ reviewStatus: 'NeedsReview', opportunityId: null });
    const { document, alreadyHere } = await add('deal.one', told(open.id, 'Notes.docx', untold));
    expect(alreadyHere).toBe(true);
    expect(document).toMatchObject({
      id: waiting.id,
      reviewStatus: 'NeedsReview',
      opportunityId: open.id,
      sponsorId: aDeal('Causeway').sponsorId,
    });
    expect((await trail('head.one', waiting.id)).map((e) => e.action)).toContain('document.link');
    // The type is still asked for a position and for a fund.
    for (const filedAs of [{}, { investmentId: h.dataset.investments[0]!.id }]) {
      const res = await kit.send('deal.one', 'post', '/api/v1/documents', {
        fileName: 'Notes again.docx',
        contentBase64: base64(untold),
        filedAs,
      });
      expect(refused(res, 400).errors?.map((e) => e.path)).toEqual(['filedAs.docType']);
    }
  });

  it('is given to a deal by hand from the queue, unless the deal has it', async () => {
    const waiting = async (mark: string): Promise<DocumentDetail> =>
      added('ops.one', { fileName: `${mark}.docx`, contentBase64: base64(notes(mark)) });
    const first = await waiting('From the queue');
    const moved = documentDetail.parse(
      (await classify('deal.one', first.id, { docType: MEMO, opportunityId: open.id })).body,
    );
    expect(moved).toMatchObject({ opportunityId: open.id, reviewStatus: 'Classified' });

    // The same words in the deal already: one that waits cannot be a second of it.
    const second = await waiting('Twice');
    await query('update doc.document set review_status = $2 where id = $1', [
      second.id,
      'Classified',
    ]);
    const there = await added('deal.one', paper(open.id, 'Twice.docx', notes('Twice')));
    await query('update doc.document set review_status = $2 where id = $1', [
      second.id,
      'NeedsReview',
    ]);
    expect(
      refused(await classify('deal.one', second.id, { docType: MEMO, opportunityId: open.id }), 409)
        .detail,
    ).toBe('This deal has this file already. Open the deal to find it among its documents.');
    expect((await rowsOf(notes('Twice'))).map((r) => r.id).sort()).toEqual(
      [second.id, there.id].sort(),
    );
  });

  it('keeps the wall of a position the name of the file names, whatever deal it is said to be of', async () => {
    const report = h.documents.documents.find(
      (d) => d.truth.investmentId === h.dataset.scenarios.walled_deal![0],
    )!;
    const body = paper(
      open.id,
      report.fileName,
      Buffer.concat([report.bytes, Buffer.from('\n% again\n')]),
    );
    expect(await add('deal.one', body)).toEqual({ document: null, alreadyHere: false });
    expect(await add('deal.one', body)).toEqual({ document: null, alreadyHere: true });
    const [row, ...more] = await rowsOf(Buffer.from(body.contentBase64, 'base64'));
    expect(more).toEqual([]);
    expect(row).toMatchObject({
      opportunity_id: null,
      investment_id: h.dataset.scenarios.walled_deal![0],
    });
    // Somebody who may open that position says what it is, and is believed.
    const said = await added('deal.three', {
      ...body,
      contentBase64: base64(Buffer.concat([report.bytes, Buffer.from('\n% once more\n')])),
    });
    expect(said).toMatchObject({ opportunityId: open.id, investmentId: null });
  });

  it('keeps a copy the index finds behind the same wall', async () => {
    const bytes = memo('Floodgate, by mail');
    const kept = await added('deal.three', paper(walled.id, 'By mail.docx', bytes));
    const inbox = join(h.runtime.config.PB_DOCUMENT_ROOT, 'inbox');
    mkdirSync(inbox, { recursive: true });
    writeFileSync(join(inbox, 'By mail.docx'), bytes);
    expect((await kit.send('ops.one', 'post', '/api/v1/documents/index')).status).toBe(200);
    const [, copy, ...more] = await rowsOf(bytes);
    expect(more).toEqual([]);
    expect(copy!.opportunity_id).toBe(walled.id);
    refused(await kit.send('ops.one', 'get', `/api/v1/documents/${copy!.id}`), 404);
    const seen = documentDetail.parse(
      (await kit.send('ops.two', 'get', `/api/v1/documents/${kept.id}`)).body,
    );
    expect(seen.duplicates).toMatchObject([{ id: copy!.id, folder: 'inbox' }]);
  });

  it('serves as evidence, checklist and committee paper of its own deal and of no other', async () => {
    const mine = await added('deal.one', paper(other.id, 'Jetty memo.docx', memo('Jetty')));
    const theirs = await added('deal.one', paper(open.id, 'Causeway terms.docx', memo('Terms')));
    const ANOTHER = 'the document belongs to another deal';
    for (const stage of ['Screening', 'Prescreen', 'Diligence'])
      expect(
        (
          await kit.send('deal.one', 'post', `/api/v1/opportunities/${other.id}/commands`, {
            command: 'advance',
          })
        ).status,
        stage,
      ).toBe(200);
    const deal = `/api/v1/opportunities/${other.id}`;
    const { diligenceTasks } = await kit.detail('deal.one', other.id);
    const [first, ...rest] = diligenceTasks.filter((t) => t.requiredForIc && t.status === 'open');
    const complete = (id: string, body: object) =>
      kit.send('deal.one', 'post', `${deal}/diligence-tasks/${id}/commands`, {
        command: 'complete',
        ...body,
      });
    expect(refused(await complete(first!.id, { evidenceDocumentId: theirs.id }), 422).detail).toBe(
      `evidenceDocumentId: ${ANOTHER}`,
    );
    expect((await complete(first!.id, { evidenceDocumentId: mine.id })).status).toBe(200);
    for (const task of rest) expect((await complete(task.id, {})).status).toBe(200);
    // Somebody who does not lead the deal says that there is no conflict, which the committee needs.
    expect(
      (await kit.send('head.one', 'post', `${deal}/conflict-checks`, { result: 'none' })).status,
    ).toBe(201);
    expect(
      (await kit.send('deal.one', 'post', `${deal}/commands`, { command: 'advance' })).status,
    ).toBe(200);

    const decision = (body: object) =>
      kit.send('head.one', 'post', `${deal}/ic-decisions`, {
        decisionDate: h.dataset.asOf,
        decision: 'approved',
        amount: '3000000.00',
        conditions: [],
        ...body,
      });
    expect(refused(await decision({ memoDocumentId: theirs.id }), 422).detail).toBe(
      `memoDocumentId: ${ANOTHER}`,
    );
    expect(refused(await decision({ memoDocumentId: NO_SUCH_ID }), 422).detail).toContain(
      'memoDocumentId',
    );
    const decided = (await decision({ memoDocumentId: mine.id })).body as OpportunityDetail;
    expect(decided.icDecisions[0]).toMatchObject({ decision: 'approved', memoDocumentId: mine.id });
  });

  it('is found from each position its deal became once it has closed, and is still one document', async () => {
    const vehicles = ['co_invest', 'cv'].map((type) =>
      h.dataset.vehicles.find((v) => v.vehicleType === `vehicle_type.${type}`)!,
    );
    const deal = await kit.create(aDeal('Slipway'));
    const bytes = memo('Slipway');
    const document = await added('deal.one', paper(deal.id, 'Slipway memo.docx', bytes));
    const elsewhere = h.dataset.investments.find(
      (i) => i.id !== h.dataset.scenarios.walled_deal![0],
    )!;
    expect(await found('viewer.one', `investmentId=${elsewhere.id}`)).not.toContain(document.id);

    await kit.toApproved(deal.id, '5000000.00');
    await kit.allocate(deal.id, [
      { vehicleId: vehicles[0]!.id, received: '2000000.00' },
      { vehicleId: vehicles[1]!.id, received: '3000000.00' },
    ]);
    const opened = (await kit.open(deal.id, '5000000.00')).body as OpportunityDetail;
    // A paper of the closing itself, received on the checklist.
    const binder = await added(
      'ops.one',
      paper(deal.id, 'Side letter.docx', memo('Side letter of Slipway'), LETTER),
    );
    const item = `/api/v1/closings/${opened.closing!.id}/items`;
    const { items } = (await kit.send('ops.one', 'get', `/api/v1/closings/${opened.closing!.id}`))
      .body as { items: { itemCode: string; status: string; required: boolean }[] };
    const wanted = items.find((i) => i.required && i.status === 'open')!;
    const receive = (documentId: string) =>
      kit.send('ops.one', 'post', `${item}/${wanted.itemCode}/commands`, {
        command: 'receive',
        documentId,
      });
    const [foreign] = await rowsOf(memo('Causeway'));
    expect(refused(await receive(foreign!.id), 422).detail).toContain('belongs to another deal');
    expect((await receive(binder.id)).status).toBe(200);
    await kit.confirm(opened.closing!.id);
    const closed = (await kit.close(deal.id)).body as OpportunityDetail;
    expect(closed.positions).toHaveLength(2);

    for (const position of closed.positions) {
      const mine = await found('viewer.one', `investmentId=${position.investmentId}`);
      expect(mine.toSorted()).toEqual([document.id, binder.id].toSorted());
    }
    expect(await found('viewer.one', `investmentId=${elsewhere.id}`)).not.toContain(document.id);
    expect(await rowsOf(bytes)).toEqual([
      { id: document.id, opportunity_id: deal.id, investment_id: null },
    ]);

    // The same file added to a position is the one the deal has, and nothing is moved.
    const [position] = closed.positions;
    expect(
      await add('ops.one', {
        fileName: 'memo.docx',
        contentBase64: base64(bytes),
        filedAs: { docType: MEMO, investmentId: position!.investmentId },
      }),
    ).toMatchObject({ alreadyHere: true, document: { id: document.id, opportunityId: deal.id } });

    // A base case of the position may name it, and may not name another deal's.
    const plan = (sourceDocumentId: string) =>
      kit.send('deal.one', 'post', `/api/v1/investments/${position!.investmentId}/underwriting`, {
        caseDate: h.dataset.asOf,
        plannedExitDate: '2031-06-30',
        exitMultiple: '12.00',
        grossMoic: '2.5000',
        grossIrr: '0.2000',
        points: ['2027-06-30', '2031-06-30'].map((periodEnd, i) => ({
          periodEnd,
          revenueLtm: `${100 + i}000000.00`,
          ebitdaLtm: `${20 + i}000000.00`,
          netDebt: '30000000.00',
        })),
        sourceDocumentId,
        sourcePage: 1,
      });
    refused(await plan(foreign!.id), 422);
    expect((await plan(document.id)).status).toBe(201);
  });

  it('stays with its deal when it waits and is added again for a position the deal became', async () => {
    const [one, two] = ['co_invest', 'cv'].map((type) =>
      h.dataset.vehicles.find((v) => v.vehicleType === `vehicle_type.${type}`)!,
    );
    const deal = await kit.closed(aDeal('Breakwater'), [
      { vehicleId: one!.id, received: '2000000.00' },
      { vehicleId: two!.id, received: '3000000.00' },
    ]);
    const bytes = notes('Breakwater');
    const contentBase64 = base64(bytes);
    const waiting = await added('deal.one', {
      fileName: 'Visit.docx',
      contentBase64,
      filedAs: { opportunityId: deal.id },
    });
    expect(waiting).toMatchObject({ reviewStatus: 'NeedsReview', opportunityId: deal.id });

    // What it is settles it. Whose it is was said when it came: the deal and each of its
    // positions still have it.
    const again = await add('ops.one', {
      fileName: 'Visit (1).docx',
      contentBase64,
      filedAs: { docType: MEMO, investmentId: deal.positions[0]!.investmentId },
    });
    expect(again).toMatchObject({
      alreadyHere: true,
      document: {
        id: waiting.id,
        reviewStatus: 'Classified',
        docType: MEMO,
        opportunityId: deal.id,
        investmentId: null,
        sponsorFundId: null,
      },
    });
    expect(await found('viewer.one', `opportunityId=${deal.id}`)).toEqual([waiting.id]);
    for (const { investmentId } of deal.positions)
      expect(await found('viewer.one', `investmentId=${investmentId}`)).toEqual([waiting.id]);
  });

  it('is named in no report package, whoever may read it', async () => {
    const packages = '/api/v1/report-packages';
    const created = await kit.send('ir.one', 'post', packages, {
      clientId: h.dataset.users.find((u) => u.externalId === 'ir.one')!.clientIds[0],
      periodEnd: latestQuarterEndOnOrBefore(h.dataset.asOf),
      asOf: h.dataset.asOf,
      basis: 'gross',
      label: 'preliminary',
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const { id } = created.body as { id: string };
    const made = await kit.send('ir.one', 'post', `${packages}/${id}/commands`, {
      command: 'generate',
    });
    expect(made.status, JSON.stringify(made.body)).toBe(200);
    const said = JSON.stringify(made.body);
    const kept = await query<{ id: string; file_name: string }>(
      'select id, file_name from doc.document where opportunity_id is not null',
    );
    expect(kept.length).toBeGreaterThan(5);
    for (const { id: document, file_name: name } of kept) {
      expect(said).not.toContain(document);
      expect(said).not.toContain(name);
    }
  });

  it('is not read for the figures of a quarter', async () => {
    const report = h.documents.documents.find(
      (d) =>
        d.truth.docType === 'doc_type.quarterly_financials' &&
        d.truth.investmentId !== h.dataset.scenarios.walled_deal![0],
    )!;
    const document = await added('deal.one', {
      fileName: 'Their quarter.pdf',
      contentBase64: base64(Buffer.concat([report.bytes, Buffer.from('\n% for the deal\n')])),
      filedAs: {
        docType: 'doc_type.quarterly_financials',
        opportunityId: open.id,
        periodEnd: report.truth.periodEnd,
      },
    });
    expect(
      refused(
        await kit.send('ops.one', 'post', '/api/v1/extraction/batches', {
          documentIds: [document.id],
        }),
        422,
      ).detail,
    ).toBe('extraction: Their quarter.pdf belongs to a deal; figures are read for a position');
  });
});
