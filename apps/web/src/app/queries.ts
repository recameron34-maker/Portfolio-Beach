import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import {
  analyticsSummary,
  auditChoices,
  auditPage,
  capitalLeftDetail,
  capitalLeftList,
  capitalNoticeDetail,
  capitalNoticePage,
  clientList,
  commitmentList,
  companyDetail,
  companyList,
  dataDictionary,
  dataHealth,
  DECK_MEDIA_TYPE,
  DOCUMENT_MEDIA_TYPE,
  documentDetail,
  documentPage,
  documentPages,
  expectedDocumentPage,
  lateDocuments,
  extractionBatchPage,
  extractionRunDetail,
  extractionRunPage,
  featureFlagList,
  healthReady,
  intakeExportList,
  intakeFileDetail,
  intakeFilePage,
  investmentDetail,
  investmentPage,
  investmentPerformance,
  keptViews,
  limitList,
  missingData,
  mockUserList,
  monitoringBoard,
  pacingView,
  partsSoldView,
  PDF_MEDIA_TYPE,
  principal,
  problemDetails,
  realizationOutlookDetail,
  reportFileBytes,
  searchAnswer,
  sponsorContactList,
  sponsorDetail,
  sponsorInteractionPage,
  sponsorPage,
  taxonomy,
  UNKNOWN_MEDIA_TYPE,
  valuationPage,
  vehicleDetail,
  vehicleList,
  wallList,
  watchlist,
  weeklyReport,
  WORKBOOK_MEDIA_TYPE,
} from '@pb/contracts';
import type {
  AuditFilters,
  DocumentReviewStatus,
  ExpectedDocumentStatus,
  InvestmentPage,
  ProblemDetails,
  ReportFile,
  ReportPackageFile,
} from '@pb/contracts';
import { api, ApiError, withFilters } from '../api/client.js';
import { everyRow } from '../lib/pages.js';
import type { ListPage } from '../lib/pages.js';
import { retryUnlessUnavailable } from '../lib/unavailable.js';
import { getCredential } from './session.js';

export const meQuery = queryOptions({
  queryKey: ['me'],
  queryFn: () => api('/api/v1/auth/me', principal),
  retry: false,
  staleTime: 60_000,
});
export const mockUsersQuery = queryOptions({
  queryKey: ['mock-users'],
  queryFn: () => api('/api/v1/auth/mock-users', mockUserList),
  staleTime: Infinity,
});
/**
 * The vehicles a search finds: every word by how it begins, as the API matches them. The list
 * without words is the one other pages read too, so its key stays the same.
 */
export const vehiclesFoundQuery = (q: string) =>
  queryOptions({
    queryKey: q === '' ? ['vehicles'] : ['vehicles', { q }],
    queryFn: () => api(withFilters('/api/v1/vehicles', { q }), vehicleList),
  });
export const vehiclesQuery = vehiclesFoundQuery('');
export const flagsQuery = queryOptions({
  queryKey: ['flags'],
  queryFn: () => api('/api/v1/flags', featureFlagList),
});
export const dataHealthQuery = queryOptions({
  queryKey: ['data-health'],
  queryFn: () => api('/api/v1/data-health', dataHealth),
});
export const dataDictionaryQuery = queryOptions({
  queryKey: ['data-dictionary'],
  queryFn: () => api('/api/v1/data-dictionary', dataDictionary),
});

export interface InvestmentFilters {
  dealType?: string | undefined;
  active?: 'true' | 'false' | undefined;
  q?: string | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
}

export const investmentsPage = ({
  limit = 100,
  ...narrowed
}: InvestmentFilters): Promise<InvestmentPage> =>
  api(withFilters('/api/v1/investments', { limit: String(limit), ...narrowed }), investmentPage);

export function investmentsQuery(filters: InvestmentFilters) {
  return queryOptions({
    queryKey: ['investments', filters],
    queryFn: () => investmentsPage(filters),
  });
}

/**
 * A list read to its end, as one page that holds all of it (docs/17 section 3: one page of a list
 * is not the whole of it). For whatever counts, draws or offers its items.
 */
export async function wholeList<P extends ListPage<unknown>>(
  ask: (cursor?: string) => Promise<P>,
): Promise<Omit<P, 'items' | 'nextCursor'> & { items: P['items'][number][]; nextCursor: null }> {
  const first = await ask();
  return { ...first, items: await everyRow<P['items'][number]>([first], ask), nextCursor: null };
}

/** Every investment the filters name. */
export function everyInvestmentQuery(filters: Omit<InvestmentFilters, 'cursor'>) {
  return queryOptions({
    queryKey: ['investments', 'every-page', filters],
    queryFn: ({ client }) =>
      wholeList((cursor) =>
        client.fetchQuery(
          investmentsQuery(cursor === undefined ? filters : { ...filters, cursor }),
        ),
      ),
    retry: retryUnlessUnavailable,
  });
}

export function investmentQuery(id: string) {
  return queryOptions({
    queryKey: ['investment', id],
    queryFn: () => api(`/api/v1/investments/${encodeURIComponent(id)}`, investmentDetail),
    retry: false,
  });
}

/* Every query below sends a fixed, sorted set of parameters; scripts/preview-plan.mjs records exactly these keys. */

export const LIST_LIMIT = 200;

/**
 * The API writes an audit row for every read of a position's performance, a sponsor and a vehicle
 * (SEC-11.1), and the deal tabs ask for them again on each tab visit. They stay fresh for a minute,
 * so a tab switch within it reads the cache instead of writing another audit row.
 */
const AUDITED_READ_STALE_MS = 60_000;

export function investmentPerformanceQuery(id: string) {
  return queryOptions({
    queryKey: ['investment-performance', id],
    queryFn: () =>
      api(`/api/v1/investments/${encodeURIComponent(id)}/performance`, investmentPerformance),
    retry: false,
    staleTime: AUDITED_READ_STALE_MS,
  });
}

/**
 * What each position, commitment and client share still lacks (docs/04 M1): the whole book, which
 * the page about it, Home and the page of one position read alike.
 */
export const missingQuery = queryOptions({
  queryKey: ['missing'],
  queryFn: () => api('/api/v1/data/missing', missingData),
  staleTime: AUDITED_READ_STALE_MS,
});

export const analyticsQuery = queryOptions({
  queryKey: ['analytics-summary'],
  queryFn: () => api('/api/v1/analytics/summary', analyticsSummary),
});
/** The parts that were sold of what is still held, and what they come to together. */
export const partsSoldQuery = queryOptions({
  queryKey: ['parts-sold'],
  queryFn: () => api('/api/v1/analytics/parts-sold', partsSoldView),
});
export const watchlistQuery = queryOptions({
  queryKey: ['watchlist'],
  queryFn: () => api('/api/v1/monitoring/watchlist', watchlist),
});
export const weeklyReportQuery = queryOptions({
  queryKey: ['weekly-report'],
  queryFn: () => api('/api/v1/reports/weekly', weeklyReport),
});
/** Pacing and exposure targets (M17): commitments by vintage beside each plan, shares of held NAV beside their ranges. */
export const pacingQuery = queryOptions({
  queryKey: ['pacing'],
  queryFn: () => api('/api/v1/analytics/pacing', pacingView),
});

export const commitmentsQuery = queryOptions({
  queryKey: ['commitments'],
  queryFn: () => api('/api/v1/commitments', commitmentList),
});
/** The clients a search finds. */
export const clientsFoundQuery = (q: string) =>
  queryOptions({
    queryKey: q === '' ? ['clients'] : ['clients', { q }],
    queryFn: () => api(withFilters('/api/v1/clients', { q }), clientList),
  });
export const clientsQuery = clientsFoundQuery('');
/** Every sponsor a search finds. */
export const sponsorsFoundQuery = (q: string) =>
  queryOptions({
    queryKey: q === '' ? ['sponsors'] : ['sponsors', { q }],
    queryFn: () =>
      wholeList((cursor) =>
        api(withFilters('/api/v1/sponsors', { limit: String(LIST_LIMIT), q, cursor }), sponsorPage),
      ),
  });
/** Every sponsor there is: the lists and forms that offer them offer all of them. */
export const sponsorsQuery = sponsorsFoundQuery('');
export function sponsorQuery(id: string) {
  return queryOptions({
    queryKey: ['sponsor', id],
    queryFn: () => api(`/api/v1/sponsors/${encodeURIComponent(id)}`, sponsorDetail),
    retry: false,
    staleTime: AUDITED_READ_STALE_MS,
  });
}
/** The contacts of a sponsor (docs/04 M6); a role that reads no personal data is answered 403. */
export function sponsorContactsQuery(id: string) {
  return queryOptions({
    queryKey: ['sponsor', id, 'contacts'],
    queryFn: () => api(`/api/v1/sponsors/${encodeURIComponent(id)}/contacts`, sponsorContactList),
    retry: false,
  });
}
/** What a list of interactions is of, by the path the API serves it under. */
export const INTERACTIONS_OF = {
  sponsor: 'sponsors',
  deal: 'opportunities',
  position: 'investments',
} as const;
export type InteractionsOf = keyof typeof INTERACTIONS_OF;

/**
 * The newest interactions of a sponsor, a deal or a position, one page of LIST_LIMIT (docs/04 M6),
 * and who a next step about it can be given to. The roles that read the contacts read it.
 */
export function interactionsQuery(kind: InteractionsOf, id: string) {
  return queryOptions({
    queryKey: ['interactions', kind, id],
    queryFn: () =>
      api(
        `/api/v1/${INTERACTIONS_OF[kind]}/${encodeURIComponent(id)}/interactions?limit=${LIST_LIMIT}`,
        sponsorInteractionPage,
      ),
    retry: false,
  });
}
export function vehicleQuery(id: string) {
  return queryOptions({
    queryKey: ['vehicle', id],
    queryFn: () => api(`/api/v1/vehicles/${encodeURIComponent(id)}`, vehicleDetail),
    retry: false,
    staleTime: AUDITED_READ_STALE_MS,
  });
}

/**
 * What each vehicle has left to invest (docs/08 rule 27.4), and one vehicle with what it is worked
 * out from. Both rest on what every client committed: a page asks for them only for a role that
 * reads every client, and the API answers 403 to any other.
 */
export const capitalLeftQuery = queryOptions({
  queryKey: ['capital-left'],
  queryFn: () => api('/api/v1/capital-left', capitalLeftList),
  retry: false,
  staleTime: AUDITED_READ_STALE_MS,
});
export function vehicleCapitalLeftQuery(id: string) {
  return queryOptions({
    queryKey: ['capital-left', id],
    queryFn: () => api(`/api/v1/capital-left/${encodeURIComponent(id)}`, capitalLeftDetail),
    retry: false,
    staleTime: AUDITED_READ_STALE_MS,
  });
}

/**
 * Where the limits stand (docs/08 rule 27.5): all the reader may know of, or those of one vehicle
 * or one client. Each says what was committed, so the API answers those of a vehicle to nobody who
 * does not read every client, and tells such a reader of none.
 */
export function limitsQuery(of: { vehicleId?: string; clientId?: string } = {}) {
  return queryOptions({
    queryKey: ['limits', of],
    queryFn: () => api(withFilters('/api/v1/limits', of), limitList),
    retry: false,
    staleTime: AUDITED_READ_STALE_MS,
  });
}

/** Every company our vehicles or the funds they are in hold, or our vehicles have held. */
export const companiesQuery = queryOptions({
  queryKey: ['companies'],
  queryFn: () => api('/api/v1/companies', companyList),
});
export function companyQuery(id: string) {
  return queryOptions({
    queryKey: ['company', id],
    queryFn: () => api(`/api/v1/companies/${encodeURIComponent(id)}`, companyDetail),
    retry: false,
    staleTime: AUDITED_READ_STALE_MS,
  });
}

export interface ValuationFilters {
  periodEnd?: string | undefined;
  state?: string | undefined;
  investmentId?: string | undefined;
  vehicleId?: string | undefined;
}
/** A page of the valuation versions, newest period first. */
export const valuationsPage = (
  { periodEnd, state, investmentId, vehicleId }: ValuationFilters,
  cursor?: string,
) =>
  api(
    withFilters('/api/v1/valuations', {
      limit: String(LIST_LIMIT),
      periodEnd,
      state,
      investmentId,
      vehicleId,
      cursor,
    }),
    valuationPage,
  );
export function valuationsQuery(filters: ValuationFilters = {}) {
  return queryOptions({
    queryKey: ['valuations', filters],
    queryFn: () => valuationsPage(filters),
    retry: retryUnlessUnavailable,
  });
}
/** Every version of one quarter: what counts a quarter, or says what it lacks, reads all of it. */
export function quarterValuationsQuery(quarterEnd: string) {
  return queryOptions({
    queryKey: ['valuations', 'quarter', quarterEnd],
    queryFn: () => wholeList((cursor) => valuationsPage({ periodEnd: quarterEnd }, cursor)),
    retry: retryUnlessUnavailable,
  });
}

export interface CapitalNoticeFilters {
  q?: string | undefined;
  state?: string | undefined;
  vehicleId?: string | undefined;
  investmentId?: string | undefined;
  noticeType?: string | undefined;
}
/** A page of the capital notices, the soonest due first. */
export const capitalNoticesPage = (
  { q, state, vehicleId, investmentId, noticeType }: CapitalNoticeFilters,
  cursor?: string,
) =>
  api(
    withFilters('/api/v1/capital-notices', {
      limit: String(LIST_LIMIT),
      q,
      state,
      vehicleId,
      investmentId,
      noticeType,
      cursor,
    }),
    capitalNoticePage,
  );
export function capitalNoticesQuery(filters: CapitalNoticeFilters = {}) {
  return queryOptions({
    queryKey: ['capital-notices', filters],
    queryFn: () => capitalNoticesPage(filters),
    retry: retryUnlessUnavailable,
  });
}
export function capitalNoticeQuery(id: string) {
  return queryOptions({
    queryKey: ['capital-notice', id],
    queryFn: () => api(`/api/v1/capital-notices/${encodeURIComponent(id)}`, capitalNoticeDetail),
    retry: retryUnlessUnavailable,
  });
}

/** A part of the audit trail: what it is narrowed by, and the event it ends before or begins after. */
export type AuditPart = AuditFilters & { cursor?: string | undefined; newer?: string | undefined };
/** A page of it, newest first (GET /audit/events). */
export const auditQuery = (part: AuditPart = {}) =>
  queryOptions({
    queryKey: ['audit', 'events', part],
    queryFn: () => api(withFilters('/api/v1/audit/events', { limit: '100', ...part }), auditPage),
    retry: false,
  });
/** The people and the actions on it, for the choices over it. */
export const auditChoicesQuery = queryOptions({
  queryKey: ['audit', 'choices'],
  queryFn: () => api('/api/v1/audit/choices', auditChoices),
  retry: false,
});
/** The views that are kept of every page, the reader's own and the team's (decision 0041, D31). */
export const viewsQuery = queryOptions({
  queryKey: ['views'],
  queryFn: () => api('/api/v1/views', keptViews),
  retry: false,
  // What a colleague shares is here a minute later, on the next page.
  staleTime: 60_000,
});
/** The search of the shell: every list asked for the words at once (decision 0041, D31). */
export function searchQuery(q: string) {
  return queryOptions({
    queryKey: ['search', q],
    queryFn: () => api(`/api/v1/search?q=${encodeURIComponent(q)}`, searchAnswer),
    retry: false,
  });
}
export const taxonomyQuery = queryOptions({
  queryKey: ['taxonomy'],
  queryFn: () => api('/api/v1/taxonomy', taxonomy),
  staleTime: Infinity,
});
export const wallsQuery = queryOptions({
  queryKey: ['walls'],
  queryFn: () => api('/api/v1/walls', wallList),
});
/* Intake (docs/04 M2, SEC-9.1): the files staged from the accounting system and their rows. */
export const intakeFilesPage = (cursor?: string) =>
  api(withFilters('/api/v1/intake/files', { limit: String(LIST_LIMIT), cursor }), intakeFilePage);
export const intakeFilesQuery = queryOptions({
  queryKey: ['intake-files'],
  queryFn: () => intakeFilesPage(),
  retry: retryUnlessUnavailable,
});
export function intakeFileQuery(id: string) {
  return queryOptions({
    queryKey: ['intake-file', id],
    queryFn: () => api(`/api/v1/intake/files/${encodeURIComponent(id)}`, intakeFileDetail),
    retry: retryUnlessUnavailable,
  });
}
/** Exports waiting in the drop folder the accounting adapter watches; operations only. */
export const intakeExportsQuery = queryOptions({
  queryKey: ['intake-exports'],
  queryFn: () => api('/api/v1/intake/accounting/exports', intakeExportList),
  retry: retryUnlessUnavailable,
});
/* Monitoring board (docs/04 M9, decision 0012): per active investment, the expected report, the run and the approval. */
export interface MonitoringBoardFilters {
  /** A quarter end; the API answers the latest quarter end on or before the as-of day when absent. */
  periodEnd?: string | undefined;
  /** The day statuses are judged on; the API's clock today when absent. */
  asOf?: string | undefined;
}

/** The query string of a board read, parameters sorted so the preview records one shape per filter set. */
function monitoringQueryString(filters: MonitoringBoardFilters): string {
  const params = new URLSearchParams();
  if (filters.asOf) params.set('asOf', filters.asOf);
  if (filters.periodEnd) params.set('periodEnd', filters.periodEnd);
  const text = params.toString();
  return text === '' ? '' : `?${text}`;
}

export function monitoringBoardQuery(filters: MonitoringBoardFilters = {}) {
  return queryOptions({
    queryKey: ['monitoring-board', filters],
    queryFn: () =>
      api(`/api/v1/monitoring/board${monitoringQueryString(filters)}`, monitoringBoard),
    retry: retryUnlessUnavailable,
  });
}

/**
 * A read of the API whose body is not JSON (the board's CSV, a kept file), so it bypasses the
 * typed client. The credential travels in the header exactly as every other call (SEC-4.5),
 * which is why a page fetches the body and offers it as a download instead of linking the URL.
 * A failure is the API's problem, as an ApiError, so the page words it the way it words every
 * other refusal.
 */
async function fetchRaw(path: string, accept: string): Promise<Response> {
  const headers = new Headers({ accept });
  const credential = getCredential();
  if (credential !== null) headers.set('authorization', `Bearer ${credential}`);
  const res = await fetch(path, { headers });
  if (!res.ok) {
    let problem: ProblemDetails;
    try {
      problem = problemDetails.parse(await res.json());
    } catch {
      problem = {
        type: 'about:blank',
        title: res.statusText || 'Request failed',
        status: res.status,
        request_id: res.headers.get('x-request-id') ?? 'unknown',
      };
    }
    throw new ApiError(problem);
  }
  return res;
}

/** The bytes of a file of a package, from its route: the kept file's, or the review route under it. */
async function packageFileBytes(
  id: string,
  file: Pick<ReportPackageFile, 'code' | 'format' | 'vehicleRef'>,
  review: boolean,
): Promise<Uint8Array> {
  // The query of the contract (reportPackageFileQuery): the vehicle, for a file of one.
  const query =
    file.vehicleRef === null
      ? ''
      : `?${new URLSearchParams({ vehicle: file.vehicleRef }).toString()}`;
  const res = await fetchRaw(
    `/api/v1/report-packages/${encodeURIComponent(id)}/files/${encodeURIComponent(file.code)}${review ? '/review' : ''}${query}`,
    file.format === 'docx'
      ? DOCUMENT_MEDIA_TYPE
      : file.format === 'pptx'
        ? DECK_MEDIA_TYPE
        : WORKBOOK_MEDIA_TYPE,
  );
  return reportFileBytes.parse(new Uint8Array(await res.arrayBuffer()));
}

/**
 * GET /api/v1/report-packages/{id}/files/{code}: the kept file of a package's approval, as the
 * bytes it was made of (decision 0031, D11). A file of one vehicle is asked for with the
 * vehicle's place in the query. 404 for a package, a file or a position that is not the
 * reader's.
 */
export function fetchPackageFile(
  id: string,
  file: Pick<ReportPackageFile, 'code' | 'format' | 'vehicleRef'>,
): Promise<Uint8Array> {
  return packageFileBytes(id, file, false);
}

/**
 * GET /api/v1/report-packages/{id}/files/{code}/review: a review copy of a file the package will
 * have at approval, rendered now from its content and never kept (decision 0031, D19). The same
 * query and 404 as the kept file's route; 422 outside QA passed and In review.
 */
export function fetchPackageReviewCopy(
  id: string,
  file: Pick<ReportPackageFile, 'code' | 'format' | 'vehicleRef'>,
): Promise<Uint8Array> {
  return packageFileBytes(id, file, true);
}

/**
 * GET /api/v1/reports/weekly/issues/{id}/files/{format}: the kept file of a weekly issue, as the
 * bytes it was made of (decision 0031, D29). 404 for an issue, a format or a position that is
 * not the reader's.
 */
export async function fetchWeeklyIssueFile(
  id: string,
  format: ReportFile['format'],
): Promise<Uint8Array> {
  const res = await fetchRaw(
    `/api/v1/reports/weekly/issues/${encodeURIComponent(id)}/files/${encodeURIComponent(format)}`,
    format === 'pdf' ? PDF_MEDIA_TYPE : WORKBOOK_MEDIA_TYPE,
  );
  return reportFileBytes.parse(new Uint8Array(await res.arrayBuffer()));
}

/**
 * GET /api/v1/documents/{id}/file: a document as it was kept, byte for byte, and the kind of file
 * the API says it is. 404 for a document that is not the reader's; 503 when the place it is kept
 * in does not answer.
 */
export async function fetchDocumentFile(
  id: string,
): Promise<{ bytes: Uint8Array; mediaType: string }> {
  const res = await fetchRaw(`/api/v1/documents/${encodeURIComponent(id)}/file`, '*/*');
  return {
    bytes: reportFileBytes.parse(new Uint8Array(await res.arrayBuffer())),
    mediaType: res.headers.get('content-type') ?? UNKNOWN_MEDIA_TYPE,
  };
}

/** The same as a file of this tab, for the paper beside its figures. */
export const fetchDocumentPaper = async (id: string): Promise<Blob> =>
  new Blob([(await fetchDocumentFile(id)).bytes as BlobPart]);

/* Phase 2 (docs/04 M3, M9): the documents of one position and its realization outlook. */

/** What a document is kept with: a position, or a deal that may become one. */
export type DocumentHome = { investmentId: string } | { opportunityId: string };

/**
 * The documents of a position, those of the deal it came from among them, of a deal, or of a
 * company in every position and deal, newest first (SEC-8.5: only what the caller may see).
 */
export function documentsOfQuery(home: DocumentHome | { companyId: string }) {
  return queryOptions({
    // Not the key of documentsQuery, whose list is kept page by page (query-keys.test.ts).
    queryKey: ['documents', 'of', home],
    queryFn: () => documentsPage(home),
    retry: retryUnlessUnavailable,
  });
}
/** The realization outlook of one position, or the API's default when nobody has set one. */
export function realizationOutlookQuery(investmentId: string) {
  return queryOptions({
    queryKey: ['realization-outlook', investmentId],
    queryFn: () =>
      api(
        `/api/v1/monitoring/outlook/${encodeURIComponent(investmentId)}`,
        realizationOutlookDetail,
      ),
    retry: false,
  });
}
export const healthReadyQuery = queryOptions({
  queryKey: ['health-ready'],
  queryFn: () => api('/health/ready', healthReady),
  retry: false,
});

/* Documents (docs/04 M3, decision 0012): the hub, one document, its pages, the review queue and the expected-document tracker. */

export interface DocumentFilters {
  /** Words of the title, the file name and the text's beginning, each by how it begins. */
  q?: string | undefined;
  docType?: string | undefined;
  reviewStatus?: DocumentReviewStatus | undefined;
  investmentId?: string | undefined;
  opportunityId?: string | undefined;
  /** Those of every position and deal of a company. */
  companyId?: string | undefined;
  sponsorFundId?: string | undefined;
  periodEnd?: string | undefined;
}

/** A page of the documents, newest first (GET /documents); only what the caller may see (SEC-8.5). */
export const documentsPage = (
  {
    q,
    docType,
    reviewStatus,
    investmentId,
    opportunityId,
    companyId,
    sponsorFundId,
    periodEnd,
  }: DocumentFilters,
  cursor?: string,
) =>
  api(
    withFilters('/api/v1/documents', {
      limit: String(LIST_LIMIT),
      q,
      docType,
      reviewStatus,
      investmentId,
      opportunityId,
      companyId,
      sponsorFundId,
      periodEnd,
      cursor,
    }),
    documentPage,
  );

/**
 * Documents newest first (indexedAt, id), a page at a time on the API's cursor. An infinite query,
 * so the hub's "Load more" appends the next page; a tab that wants one page reads pages[0].
 */
export function documentsQuery(filters: DocumentFilters = {}) {
  return infiniteQueryOptions({
    queryKey: ['documents', filters],
    queryFn: ({ pageParam }) => documentsPage(filters, pageParam ?? undefined),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    retry: retryUnlessUnavailable,
  });
}

/* Extraction (docs/04 M4, docs/18 section 7, SEC-9.1): batches of runs, the runs, and one run's review. */

/** Batches newest first; the first page only (the page says when more exist). */
export const extractionBatchesPage = (cursor?: string) =>
  api(
    withFilters('/api/v1/extraction/batches', { limit: String(LIST_LIMIT), cursor }),
    extractionBatchPage,
  );
export const extractionBatchesQuery = queryOptions({
  queryKey: ['extraction-batches'],
  queryFn: () => extractionBatchesPage(),
  retry: retryUnlessUnavailable,
});

export interface ExtractionRunFilters {
  state?: string | undefined;
  documentId?: string | undefined;
  investmentId?: string | undefined;
  batchId?: string | undefined;
}

/** Runs newest first, a page at a time on the API's cursor (GET /extraction/runs). */
export const extractionRunsPage = (
  { state, documentId, investmentId, batchId }: ExtractionRunFilters,
  cursor?: string,
) =>
  api(
    withFilters('/api/v1/extraction/runs', {
      limit: String(LIST_LIMIT),
      state,
      documentId,
      investmentId,
      batchId,
      cursor,
    }),
    extractionRunPage,
  );
export function extractionRunsQuery(filters: ExtractionRunFilters = {}) {
  return infiniteQueryOptions({
    queryKey: ['extraction-runs', filters],
    queryFn: ({ pageParam }) => extractionRunsPage(filters, pageParam ?? undefined),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    retry: retryUnlessUnavailable,
  });
}

/** One document with its links, evidence, duplicates and latest run (GET /documents/{id}; 404 when not visible). */
export function documentQuery(id: string) {
  return queryOptions({
    queryKey: ['document', id],
    queryFn: () => api(`/api/v1/documents/${encodeURIComponent(id)}`, documentDetail),
    retry: retryUnlessUnavailable,
    staleTime: AUDITED_READ_STALE_MS,
  });
}

/** One run with its document, values, narrative and page layouts; an audited read, so held fresh for a minute. */
export function extractionRunQuery(id: string) {
  return queryOptions({
    queryKey: ['extraction-run', id],
    queryFn: () => api(`/api/v1/extraction/runs/${encodeURIComponent(id)}`, extractionRunDetail),
    retry: retryUnlessUnavailable,
    staleTime: AUDITED_READ_STALE_MS,
  });
}

/** The text of a document page by page, read from the store on demand (GET /documents/{id}/pages, audited). */
export function documentPagesQuery(id: string) {
  return queryOptions({
    queryKey: ['document-pages', id],
    queryFn: () => api(`/api/v1/documents/${encodeURIComponent(id)}/pages`, documentPages),
    retry: retryUnlessUnavailable,
    staleTime: AUDITED_READ_STALE_MS,
  });
}

/** Documents the classifier was not sure about (NeedsReview), newest first (GET /documents/review-queue). */
export const reviewQueuePage = (cursor?: string) =>
  api(
    withFilters('/api/v1/documents/review-queue', { limit: String(LIST_LIMIT), cursor }),
    documentPage,
  );
export const reviewQueueQuery = queryOptions({
  queryKey: ['review-queue'],
  queryFn: () => reviewQueuePage(),
  retry: retryUnlessUnavailable,
});

export interface ExpectedDocumentFilters {
  periodEnd?: string | undefined;
  status?: ExpectedDocumentStatus | undefined;
  investmentId?: string | undefined;
  sponsorFundId?: string | undefined;
  sponsorId?: string | undefined;
  /** The day the status is judged on; the API's clock when left out. */
  asOf?: string | undefined;
}

/** What the quarters followed wait for, newest due date first (GET /expected-documents). */
export const expectedDocumentsPage = (
  { periodEnd, status, investmentId, sponsorFundId, sponsorId, asOf }: ExpectedDocumentFilters,
  cursor?: string,
) =>
  api(
    withFilters('/api/v1/expected-documents', {
      limit: String(LIST_LIMIT),
      periodEnd,
      status,
      investmentId,
      sponsorFundId,
      sponsorId,
      asOf,
      cursor,
    }),
    expectedDocumentPage,
  );
export function expectedDocumentsQuery(filters: ExpectedDocumentFilters = {}) {
  return queryOptions({
    queryKey: ['expected-documents', filters],
    queryFn: () => expectedDocumentsPage(filters),
    retry: retryUnlessUnavailable,
  });
}

/** What is late, by the manager to ask, with its contacts (GET /expected-documents/late). */
export const lateDocumentsQuery = queryOptions({
  queryKey: ['expected-documents', 'late'],
  queryFn: () => api('/api/v1/expected-documents/late', lateDocuments),
  retry: retryUnlessUnavailable,
});
