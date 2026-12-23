import { addDays } from '@pb/calc';
import {
  commitmentList,
  docTypeCode,
  expectedDocumentGenerateBody,
  expectedDocumentListQuery,
  expectedReminderBody,
  sponsorContactList,
} from '@pb/contracts';
import type {
  ExpectedDocument,
  ExpectedDocumentGenerateResult,
  ExpectedDocumentPage,
  ExpectedReminderResult,
  LateDocuments,
} from '@pb/contracts';
import {
  EXPECTED_DOC_TYPES,
  FUND_COMMITMENT_DEAL_TYPE,
  REMINDER_REFUSALS,
  expectedRows,
  isLate,
  lateByManager,
  quartersFollowed,
  rowsOfPosition,
} from '@pb/workflows';
import type { ExpectedRecord, NamedCommitment, NamedPosition, OnFile } from '@pb/workflows';
import { dayOf } from '../../lib/day.js';
import definitions from '../../../../../config/definitions.json';
import type { PreviewBook } from '../book.js';
import { jsonResponse, problem } from '../problems.js';
import type { SimDocument, SimReminder } from '../state.js';
import {
  byText,
  canOpen,
  canOpenDocument,
  defineSimRoute,
  noBook,
  pageNewestFirst,
  recordActivity,
} from './common.js';
import type { SimContext } from './common.js';
import { documentSettings, fundOf, investmentOf, todayOf } from './documents.js';

/*
 * What the quarters wait for (docs/04 M3, docs/18 section 6, decision 0041 D32) simulated in the
 * browser, the way apps/api/src/documents/expected.service.ts serves it: the same rule of
 * @pb/workflows over the book's positions, the reader's own recorded commitments and the documents
 * of the session, worked out with every read. Beside a line stands only what a person did: a
 * quarter they opened, and a reminder they sent.
 */

const PAPERS: readonly string[] = Object.values(EXPECTED_DOC_TYPES);
/** How far from a quarter end a paper may be dated and still report for it, as the API reads it. */
export const TOLERANCE_DAYS: number = definitions.priorYearPeriodEndToleranceDays;

/** Who the lines are for: a reader inside their own walls, or whoever opens a quarter for everyone. */
export interface ExpectedReader {
  credential: string;
  /** Every position, walled ones included: how the quarter somebody opens is counted. */
  wholeBook?: boolean;
}

function positionsFor(ctx: SimContext, book: PreviewBook, reader: ExpectedReader): NamedPosition[] {
  return book.investments
    .filter(({ id }) => reader.wholeBook === true || canOpen(ctx, reader.credential, id))
    .map((one) => {
      const fund = fundOf(book, one.sponsorFundId);
      return {
        id: one.id,
        investmentNumber: one.investmentNumber,
        dealType: one.dealType,
        // The book knows a company by its canonical name, which is one company's alone.
        companyId: one.canonicalName,
        companyName: one.companyName,
        vehicleId: one.vehicleId,
        vehicleName: one.vehicleName,
        sponsorFundId: one.sponsorFundId,
        sponsorFundName: fund?.name ?? null,
        sponsorFundStrategy: fund?.strategy ?? null,
        sponsorId: one.sponsorId,
        sponsorName: one.sponsorName,
        entryDate: one.entryDate,
        exitDate: one.exitDate,
      };
    });
}

/** The commitments as the reader's own recording lists them: a client's own is there for those entitled to it. */
const commitmentsFor = (ctx: SimContext, { credential }: ExpectedReader): NamedCommitment[] =>
  (ctx.recordings.read(credential, '/api/v1/commitments', commitmentList)?.items ?? []).map(
    (one) => ({
      id: one.id,
      vehicleId: one.vehicleId,
      vehicleName: one.vehicleName,
      sponsorFundId: one.sponsorFundId,
      sponsorFundName: one.sponsorFundName,
      strategy: one.strategy,
      sponsorId: one.sponsorId,
      sponsorName: one.sponsorName,
      positionId: one.positionId,
      commitmentDate: one.commitmentDate,
    }),
  );

function papersFor(ctx: SimContext, reader: ExpectedReader): OnFile[] {
  const inOrder = (a: SimDocument, b: SimDocument): number =>
    byText(a.indexedAt, b.indexedAt) || byText(a.id, b.id);
  return [...ctx.state.documents.values()]
    .filter(
      (doc) =>
        doc.reviewStatus === 'Classified' &&
        (reader.wholeBook === true || canOpenDocument(ctx, reader.credential, doc)),
    )
    .toSorted(inOrder)
    .flatMap(({ id, docType, periodEnd, investmentId, sponsorFundId, receivedAt }) =>
      docType === null || periodEnd === null || !PAPERS.includes(docType)
        ? []
        : [
            {
              docType,
              periodEnd,
              investmentId,
              sponsorFundId,
              commitmentId: null,
              documentId: id,
              receivedOn: dayOf(receivedAt),
            },
          ],
    );
}

/**
 * The approved figures of the book that say since when they are on record. What is approved in the
 * session was read from a paper that is on file.
 */
const figuresOf = (book: PreviewBook): OnFile[] =>
  [book.quarters, book.loanQuarters]
    .flatMap((byPosition) => Object.entries(byPosition))
    .flatMap(([investmentId, quarters]) =>
      quarters.flatMap(({ periodEnd, approvedAt }) =>
        approvedAt === null
          ? []
          : [
              {
                docType: EXPECTED_DOC_TYPES.quarterlyFinancials,
                periodEnd,
                investmentId,
                sponsorFundId: null,
                commitmentId: null,
                documentId: null,
                receivedOn: dayOf(approvedAt),
              },
            ],
      ),
    );

/** The last reminder of each line, by the key it is kept under. */
const remindedOf = (reminders: readonly SimReminder[]): ExpectedRecord['reminded'] =>
  new Map(
    reminders
      .toSorted((a, b) => byText(a.sentOn, b.sentOn) || byText(a.createdAt, b.createdAt))
      .map(({ lineId, sentOn, by }) => [lineId, { on: sentOn, by }]),
  );

/** The lines of the quarters given, as they stand on a day, for a reader. */
export function expectedFor(
  ctx: SimContext,
  book: PreviewBook,
  reader: ExpectedReader,
  at: { asOf: string; quarters: readonly string[] },
): ExpectedDocument[] {
  const reminded = remindedOf(ctx.state.reminders);
  return expectedRows(
    {
      positions: positionsFor(ctx, book, reader),
      commitments: commitmentsFor(ctx, reader),
      papers: papersFor(ctx, reader),
      figures: figuresOf(book),
      reminded: new Map(),
    },
    at,
    documentSettings(),
    TOLERANCE_DAYS,
  ).map(({ row }) => ({
    ...row,
    docType: docTypeCode.parse(row.docType),
    reminded: reminded.get(row.id) ?? null,
  }));
}

/** The quarters followed on a day, and the first that is followed by itself: the book begins on its as-of day. */
export function followedOn(
  ctx: SimContext,
  book: PreviewBook,
  asOf: string,
): { quarters: string[]; from: string | null } {
  const since = book.investments.length === 0 ? null : todayOf(book);
  const [from = null] = quartersFollowed(asOf, since, []);
  return { quarters: quartersFollowed(asOf, since, [...ctx.state.openedQuarters]), from };
}

const lateFor = (ctx: SimContext, book: PreviewBook, credential: string): ExpectedDocument[] => {
  const asOf = todayOf(book);
  const { quarters } = followedOn(ctx, book, asOf);
  return expectedFor(ctx, book, { credential }, { asOf, quarters }).filter(({ status }) =>
    isLate(status),
  );
};

/** GET /api/v1/expected-documents: what the quarters followed wait for, newest due date first. */
export const expectedDocumentsRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/expected-documents',
  what: 'query',
  body: null,
  query: expectedDocumentListQuery,
  handle: (req, ctx) => {
    const instance = req.url.pathname;
    const book = ctx.book;
    if (book === null) return noBook(instance);
    const q = req.query;
    const asOf = q.asOf ?? todayOf(book);
    const { quarters, from } = followedOn(ctx, book, asOf);
    const all = expectedFor(
      ctx,
      book,
      { credential: req.credential },
      { asOf, quarters: quarters.filter((x) => q.periodEnd === undefined || x === q.periodEnd) },
    );
    const position = investmentOf(book, q.investmentId ?? null);
    const about =
      q.investmentId === undefined
        ? all
        : rowsOfPosition(all, {
            investmentId: q.investmentId,
            fundId:
              position?.dealType === FUND_COMMITMENT_DEAL_TYPE &&
              canOpen(ctx, req.credential, position.id)
                ? position.sponsorFundId
                : null,
          });
    const page = pageNewestFirst(
      about.filter(
        (row) =>
          (q.status === undefined || row.status === q.status) &&
          (q.sponsorFundId === undefined || row.sponsorFundId === q.sponsorFundId) &&
          (q.sponsorId === undefined || row.sponsorId === q.sponsorId),
      ),
      (row) => ({ at: `${row.dueDate}T00:00:00.000Z`, id: row.id }),
      q,
    );
    if (page === null)
      return problem(400, 'validation', 'Invalid cursor', { instance, simulated: true });
    const body: ExpectedDocumentPage = { ...page, followedFrom: from };
    return jsonResponse(200, body, { simulated: true });
  },
});

/** GET /api/v1/expected-documents/late (operations, deal team): what is late, by the manager to ask. */
export const lateDocumentsRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/expected-documents/late',
  what: 'query',
  body: null,
  handle: (req, ctx) => {
    const book = ctx.book;
    if (book === null) return noBook(req.url.pathname);
    const body: LateDocuments = {
      asOf: todayOf(book),
      managers: lateByManager(lateFor(ctx, book, req.credential)).map((manager) => ({
        ...manager,
        contacts: contactsOf(ctx, req.credential, manager.sponsorId),
      })),
    };
    return jsonResponse(200, body, { simulated: true });
  },
});

const contactsOf = (
  ctx: SimContext,
  credential: string,
  sponsorId: string,
): LateDocuments['managers'][number]['contacts'] =>
  (
    ctx.recordings.read(
      credential,
      `/api/v1/sponsors/${encodeURIComponent(sponsorId)}/contacts`,
      sponsorContactList,
    )?.items ?? []
  ).map(({ id, fullName, title, email }) => ({ id, fullName, title, email }));

/** POST /api/v1/expected-documents/reminders: that a person asked a manager; the page sends nothing. */
export const remindRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/expected-documents/reminders',
  what: 'reminder',
  body: expectedReminderBody,
  handle: (req, ctx) => {
    const instance = req.url.pathname;
    const book = ctx.book;
    if (book === null) return noBook(instance);
    const { sponsorId, contactId, lines, sentOn } = req.body;
    const refused = (detail: string, path: string, message: string): Response =>
      problem(400, 'validation', detail, {
        instance,
        simulated: true,
        errors: [{ path, message }],
      });
    // The page's own day may be past the day of the recordings, and it is the day it was sent.
    const today = dayOf(ctx.env.now());
    if (sentOn > addDays(today > todayOf(book) ? today : todayOf(book), 1))
      return refused(REMINDER_REFUSALS.notSentYet, 'sentOn', REMINDER_REFUSALS.dayAhead);
    const asked = new Set(lines);
    const late = lateFor(ctx, book, req.credential).filter(
      (row) => asked.has(row.id) && row.sponsorId === sponsorId,
    );
    if (late.length < asked.size)
      return problem(409, 'conflict', REMINDER_REFUSALS.notLate, { instance, simulated: true });
    if (
      contactId !== null &&
      !contactsOf(ctx, req.credential, sponsorId).some(({ id }) => id === contactId)
    )
      return refused(REMINDER_REFUSALS.noContact, 'contactId', REMINDER_REFUSALS.chooseContact);
    const sendingId = ctx.env.newId();
    const createdAt = ctx.env.now();
    for (const { id } of late)
      ctx.state.reminders.push({
        sendingId,
        lineId: id,
        sentOn,
        by: req.actor.displayName,
        createdAt,
      });
    recordActivity(ctx, req.actor, {
      action: 'expected_documents.remind',
      entity: 'expected_reminder',
      entityId: sendingId,
      reason: null,
      from: null,
      to: null,
      details: { documents: late.length },
    });
    const result: ExpectedReminderResult = { sendingId, sentOn, recorded: late.length };
    return jsonResponse(201, result, { simulated: true });
  },
});

/**
 * POST /api/v1/expected-documents/generate (operations): follow a quarter from before the book was
 * kept. The lines counted are those of the whole book, walled positions too, as the API stores
 * them as the system actor; one that is followed by itself has them already.
 */
export const generateExpectedDocumentsRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/expected-documents/generate',
  what: 'generation',
  body: expectedDocumentGenerateBody,
  handle: (req, ctx) => {
    const book = ctx.book;
    if (book === null) return noBook(req.url.pathname);
    const { periodEnd } = req.body;
    const asOf = todayOf(book);
    const count = expectedFor(
      ctx,
      book,
      { credential: req.credential, wholeBook: true },
      { asOf, quarters: [periodEnd] },
    ).length;
    const followed = followedOn(ctx, book, asOf).quarters.includes(periodEnd);
    if (!followed) ctx.state.openedQuarters.add(periodEnd);
    const result: ExpectedDocumentGenerateResult = {
      periodEnd,
      created: followed ? 0 : count,
      existing: followed ? count : 0,
    };
    recordActivity(ctx, req.actor, {
      action: 'expected_documents.generate',
      entity: 'expected_document',
      entityId: periodEnd,
      reason: null,
      from: null,
      to: null,
      details: { created: result.created, existing: result.existing },
    });
    return jsonResponse(201, result, { simulated: true });
  },
});
