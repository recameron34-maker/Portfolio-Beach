import { beforeEach, describe, expect, it } from 'vitest';
import {
  approvedStatistic,
  capitalNoticeControlDetail,
  expectedDocumentPage,
  monitoringBoard,
  opportunityDetail,
  opportunityPage,
} from '@pb/contracts';
import { dayOf } from '../lib/day.js';
import { computerIn } from '../test/zone.js';
import { parseBook } from './book.js';
import { createPreviewFetch } from './shim.js';
import { createPreviewState } from './state.js';
import {
  AS_OF,
  BANK_DETAILS,
  FUND_NAME,
  IDS,
  USERS,
  buildWorld,
  send,
  testBook,
} from './test-fixtures.js';

/*
 * The demo for a visitor in Chicago (decision 0041, D47). It writes its moments down as the API
 * does and tells their days as the pages do, by the visitor's own computer. Every other test of
 * the demo runs in UTC, where a moment and its day cannot be told apart.
 */

computerIn('America/Chicago');

const never: typeof fetch = () => Promise.reject(new Error('no network in the preview'));
let ids = 0;
/** Eight in the evening of June 30 in Chicago, one in the morning of July 1 in UTC. */
const env = {
  newId: (): string => `5a000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
  now: (): string => '2025-07-01T01:00:00.000Z',
};
const setup = (): typeof fetch =>
  createPreviewFetch(buildWorld().fixtures, never, { env, book: testBook() });

beforeEach(() => {
  window.__pbPreviewMisses = [];
});

describe('the demo for a visitor in Chicago', () => {
  it('says that wire instructions changed on the day it was there, and holds to the day the hold ends in UTC', async () => {
    const f = setup();
    const proposed = await send(f, USERS.ops.externalId, 'POST', '/api/v1/wire-instructions', {
      sponsorFundId: IDS.fund,
      counterpartyName: FUND_NAME,
      bankDetails: BANK_DETAILS.Verified,
    });
    expect(proposed.status, proposed.text).toBe(201);
    const path = `/api/v1/capital-notices/${IDS.notice.wireChange}`;
    const { notes } = capitalNoticeControlDetail.parse(
      (await send(f, USERS.head.externalId, 'GET', path)).json,
    );
    expect(notes).toContain(
      'Wire instructions changed on Jun 30, 2025; release is held until Jul 31, 2025 (SEC-12.3).',
    );
  });

  it('dates a stage by the day the deal came to it there, and finds the deal by that day', async () => {
    const f = setup();
    const created = opportunityDetail.parse(
      (
        await send(f, USERS.deal.externalId, 'POST', '/api/v1/opportunities', {
          name: 'Project Evening',
          companyName: 'Evening Trial Holdings',
          sponsorId: IDS.sponsor,
          dealType: 'deal_type.co_invest_equity',
          receivedDate: AS_OF,
        })
      ).json,
    );
    expect(created.stageEnteredOn).toBe('2025-06-30');
    const passed = await send(
      f,
      USERS.deal.externalId,
      'POST',
      `/api/v1/opportunities/${created.id}/commands`,
      { command: 'pass', passReasonCode: 'pass_reason.sector', note: 'Outside the sector focus' },
    );
    expect(opportunityDetail.parse(passed.json).stageEnteredOn).toBe('2025-06-30');
    const query = 'limit=200&stage=Passed&enteredFrom=2025-06-30&enteredTo=2025-06-30';
    const found = await send(f, USERS.deal.externalId, 'GET', `/api/v1/opportunities?${query}`);
    expect(opportunityPage.parse(found.json).items.map((o) => o.id)).toEqual([created.id]);
  });

  it('counts how early a report came from the day it was received there', async () => {
    const state = createPreviewState();
    const company = 'Evening Trial Holdings';
    const reportType = 'doc_type.quarterly_financials';
    const book = parseBook({
      ...testBook(),
      expectedDocumentDefaults: {
        reportingDealTypes: ['deal_type.co_invest_equity'],
        fundCommitments: [],
      },
      investments: [
        {
          id: IDS.open,
          investmentNumber: 'INV-0001',
          companyName: company,
          canonicalName: company.toLowerCase(),
          aliases: [],
          dealType: 'deal_type.co_invest_equity',
          currency: 'USD',
          entryDate: '2024-01-15',
          exitDate: null,
          isActive: true,
          sector: null,
          geography: null,
          sponsorId: IDS.sponsor,
          sponsorName: 'Evening Partners',
          sponsorFundId: null,
          vehicleId: '5a000000-0000-4000-8000-0000000000f1',
          vehicleName: 'Evening Vehicle',
        },
      ],
    });
    state.documents.set(IDS.document, {
      id: IDS.document,
      sourceItemId: 'inbox/evening-report.pdf',
      fileName: 'evening-report.pdf',
      folder: 'inbox',
      title: 'Quarterly report',
      docType: reportType,
      reviewStatus: 'Classified',
      sponsorId: null,
      sponsorFundId: null,
      investmentId: IDS.open,
      opportunityId: null,
      periodEnd: AS_OF,
      contentHash: 'c'.repeat(64),
      sizeBytes: 100,
      pageCount: 1,
      receivedAt: env.now(),
      indexedAt: env.now(),
      classificationConfidence: null,
      classifierEvidence: { keywords: [], candidates: [] },
      classifiedById: null,
      classifiedBy: null,
      classifiedAt: null,
      duplicateOfId: null,
      textExcerpt: null,
      pages: null,
      unreadableCode: null,
      rowVersion: 1,
    });
    const f = createPreviewFetch(buildWorld().fixtures, never, { env, state, book });
    const generated = await send(
      f,
      USERS.ops.externalId,
      'POST',
      '/api/v1/expected-documents/generate',
      { periodEnd: AS_OF },
    );
    expect(generated.status, generated.text).toBe(201);
    // Due on August 14: 45 days after it was received on June 30, 44 after July 1.
    const expected = await send(
      f,
      USERS.ops.externalId,
      'GET',
      `/api/v1/expected-documents?limit=200&periodEnd=${AS_OF}`,
    );
    expect(expectedDocumentPage.parse(expected.json).items).toMatchObject([
      { dueDate: '2025-08-14', status: 'received', ageDays: -45 },
    ]);
    const board = await send(f, USERS.ops.externalId, 'GET', '/api/v1/monitoring/board');
    expect(monitoringBoard.parse(board.json).rows).toMatchObject([
      { companyName: company, dueDate: '2025-08-14', documentStatus: 'received', ageDays: -45 },
    ]);
  });

  it('proposes a statistic on the day its register is judged on', async () => {
    const f = setup();
    const proposed = await send(f, USERS.all.externalId, 'POST', '/api/v1/approved-statistics', {
      name: 'co_investments_completed',
      asOf: '2024-12-31',
      expiresAt: '2026-12-31',
    });
    expect(proposed.status, proposed.text).toBe(201);
    expect(dayOf(approvedStatistic.parse(proposed.json).proposedAt)).toBe(AS_OF);
  });
});
