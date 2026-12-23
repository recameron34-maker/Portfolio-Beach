import {
  WORK_LINES_MAX,
  capitalNoticePage,
  changeRequestPage,
  closingDetail,
  dataExceptionPage,
  disclosureLibrary,
  documentPage,
  extractionRunPage,
  hiddenWork,
  intakeFilePage,
  isPackageRun,
  lateDocuments,
  opportunityDetail,
  opportunityPage,
  rolesOfFile,
  rolesOfStep,
  statisticRegister,
  valuationPage,
  valuationSuggestionPage,
  wireInstructionPage,
  workListQuery,
} from '@pb/contracts';
import type {
  OpportunityDetail,
  RecordKind,
  RecordRef,
  ValuationRow,
  WorkKind,
  WorkPage,
} from '@pb/contracts';
import {
  FUND_COMMITMENT_DEAL_TYPE,
  caseWork,
  changeRequestWork,
  checkWork,
  closingWork,
  dealWork,
  diligenceWork,
  disclosureWork,
  documentWork,
  exceptionWork,
  fileWork,
  isLiveStage,
  lateByManager,
  lateWork,
  mentionWork,
  noticePayment,
  noticeWork,
  packageCommandRecord,
  packageWork,
  readersDay,
  rowsOfPosition,
  runWork,
  splitWork,
  statisticWork,
  suggestionWork,
  taskWork,
  valuationWork,
  valuesToPropose,
  waitsForConflict,
  wireWork,
  workList,
  workShown,
} from '@pb/workflows';
import type { WorkDesk, WorkItem } from '@pb/workflows';
import { dayOf } from '../../lib/day.js';
import definitions from '../../../../../config/definitions.json';
import { LIST_LIMIT } from '../../app/queries.js';
import { jsonResponse, problem } from '../problems.js';
import {
  CHANGE_REQUESTS_PATH,
  OPPORTUNITIES_PATH,
  VALUATIONS_PATH,
  WIRES_PATH,
  ensureOpportunities,
} from '../state.js';
import type { SimOpportunity } from '../state.js';
import { canOpen, defineSimRoute, personOf } from './common.js';
import type { SimContext, SimRequest } from './common.js';
import { committeeOf, decisionInForce, voteRoundOf } from './deal-record.js';
import { READS_BACKGROUND } from './deals.js';
import { DISCLOSURES_PATH } from './disclosures.js';
import { documentSettings } from './documents.js';
import { TOLERANCE_DAYS } from './expected.js';
import { investmentsOf, pagePath, recordsOf } from './records.js';
import type { ReaderRecords } from './records.js';
import { OPENING_PACKAGE_ID, qaOf, visibleTo } from './reportPackages.js';
import { STATISTICS_PATH } from './statistics.js';
import { sourceReviewersOn } from './suggestionDerivation.js';
import { readsComments } from './tasks.js';
import { versionsOf } from './underwriting.js';

/*
 * My work simulated in the browser, the way apps/api/src/work/work.service.ts serves it: what
 * each area's own list answers the reader as the session stands goes through the same rule
 * (controls-work.ts of @pb/workflows). So a step taken anywhere in the demo takes its line off. A
 * list that does not say since when something waits leaves that open here.
 */

type Found = WorkItem<RecordRef>;

interface At {
  req: SimRequest<unknown>;
  ctx: SimContext;
  records: ReaderRecords;
  today: string;
  /** One position alone; the whole book when null. */
  position: string | null;
}

const VALUE_DAYS: number = definitions.watchlist.missingValuationDays;
/** The demo drafts trade tickets, as the API does outside the private portal. */
const DESK: WorkDesk = { tradeTickets: true, recordPayment: rolesOfStep('record_payment') };

const key = (entity: RecordKind, id: string): RecordRef => ({ entity, id, name: '', under: null });
const keyOf = (entity: RecordKind, id: string | null): RecordRef | null =>
  id === null ? null : key(entity, id);
const position = (id: string): RecordRef => key('core.investment', id);
const dayIn = (at: string | null): string | null => (at === null ? null : dayOf(at));
const limited = (path: string): string => `/api/v1/${path}?limit=${String(LIST_LIMIT)}`;

/** Whether a record of a position belongs on the list asked for. */
const asked = ({ position: id }: At, investmentId: string | null): boolean =>
  id === null || investmentId === id;

/* ---- Capital ---- */

async function notices(at: At): Promise<(Found | null)[]> {
  const page = await at.records.ask(limited('capital-notices'), capitalNoticePage);
  if (page === null) return [];
  const held = (await investmentsOf(at.records.ask)).find(({ id }) => id === at.position);
  const ofFund = held?.commitmentId ?? null;
  return page.attention
    .filter(
      (row) => asked(at, row.investmentId) || (ofFund !== null && row.commitmentId === ofFund),
    )
    .map((row) =>
      noticeWork(
        {
          ...row,
          about:
            keyOf('core.investment', row.investmentId) ??
            keyOf('core.commitment', row.commitmentId) ??
            key('core.vehicle', row.vehicleId),
          payment: noticePayment(row, page),
        },
        DESK,
      ),
    );
}

async function wires({ records }: At): Promise<(Found | null)[]> {
  const listed = (await records.ask(WIRES_PATH, wireInstructionPage))?.items ?? [];
  return listed.map(({ counterparty, proposedBy, proposedAt, ...row }) =>
    wireWork({
      ...row,
      about: key(
        counterparty.kind === 'investment' ? 'core.investment' : 'core.sponsor_fund',
        counterparty.id,
      ),
      name: counterparty.name,
      proposedBy: proposedBy.id,
      since: dayIn(proposedAt),
    }),
  );
}

/* ---- Values ---- */

const valuesOf = async ({ records }: At): Promise<ValuationRow[]> =>
  (await records.ask(VALUATIONS_PATH, valuationPage))?.items ?? [];

async function valuations(at: At): Promise<(Found | null)[]> {
  const rows = (await valuesOf(at)).filter(
    ({ periodEnd, investmentId }) => periodEnd <= at.today && asked(at, investmentId),
  );
  return rows.map((row) =>
    valuationWork(
      {
        ...row,
        about: position(row.investmentId),
        currency:
          at.ctx.book?.investments.find(({ id }) => id === row.investmentId)?.currency ?? 'USD',
        sourceReviewers: sourceReviewersOn(
          at.ctx,
          rows
            .filter((v) => v.investmentId === row.investmentId && v.quarterEnd === row.quarterEnd)
            .map(({ id }) => id),
        ),
        since: null,
      },
      VALUE_DAYS,
    ),
  );
}

const suggestionsOf = async ({ records }: At) =>
  (await records.ask(limited('valuation-suggestions'), valuationSuggestionPage))?.items ?? [];

async function missingValues(at: At): Promise<(Found | null)[]> {
  const known = (await valuesOf(at)).filter(({ periodEnd }) => periodEnd <= at.today);
  const suggested = await suggestionsOf(at);
  const held = (await investmentsOf(at.records.ask)).filter(
    ({ id, isActive }) => isActive && asked(at, id),
  );
  return valuesToPropose(
    held.map((row) => ({
      id: row.id,
      about: position(row.id),
      dealType: row.dealType,
      entryDate: row.entryDateKnown ? row.entryDate : null,
      newest:
        known
          .filter(({ investmentId }) => investmentId === row.id)
          .map(({ periodEnd }) => periodEnd)
          .toSorted()
          .at(-1) ?? null,
      suggested: suggested
        .filter(({ investmentId }) => investmentId === row.id)
        .map(({ periodEnd }) => periodEnd),
    })),
    at.today,
    { days: VALUE_DAYS, toleranceDays: TOLERANCE_DAYS, roles: rolesOfStep('propose_value') },
  );
}

async function suggestions(at: At): Promise<(Found | null)[]> {
  return (await suggestionsOf(at))
    .filter(({ investmentId }) => asked(at, investmentId))
    .map((row) =>
      suggestionWork({
        id: row.id,
        about: position(row.investmentId),
        state: row.state,
        quarterEnd: row.periodEnd,
        value: row.suggestedValue,
        // A suggestion is in dollars alone (decision 0023).
        currency: 'USD',
        since: dayIn(row.createdAt),
        rowVersion: row.rowVersion,
      }),
    );
}

async function baseCases(at: At): Promise<(Found | null)[]> {
  return (await investmentsOf(at.records.ask))
    .filter(({ id }) => asked(at, id))
    .flatMap(({ id }) => versionsOf(at.ctx, id))
    .map((version) =>
      caseWork({
        ...version,
        about: position(version.investmentId),
        hasSource: version.source.document !== null || version.source.note !== null,
        enteredBy: version.enteredBy.id,
        since: dayIn(version.enteredAt),
      }),
    );
}

/* ---- Files and papers ---- */

async function files({ records }: At): Promise<(Found | null)[]> {
  const listed = (await records.ask(limited('intake/files'), intakeFilePage))?.items ?? [];
  return listed.map((file) =>
    fileWork<RecordRef>(
      {
        ...file,
        // A row that waits for an approver alone is a row of the book's own file: the demo takes none in.
        rows: { toAdd: file.counts.validated, forApprover: 0, toSettle: file.counts.flagged },
        since: dayIn(file.receivedAt),
      },
      rolesOfFile(file.source),
    ),
  );
}

async function runs(at: At): Promise<(Found | null)[]> {
  const listed = (await at.records.ask(limited('extraction/runs'), extractionRunPage))?.items ?? [];
  return listed
    .filter(({ investmentId }) => asked(at, investmentId))
    .map((run) =>
      runWork(
        {
          ...run,
          about:
            keyOf('core.investment', run.investmentId) ?? keyOf('doc.document', run.documentId),
          approved: run.approvedAt !== null,
          title: run.documentTitle,
          since: dayIn(run.finishedAt),
        },
        rolesOfStep('review_figures'),
      ),
    );
}

async function documents(at: At): Promise<(Found | null)[]> {
  const queue = await at.records.ask(limited('documents/review-queue'), documentPage);
  return (queue?.items ?? [])
    .filter(({ investmentId }) => asked(at, investmentId))
    .map((paper) =>
      documentWork({
        ...paper,
        about:
          keyOf('core.investment', paper.investmentId) ??
          keyOf('core.sponsor_fund', paper.sponsorFundId) ??
          keyOf('core.sponsor', paper.sponsorId),
        since: dayIn(paper.receivedAt),
      }),
    );
}

async function latePapers(at: At): Promise<(Found | null)[]> {
  const late = await at.records.ask('/api/v1/expected-documents/late', lateDocuments);
  const rows = (late?.managers ?? []).flatMap(({ items }) => items);
  const held = (await investmentsOf(at.records.ask)).find(({ id }) => id === at.position);
  const about =
    at.position === null
      ? rows
      : rowsOfPosition(rows, {
          investmentId: at.position,
          fundId: held?.dealType === FUND_COMMITMENT_DEAL_TYPE ? held.sponsorFundId : null,
        });
  return lateByManager(about).map(({ sponsorId, items }) =>
    lateWork(
      { about: key('core.sponsor', sponsorId), items },
      documentSettings().askAgainAfterDays,
      rolesOfStep('ask_manager'),
    ),
  );
}

async function exceptions(at: At): Promise<(Found | null)[]> {
  const listed = (await at.records.ask(limited('data-exceptions'), dataExceptionPage))?.items ?? [];
  return listed
    .filter(({ context }) => asked(at, context.investmentId))
    .map(({ entity, entityId, context, ...one }) => {
      const paper =
        entity === 'doc.document'
          ? entityId
          : (at.ctx.state.runs.get(entityId ?? '')?.documentId ?? null);
      return exceptionWork({
        ...one,
        about: keyOf('core.investment', context.investmentId) ?? keyOf('doc.document', paper),
        fileName: context.intakeFileName,
        since: dayIn(one.createdAt),
      });
    });
}

/* ---- Deals ---- */

async function changeRequests(at: At): Promise<(Found | null)[]> {
  const listed = (await at.records.ask(CHANGE_REQUESTS_PATH, changeRequestPage))?.items ?? [];
  return listed
    .filter(({ investmentId }) => asked(at, investmentId))
    .map((request) =>
      changeRequestWork({
        ...request,
        about: position(request.investmentId),
        since: dayIn(request.createdAt),
      }),
    );
}

/** A deal as its own page shows it, the tasks and the closing with it, and as the session keeps it. */
interface Deal {
  page: OpportunityDetail;
  sim: SimOpportunity;
}

async function dealsOf(at: At): Promise<Deal[]> {
  const listed = (await at.records.ask(OPPORTUNITIES_PATH, opportunityPage))?.items ?? [];
  const kept = ensureOpportunities(at.ctx.state, at.ctx.recordings);
  const found = await Promise.all(
    listed
      .filter(({ investmentId }) => asked(at, investmentId))
      .map(async ({ id }): Promise<Deal[]> => {
        const page = await at.records.ask(pagePath('opportunities', id), opportunityDetail);
        const sim = kept.get(id);
        return page === null || sim === undefined ? [] : [{ page, sim }];
      }),
  );
  return found.flat();
}

/** The live deals: what each is due next, and what the tables of its stage ask before it goes on. */
async function deals(at: At): Promise<(Found | null)[]> {
  const { ctx, req, today } = at;
  const members = new Map(committeeOf(ctx, req.credential).members.map((m) => [m.id, m]));
  return (await dealsOf(at)).flatMap(({ page, sim }): (Found | null)[] => {
    if (!isLiveStage(page.stage)) return [];
    const about = key('deal.opportunity', page.id);
    const round = voteRoundOf(ctx, req.credential, sim);
    const said = decisionInForce(sim)?.decision ?? null;
    const steps = dealWork(
      {
        ...page,
        about,
        closeDate: page.closing?.closeDate ?? null,
        lead: page.owner,
        conflict: waitsForConflict(page.stage) ? page.gates.conflict : null,
        committee:
          page.stage !== 'IC'
            ? null
            : {
                votes:
                  round === null
                    ? null
                    : {
                        waiting: round.tally.waiting.flatMap((id) => members.get(id) ?? []),
                        carries: round.tally.carries !== null,
                      },
                decision: said === 'approved' || said === 'declined' ? said : null,
              },
        confirmedClose: page.closing?.state === 'OpsConfirmed' ? page.closing.closeDate : null,
      },
      today,
    );
    const shares = sim.said.splits.map((split) =>
      splitWork({
        ...split,
        about,
        currency: page.currency,
        preparedBy: split.preparedBy.id,
        answerBy: page.answerBy,
        since: dayOf(split.preparedAt),
      }),
    );
    return [...steps, ...shares];
  });
}

async function closings(at: At): Promise<(Found | null)[]> {
  const roles = {
    papers: rolesOfStep('receive_paper'),
    allocations: rolesOfStep('settle_allocations'),
  };
  const lines: Found[] = [];
  for (const { page: deal } of await dealsOf(at)) {
    if (deal.closing?.state !== 'Open') continue;
    const closing = await at.records.ask(pagePath('closings', deal.closing.id), closingDetail);
    if (closing === null) continue;
    lines.push(
      ...closingWork(
        {
          ...closing,
          about: key('deal.opportunity', deal.id),
          dealStage: deal.stage,
          tiedOut: closing.allocationTieOut.tiedOut,
          since: null,
        },
        roles,
      ),
    );
  }
  return lines;
}

const diligence = async (at: At): Promise<(Found | null)[]> => {
  const readsChecks = at.req.actor.roles.some((role) => READS_BACKGROUND.includes(role));
  return (await dealsOf(at)).flatMap(({ page, sim }) =>
    page.diligenceTasks
      .filter(({ status }) => status === 'open')
      .map((task) => {
        const of = {
          ...task,
          about: key('deal.opportunity', page.id),
          dealStage: page.stage,
          since: null,
        };
        if (!task.isBackgroundCheck) return diligenceWork(of);
        const check = sim.said.background.find(({ id }) => id === task.id);
        return check === undefined || !readsChecks
          ? null
          : checkWork({
              ...of,
              state: check.state,
              requestedBy: check.requestedBy.id,
              answerBy: page.answerBy,
            });
      }),
  );
};

/* ---- Reports to clients ---- */

/** The package the reporting area opens on is released as it is made: it waits for nobody. */
const packages = ({ ctx, req }: At): (Found | null)[] =>
  [...ctx.state.reportPackages.values()]
    .filter((sim) => sim.id !== OPENING_PACKAGE_ID && visibleTo(ctx, req, sim))
    .map((sim) => {
      const record = packageCommandRecord({
        preparedBy: sim.preparedBy.id,
        changeLog: sim.changeLog.map((entry) =>
          isPackageRun(entry)
            ? { by: entry.by.id }
            : { by: entry.by.id, elementId: entry.elementId },
        ),
        submittedBy: sim.submittedBy,
      });
      const { failed, overridden } = qaOf(sim);
      return packageWork(
        {
          id: sim.id,
          about: key('core.client', sim.client.id),
          state: sim.state,
          periodEnd: sim.periodEnd,
          version: sim.version,
          failed: failed - overridden,
          preparers: [sim.preparedBy.id, ...record.generatedBy, ...record.overriddenBy],
          submittedBy: sim.submittedBy,
          since: null,
          rowVersion: sim.rowVersion,
        },
        definitions.reporting.clientReportDueDays,
      );
    });

async function disclosures({ records }: At): Promise<(Found | null)[]> {
  const library = await records.ask(DISCLOSURES_PATH, disclosureLibrary);
  return (library?.codes ?? []).flatMap(({ versions }) =>
    versions.map((version) =>
      disclosureWork<RecordRef>({
        ...version,
        writtenBy: version.writtenBy?.id ?? null,
        since: null,
      }),
    ),
  );
}

async function statistics({ records, today }: At): Promise<(Found | null)[]> {
  const register = await records.ask(STATISTICS_PATH, statisticRegister);
  return (register?.statistics ?? []).map((statistic) =>
    statisticWork<RecordRef>(
      {
        ...statistic,
        proposedBy: statistic.proposedBy.id,
        since: dayIn(statistic.proposedAt),
      },
      today,
    ),
  );
}

/* ---- What people give each other ---- */

async function tasks(at: At): Promise<(Found | null)[]> {
  const lines: (Found | null)[] = [];
  for (const { about, ...task } of at.ctx.state.tasks.values()) {
    const record = about === null ? null : await at.records.ref(about);
    if (about !== null && record === null) continue;
    if (at.position !== null && record?.id !== at.position && record?.under?.id !== at.position)
      continue;
    lines.push(taskWork({ ...task, about: record }));
  }
  return lines;
}

/** The comments that name the reader and that they have not opened yet. */
const mentions = ({ ctx, req }: At): (Found | null)[] => {
  const reader = personOf(req.actor);
  return ctx.state.comments
    .filter(
      ({ names, openedBy, about }) =>
        names.some(({ id }) => id === reader.id) &&
        !openedBy.has(reader.id) &&
        readsComments(about.entity, req.actor.roles),
    )
    .map(({ id, about, body, by, at }) =>
      mentionWork({
        id,
        about: key(about.entity, about.id),
        body,
        by,
        on: dayOf(at),
        reader,
      }),
    );
};

/* ---- The list ---- */

interface Source {
  kinds: readonly WorkKind[];
  /** Lines of one position; one that is never about a position has none. */
  ofPosition: boolean;
  read: (at: At) => (Found | null)[] | Promise<(Found | null)[]>;
}

/**
 * The sources of the API's list (apps/api/src/work/sources.ts), each from the area's own page. The
 * next steps of notes are not among them: the demo keeps no notes (pages/notes/api.ts).
 */
export const WORK_SOURCES: readonly Source[] = [
  { kinds: ['notice'], ofPosition: true, read: notices },
  { kinds: ['wire'], ofPosition: false, read: wires },
  { kinds: ['valuation'], ofPosition: true, read: valuations },
  { kinds: ['value_to_propose'], ofPosition: true, read: missingValues },
  { kinds: ['suggestion'], ofPosition: true, read: suggestions },
  { kinds: ['base_case'], ofPosition: true, read: baseCases },
  { kinds: ['file'], ofPosition: false, read: files },
  { kinds: ['extraction'], ofPosition: true, read: runs },
  { kinds: ['document'], ofPosition: true, read: documents },
  { kinds: ['late_documents'], ofPosition: true, read: latePapers },
  { kinds: ['exception'], ofPosition: true, read: exceptions },
  { kinds: ['change_request'], ofPosition: true, read: changeRequests },
  { kinds: ['deal'], ofPosition: false, read: deals },
  { kinds: ['closing'], ofPosition: true, read: closings },
  { kinds: ['diligence'], ofPosition: true, read: diligence },
  { kinds: ['package'], ofPosition: false, read: packages },
  { kinds: ['disclosure'], ofPosition: false, read: disclosures },
  { kinds: ['statistic'], ofPosition: false, read: statistics },
  { kinds: ['question', 'task'], ofPosition: true, read: tasks },
  { kinds: ['mention'], ofPosition: false, read: mentions },
];

/** The lines with their records named; one about a record the reader does not read is left out. */
async function named(records: ReaderRecords, found: readonly Found[]): Promise<Found[]> {
  const out: Found[] = [];
  for (const item of found) {
    const about = item.about === null ? null : await records.ref(item.about);
    if (item.about === null || about !== null) out.push({ ...item, about });
  }
  return out;
}

/** GET /api/v1/work: everything that waits, as the session stands, for the reader or for everyone. */
export const workRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/work',
  what: 'query',
  body: null,
  query: workListQuery,
  handle: async (req, ctx) => {
    const { who, kind, investmentId, on } = req.query;
    const today = readersDay(on, ctx.recordings.asOf);
    const at: At = {
      req,
      ctx,
      records: recordsOf(ctx, req.credential),
      today,
      position: investmentId ?? null,
    };
    if (at.position !== null && !canOpen(ctx, req.credential, at.position))
      return problem(404, 'not-found', 'Record not found', {
        instance: req.url.pathname,
        simulated: true,
      });
    const { roles, userId, displayName } = req.actor;
    const hidden = hiddenWork(roles);
    const found: Found[] = [];
    for (const { kinds, ofPosition, read } of WORK_SOURCES) {
      if (kinds.some((one) => hidden.includes(one))) continue;
      if (at.position !== null && !ofPosition) continue;
      for (const item of await read(at)) if (item !== null) found.push(item);
    }
    // The recorded lists name whoever prepared a value by name alone.
    const reader = { is: [userId, displayName], roles };
    const list = workList(await named(at.records, found), reader, today);
    const body: WorkPage = {
      asOf: today,
      ...workShown(list, { who, kind }, WORK_LINES_MAX),
      counts: list.counts,
      kinds: list.kinds,
      hidden,
    };
    return jsonResponse(200, body, { simulated: true });
  },
});
