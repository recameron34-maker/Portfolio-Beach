import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, alignedQuarterEnd, daysBetween } from '@pb/calc';
import {
  documentPage,
  expectedDocumentGenerateResult,
  expectedDocumentPage,
  expectedReminderResult,
  lateDocuments,
} from '@pb/contracts';
import type { ExpectedDocument, ExpectedDocumentPage, LateDocuments } from '@pb/contracts';
import { generateDataset, generateDocuments, previewBook } from '@pb/synthetic';
import { EXPECTED_DOC_TYPES, REMINDER_REFUSALS } from '@pb/workflows';
import { parseBook } from '../book.js';
import { createPreviewFetch } from '../shim.js';
import { createPreviewState } from '../state.js';
import type { PreviewState } from '../state.js';
import {
  USERS,
  commitmentRowsOf,
  contactListsOf,
  generatedWorld,
  problemOf,
  send,
  serveSamples,
} from '../test-fixtures.js';
import { documentSettings, heldOn } from './documents.js';

/**
 * The simulated tracker of what the quarters wait for (decision 0041 D32) over the real generator:
 * the same rule as the API's, so what is asked here is that the preview hands it the right record
 * (the book's positions, the reader's own commitments, the session's papers and the days figures
 * were approved) and keeps what a person did beside it.
 */
const dataset = generateDataset({ profile: 'small', seed: 42 });
const set = generateDocuments(dataset);
const book = parseBook(JSON.parse(JSON.stringify(previewBook(dataset, { documents: set }))));
const walledId = dataset.scenarios.walled_deal?.[0] ?? '';
const walled = book.investments.find((i) => i.id === walledId);
const commitments = commitmentRowsOf(dataset);
const fixtures = generatedWorld(book, walledId, [], {
  commitments,
  contacts: contactListsOf(dataset),
});
const assets = serveSamples(new Map(set.documents.map((d) => [d.fileName, d.bytes])));
const settings = documentSettings();

/** The book is kept from its as-of day, June 30, 2025: the quarter before is the first one followed. */
const FOLLOWED = '2025-03-31';
const OLDER = '2024-12-31';
const REPORT = EXPECTED_DOC_TYPES.quarterlyFinancials;
const ACCOUNT = EXPECTED_DOC_TYPES.capitalAccountStatement;
const EXPECTED = '/api/v1/expected-documents?limit=200';
const LATE = '/api/v1/expected-documents/late';
const REMIND = '/api/v1/expected-documents/reminders';
const GENERATE = '/api/v1/expected-documents/generate';

let ids = 0;
let ticks = 0;
const env = {
  newId: (): string => `61000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
  now: (): string => new Date(Date.UTC(2025, 6, 1, 9, 0, 0) + ++ticks * 1000).toISOString(),
};

function setup(options: { book?: boolean } = {}): { f: typeof fetch; state: PreviewState } {
  const state = createPreviewState();
  const f = createPreviewFetch(fixtures, assets, {
    env,
    state,
    ...(options.book === false ? {} : { book }),
  });
  return { f, state };
}

async function tracker(f: typeof fetch, who: string, query = ''): Promise<ExpectedDocumentPage> {
  const answer = await send(f, who, 'GET', `${EXPECTED}${query}`);
  expect(answer.status, answer.text).toBe(200);
  expect(answer.headers.get('x-pb-simulated')).toBe('true');
  return expectedDocumentPage.parse(answer.json);
}

async function late(f: typeof fetch, who: string): Promise<LateDocuments['managers']> {
  const answer = await send(f, who, 'GET', LATE);
  expect(answer.status, answer.text).toBe(200);
  return lateDocuments.parse(answer.json).managers;
}

const open = async (f: typeof fetch, periodEnd: string) =>
  send(f, 'ops.one', 'POST', GENERATE, { periodEnd });

const ofPosition = (rows: readonly ExpectedDocument[], id: string | undefined) =>
  rows.find((row) => row.investmentId === id && row.docType === REPORT);

beforeEach(() => {
  window.__pbPreviewMisses = [];
});

describe('the simulated quarters that open by themselves', () => {
  it('has the last quarter ended before the book began, a line for each position and commitment, without anybody asking', async () => {
    const { f } = setup();
    const page = await tracker(f, 'ops.one');
    expect(page.followedFrom).toBe(FOLLOWED);
    expect(new Set(page.items.map((row) => row.periodEnd))).toEqual(new Set([FOLLOWED]));
    const held = book.investments.filter((i) => heldOn(i, FOLLOWED) && i.id !== walledId);
    expect(page.items.filter((row) => row.docType === REPORT)).toHaveLength(held.length);
    const accounts = page.items.filter((row) => row.docType === ACCOUNT);
    expect(accounts.map((row) => row.commitmentId).toSorted()).toEqual(
      commitments
        .filter((c) => c.commitmentDate <= FOLLOWED)
        .map((c) => c.id)
        .toSorted(),
    );
    const companies = addDays(FOLLOWED, settings.expectedDueDaysAfterQuarterEnd);
    for (const row of page.items)
      expect(row.dueDate).toBe(
        row.docType === REPORT
          ? companies
          : addDays(FOLLOWED, settings.fundReportDueDays.fund.quarter),
      );
    for (const row of accounts) expect(row.vehicleName).not.toBeNull();
  });

  it('counts figures that are on record as received since the day they were approved, and says who is behind', async () => {
    const { f } = setup();
    const rows = (await tracker(f, 'ops.one')).items;
    const behind = dataset.scenarios.figures_behind?.[0];
    const waiting = rows.filter((row) => row.docType === REPORT && row.status !== 'received');
    expect(waiting.map((row) => row.investmentId)).toEqual([behind]);
    expect(waiting[0]?.status).toBe('late');
    const answered = rows.filter((row) => row.docType === REPORT && row.status === 'received');
    // A company that closes its books three days early had its figures approved three days sooner.
    for (const row of answered) {
      expect(row.receivedDocumentId).toBeNull();
      const quarter = [
        ...(book.quarters[row.investmentId ?? ''] ?? []),
        ...(book.loanQuarters[row.investmentId ?? ''] ?? []),
      ].find((q) => alignedQuarterEnd(q.periodEnd, 7) === FOLLOWED);
      expect(row.receivedOn).toBe(quarter?.approvedAt?.slice(0, 10));
      expect(row.receivedOn).toBe(addDays(quarter?.periodEnd ?? '', 40));
      expect(row.ageDays).toBe(daysBetween(row.dueDate, row.receivedOn ?? ''));
    }
  });

  it('keeps a walled position with the people inside, and narrows by position, manager, status and quarter', async () => {
    const { f } = setup();
    const outside = await send(f, 'ops.one', 'GET', EXPECTED);
    expect(outside.text).not.toContain(walled?.companyName ?? '');
    expect(ofPosition((await tracker(f, 'deal.three')).items, walledId)).toBeDefined();
    expect((await tracker(f, 'ops.one', `&investmentId=${walledId}`)).items).toEqual([]);

    const all = (await tracker(f, 'ops.one')).items;
    const one = all.find((row) => row.docType === ACCOUNT);
    const ofManager = await tracker(f, 'ops.one', `&sponsorId=${one?.sponsorId ?? ''}`);
    expect(ofManager.items).toEqual(all.filter((row) => row.sponsorId === one?.sponsorId));
    const stillLate = await tracker(f, 'ops.one', '&status=late');
    expect(stillLate.items).toEqual(all.filter((row) => row.status === 'late'));
    expect((await tracker(f, 'ops.one', `&periodEnd=${OLDER}`)).items).toEqual([]);
  });

  it('follows the next quarter from the day after it ends, not on its last day', async () => {
    const { f } = setup();
    const quarters = async (asOf: string) => [
      ...new Set((await tracker(f, 'ops.one', `&asOf=${asOf}`)).items.map((row) => row.periodEnd)),
    ];
    expect(await quarters('2025-06-30')).toEqual([FOLLOWED]);
    expect((await quarters('2025-07-01')).toSorted()).toEqual([FOLLOWED, '2025-06-30']);
  });

  it('counts the papers of the session whichever came first, and shows which one', async () => {
    const { f } = setup();
    const missing = set.expectations.lateFinancials;
    const day = '&asOf=2025-07-01&periodEnd=2025-06-30';
    expect(
      (await tracker(f, 'deal.three', day)).items.filter((row) => row.status === 'received'),
    ).toEqual([]);
    expect((await send(f, 'ops.one', 'POST', '/api/v1/documents/index')).status).toBe(200);
    const rows = (await tracker(f, 'deal.three', day)).items;
    const docs = documentPage.parse(
      (await send(f, 'deal.three', 'GET', '/api/v1/documents?limit=200')).json,
    ).items;
    const received = rows.filter((row) => row.status === 'received');
    expect(received.length).toBeGreaterThan(0);
    for (const row of received) {
      const doc = docs.find((d) => d.id === row.receivedDocumentId);
      expect(doc?.docType).toBe(row.docType);
      expect(row.receivedOn).toBe(doc?.receivedAt.slice(0, 10));
      if (row.docType === REPORT) expect(doc?.companyName).toBe(row.companyName);
      else expect(doc?.sponsorFundId).toBe(row.sponsorFundId);
    }
    expect(ofPosition(rows, missing?.investmentId)?.status).toBe('expected');

    // The scan nobody could place, filed by hand as the report that is missing, answers its line.
    const scan = documentPage.parse(
      (await send(f, 'ops.one', 'GET', '/api/v1/documents?limit=200&reviewStatus=NeedsReview'))
        .json,
    ).items[0];
    const filed = await send(
      f,
      'deal.one',
      'POST',
      `/api/v1/documents/${scan?.id ?? ''}/commands`,
      {
        command: 'classify',
        docType: REPORT,
        investmentId: missing?.investmentId,
        periodEnd: missing?.periodEnd,
      },
    );
    expect(filed.status, filed.text).toBe(200);
    const after = ofPosition((await tracker(f, 'deal.three', day)).items, missing?.investmentId);
    expect(after?.status).toBe('received');
    expect(after?.receivedDocumentId).toBe(scan?.id);
    expect(window.__pbPreviewMisses).toEqual([]);
  });
});

describe('the simulated opening of an older quarter', () => {
  it('is for operations and for quarter ends, counts the whole book, and says so when it is open already', async () => {
    const { f, state } = setup();
    expect((await send(f, 'deal.one', 'POST', GENERATE, { periodEnd: OLDER })).status).toBe(403);
    expect((await open(f, '2024-12-15')).status).toBe(400);
    const answer = await open(f, OLDER);
    expect(answer.status, answer.text).toBe(201);
    const opened = expectedDocumentGenerateResult.parse(answer.json);
    const rows = (await tracker(f, 'deal.three', `&periodEnd=${OLDER}`)).items;
    expect(opened).toEqual({ periodEnd: OLDER, created: rows.length, existing: 0 });
    expect(rows.length).toBeGreaterThan(0);
    // At the end of a year the audited accounts and the tax form of each fund are waited for too.
    expect(new Set(rows.map((row) => row.docType))).toEqual(
      new Set(Object.values(EXPECTED_DOC_TYPES)),
    );
    // Somebody outside the wall sees one line less.
    expect((await tracker(f, 'ops.one', `&periodEnd=${OLDER}`)).items).toHaveLength(
      rows.length - 1,
    );
    expect(expectedDocumentGenerateResult.parse((await open(f, OLDER)).json)).toEqual({
      periodEnd: OLDER,
      created: 0,
      existing: rows.length,
    });
    expect(expectedDocumentGenerateResult.parse((await open(f, FOLLOWED)).json).created).toBe(0);
    expect([...state.openedQuarters]).toContain(OLDER);
    expect(state.audit.some((e) => e.action === 'expected_documents.generate')).toBe(true);
  });
});

describe('the simulated list of what is late, and the reminder a person sent', () => {
  it('is for the people who chase it: each manager once, with its contacts and every late line', async () => {
    const { f } = setup();
    expect((await send(f, 'viewer.one', 'GET', LATE)).status).toBe(403);
    const managers = await late(f, 'ops.one');
    const lines = (await tracker(f, 'ops.one')).items.filter(
      ({ status }) => status === 'late' || status === 'missing',
    );
    expect(managers.flatMap(({ items }) => items.map(({ id }) => id)).toSorted()).toEqual(
      lines.map(({ id }) => id).toSorted(),
    );
    expect(new Set(managers.map(({ sponsorId }) => sponsorId)).size).toBe(managers.length);
    for (const { sponsorId, contacts, items } of managers) {
      expect(items.every((row) => row.sponsorId === sponsorId)).toBe(true);
      expect(contacts.map(({ id }) => id)).toEqual(
        (dataset.contacts ?? []).filter((c) => c.sponsorId === sponsorId).map(({ id }) => id),
      );
    }
  });

  it('keeps who asked and when, for the lines asked for only, until the page is reset', async () => {
    const { f, state } = setup();
    const [manager] = await late(f, 'ops.one');
    if (manager === undefined) throw new Error('nothing is late');
    const asked = manager.items[0]!;
    const body = {
      sponsorId: manager.sponsorId,
      contactId: manager.contacts[0]?.id ?? null,
      lines: [asked.id],
      sentOn: '2025-06-30',
    };
    const answer = await send(f, 'ops.one', 'POST', REMIND, body);
    expect(answer.status, answer.text).toBe(201);
    expect(expectedReminderResult.parse(answer.json)).toMatchObject({
      sentOn: '2025-06-30',
      recorded: 1,
    });
    const rows = (await tracker(f, 'deal.three')).items;
    expect(rows.find(({ id }) => id === asked.id)?.reminded).toEqual({
      on: '2025-06-30',
      by: USERS.ops.displayName,
    });
    expect(rows.filter(({ reminded }) => reminded !== null)).toHaveLength(1);
    expect(state.audit.at(-1)?.action ?? state.audit[0]?.action).toBe('expected_documents.remind');

    expect((await send(f, 'viewer.one', 'POST', '/api/v1/preview/reset')).status).toBe(200);
    expect((await tracker(f, 'deal.three')).items.every(({ reminded }) => reminded === null)).toBe(
      true,
    );
  });

  it('refuses a day that is not here yet, a contact of somebody else and a line that is not late', async () => {
    const { f, state } = setup();
    const [first, second] = await late(f, 'ops.one');
    if (first === undefined || second === undefined) throw new Error('one manager is late at most');
    const body = {
      sponsorId: first.sponsorId,
      contactId: null,
      lines: [first.items[0]!.id],
      sentOn: '2025-06-30',
    };
    const refusal = async (change: object) =>
      send(f, 'ops.one', 'POST', REMIND, { ...body, ...change });
    const early = await refusal({ sentOn: '2025-07-09' });
    expect(early.status).toBe(400);
    expect(problemOf(early).detail).toBe(REMINDER_REFUSALS.notSentYet);
    const stranger = await refusal({ contactId: second.contacts[0]?.id ?? env.newId() });
    expect(stranger.status).toBe(400);
    expect(problemOf(stranger).detail).toBe(REMINDER_REFUSALS.noContact);
    const notTheirs = await refusal({ lines: [second.items[0]!.id] });
    expect(notTheirs.status).toBe(409);
    expect(problemOf(notTheirs).detail).toBe(REMINDER_REFUSALS.notLate);
    expect((await send(f, 'viewer.one', 'POST', REMIND, body)).status).toBe(403);
    expect(state.reminders).toEqual([]);
  });
});

it('says that the preview carries no book when it could not be loaded', async () => {
  const { f } = setup({ book: false });
  for (const path of [EXPECTED, LATE])
    expect((await send(f, 'ops.one', 'GET', path)).status, path).toBe(503);
});
