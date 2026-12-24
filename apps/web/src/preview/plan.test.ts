import { describe, expect, it, vi } from 'vitest';
import { TRACED_FIGURES } from '@pb/contracts';
import type { TracedFigure } from '@pb/contracts';
// @ts-expect-error TS7016: the plan is plain JavaScript shared with the build scripts; its shape is declared below
import * as untypedPlan from '../../scripts/preview-plan.mjs';
import {
  analyticsQuery,
  auditChoicesQuery,
  auditQuery,
  capitalNoticeQuery,
  capitalNoticesQuery,
  clientsQuery,
  commitmentsQuery,
  dataDictionaryQuery,
  dataHealthQuery,
  documentPagesQuery,
  documentQuery,
  documentsOfQuery,
  documentsQuery,
  expectedDocumentsQuery,
  extractionBatchesQuery,
  extractionRunQuery,
  extractionRunsQuery,
  flagsQuery,
  healthReadyQuery,
  intakeExportsQuery,
  intakeFilesQuery,
  interactionsQuery,
  investmentPerformanceQuery,
  investmentQuery,
  investmentsQuery,
  lateDocumentsQuery,
  meQuery,
  missingQuery,
  mockUsersQuery,
  monitoringBoardQuery,
  pacingQuery,
  realizationOutlookQuery,
  reviewQueueQuery,
  searchQuery,
  sponsorContactsQuery,
  sponsorQuery,
  sponsorsQuery,
  taxonomyQuery,
  traceQuery,
  valuationsQuery,
  vehicleQuery,
  vehiclesQuery,
  viewsQuery,
  wallsQuery,
  watchlistQuery,
  weeklyReportQuery,
} from '../app/queries.js';
import { CREDIT_POSITIONS, REALIZED_POSITIONS } from '../pages/analytics/constants.js';
import {
  investmentValueCreationQuery,
  valueCreationQuery,
} from '../pages/analytics/value-creation-queries.js';
import { underwritingQuery, waitingCasesQuery } from '../pages/deal/underwriting-api.js';
import { exceptionQuery, exceptionsQuery } from '../pages/exceptions/exceptions-queries.js';
import { opsDropDropsQuery } from '../pages/intake/ops-drop.js';
import {
  lookthroughRunQuery,
  lookthroughRunsQuery,
} from '../pages/lookthrough/lookthrough-queries.js';
import { reportPackageQuery, reportPackagesQuery } from '../pages/reporting/packages/api.js';
import { weeklyIssueQuery, weeklyIssuesQuery } from '../pages/reporting/weekly-issues.js';
import { calendarQuery } from '../pages/calendar/api.js';
import { entryQuery } from '../pages/calendar/entry-api.js';
import { classesQuery, classHistoryQuery, saleQuery } from '../pages/securities/api.js';
import { suggestionQuery, suggestionsQuery } from '../pages/valuations/suggestions-api.js';
import { weeklyDropsQuery, weeklyFileQuery, weeklyFilesQuery } from '../pages/weekly/queries.js';
import { commentsQuery, peopleQuery, tasksQuery, workQuery } from '../pages/work/api.js';
import { getKey, isPublicPath, normalizeKey } from './keys.js';
import { NARROWED_LISTS } from './narrow.js';
import { SIM_ROUTES } from './routes/index.js';
import { recordedCalendar, recordedFrom, recordedTasks } from './routes/schedule.js';
import {
  CHANGE_REQUESTS_PATH,
  NOTICES_PATH,
  OPPORTUNITIES_PATH,
  TICKETS_PATH,
  VALUATIONS_PATH,
  WIRES_PATH,
} from './state.js';

/** The shape of scripts/preview-plan.mjs, checked by the tests below. */
interface PlanFamily {
  name: string;
  paths: string[];
  recordFirst?: boolean;
}
interface PlanModule {
  ACTIVE_FILTERS: readonly (string | undefined)[];
  CALENDAR_YEARS: number;
  INVESTMENT_LIMITS: readonly number[];
  POOL_FIGURES: readonly TracedFigure[];
  POSITION_FIGURES: readonly TracedFigure[];
  VALUATION_DETAIL_INVESTMENTS: number;
  WHOLE_LISTS: readonly string[];
  buildPlan: (
    dataset: Record<'vehicles' | 'sponsors' | 'capitalNotices', { id: string }[]> & {
      asOf: string;
      investments: { id: string; investmentNumber: string; exitDate?: string | null }[];
      valuations?: { id: string; investmentId: string }[];
      wireInstructions?: { id: string }[];
      tradeTickets?: { id: string }[];
      changeRequests?: { id: string }[];
      opportunities?: { id: string }[];
      closings?: { id: string }[];
      securityClasses?: { id: string }[];
      scheduleEntries?: { id: string }[];
    },
    options: { dealTypes: readonly string[] },
  ) => { public: string[]; families: PlanFamily[] };
  dealTypeCodes: (taxonomy: {
    domains: { domain: string; terms: { code: string; active: boolean }[] }[];
  }) => string[];
  keyFor: (credential: string, method: string, path: string) => string;
  normalizeKey: (credential: string, method: string, pathname: string, search: string) => string;
}
const {
  ACTIVE_FILTERS,
  CALENDAR_YEARS,
  INVESTMENT_LIMITS,
  VALUATION_DETAIL_INVESTMENTS,
  WHOLE_LISTS,
  POOL_FIGURES,
  POSITION_FIGURES,
  buildPlan,
  dealTypeCodes,
  keyFor: planKeyFor,
  normalizeKey: planNormalizeKey,
} = untypedPlan as unknown as PlanModule;

const INV = '30000000-0000-4000-8000-000000000001';
const VEH = '30000000-0000-4000-8000-000000000002';
const SPO = '30000000-0000-4000-8000-000000000003';
const NOT = '30000000-0000-4000-8000-000000000004';
const VAL = '30000000-0000-4000-8000-000000000005';
const WIRE = '30000000-0000-4000-8000-000000000006';
const TICKET = '30000000-0000-4000-8000-000000000007';
const REQUEST = '30000000-0000-4000-8000-000000000008';
const OPP = '30000000-0000-4000-8000-000000000009';
const CLOSING = '30000000-0000-4000-8000-000000000010';
/** A position past the first ten by number: its versions are not recorded in detail. */
const LATER = '30000000-0000-4000-8000-000000000011';
const CLASS = '30000000-0000-4000-8000-000000000013';
const ENTRY = '30000000-0000-4000-8000-000000000014';
const AS_OF = '2025-06-30';
const EXIT_DATE = '2024-12-31';
const DEAL_TYPES = ['deal_type.co_invest_equity', 'deal_type.private_credit'];

/** The positions of the planned dataset: the first, nine more inside the detailed ten, and one past them. */
const INVESTMENTS = [
  { id: INV, investmentNumber: 'INV-0001' },
  ...Array.from({ length: VALUATION_DETAIL_INVESTMENTS - 1 }, (_, i) => ({
    id: `30000000-0000-4000-8000-${String(100 + i).padStart(12, '0')}`,
    investmentNumber: `INV-${String(i + 2).padStart(4, '0')}`,
  })),
  // One that was sold: its classes are read as of the day of its exit.
  { id: LATER, investmentNumber: 'INV-0099', exitDate: EXIT_DATE },
];
const plan = buildPlan(
  {
    asOf: AS_OF,
    investments: INVESTMENTS,
    vehicles: [{ id: VEH }],
    sponsors: [{ id: SPO }],
    capitalNotices: [{ id: NOT }],
    valuations: [
      { id: VAL, investmentId: INV },
      { id: '30000000-0000-4000-8000-000000000012', investmentId: LATER },
    ],
    wireInstructions: [{ id: WIRE }],
    tradeTickets: [{ id: TICKET }],
    changeRequests: [{ id: REQUEST }],
    opportunities: [{ id: OPP }],
    closings: [{ id: CLOSING }],
    securityClasses: [{ id: CLASS }],
    scheduleEntries: [{ id: ENTRY }],
  },
  { dealTypes: DEAL_TYPES },
);
const planned = new Set([
  ...plan.public.map((p) => planKeyFor('', 'GET', p)),
  ...plan.families.flatMap((f) => f.paths.map((p) => planKeyFor('u', 'GET', p))),
]);

/** The path a query option requests, captured at fetch (an infinite query reads its first page). */
async function pathOf(options: { queryFn?: unknown }): Promise<string> {
  const spy = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response('{}', { status: 404, statusText: 'Not Found' }));
  try {
    await (options.queryFn as (context: { pageParam: null }) => Promise<unknown>)({
      pageParam: null,
    }).catch(() => undefined);
    const input = spy.mock.calls[0]?.[0];
    if (input === undefined) throw new Error('the query did not call fetch');
    return typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  } finally {
    spy.mockRestore();
  }
}

const keyOf = (path: string): string => {
  const pathname = new URL(path, 'http://x.invalid').pathname;
  return getKey(isPublicPath(pathname) ? '' : 'u', path);
};

/** A GET the shim answers itself (records that exist only in the simulation) needs no recording. */
const simulatedGet = (path: string): boolean => {
  const pathname = new URL(path, 'http://x.invalid').pathname;
  return SIM_ROUTES.some((r) => r.method === 'GET' && r.match(pathname) !== null);
};

describe('the recording plan', () => {
  // The shim answers this path itself for a position of the session, so nothing else would notice
  // that a figure of the book has no recording.
  it('holds what each figure of a page is made of, and what its own list leads on to', async () => {
    expect([...POOL_FIGURES].sort()).toEqual([...TRACED_FIGURES].sort());
    const asked = [
      ...POOL_FIGURES.flatMap((figure) => [
        traceQuery({ of: 'portfolio', positions: 'all', figure }),
        traceQuery({ of: 'portfolio', positions: 'active', figure }),
        traceQuery({ of: 'portfolio', positions: 'realized', figure }),
        traceQuery({ of: 'vehicle', id: VEH, figure }),
        traceQuery({ of: 'vehicle', id: VEH, positions: 'all', figure }),
      ]),
      ...POSITION_FIGURES.flatMap((figure) => [
        traceQuery({ of: 'position', id: INV, figure }),
        traceQuery({ of: 'position', id: LATER, positions: 'active', figure }),
      ]),
    ];
    const missing: string[] = [];
    for (const query of asked) {
      const path = await pathOf(query);
      if (!planned.has(keyOf(path))) missing.push(path);
    }
    expect(missing).toEqual([]);
  });

  it('normalizes keys exactly as the shim does', () => {
    const cases: [string, string, string, string][] = [
      ['u', 'get', '/api/v1/investments', '?limit=100&active=true&dealType=deal_type.x'],
      ['', 'GET', '/health/live', ''],
      ['ops.one', 'post', '/api/v1/valuations', '?b=2&a=1&a=0'],
      ['u', 'GET', '/api/v1/x', '?Zeta=1&alpha=2&beta=a%20b&gamma=%C3%A9'],
    ];
    for (const [c, m, p, s] of cases)
      expect(planNormalizeKey(c, m, p, s)).toBe(normalizeKey(c, m, p, s));
    expect(normalizeKey('u', 'get', '/api/v1/investments', '?limit=100&active=true')).toBe(
      'u|GET /api/v1/investments?active=true&limit=100',
    );
  });

  it('covers every request the query builders send', async () => {
    const options = [
      meQuery,
      mockUsersQuery,
      vehiclesQuery,
      flagsQuery,
      dataHealthQuery,
      missingQuery,
      dataDictionaryQuery,
      analyticsQuery,
      watchlistQuery,
      weeklyReportQuery,
      commitmentsQuery,
      pacingQuery,
      clientsQuery,
      sponsorsQuery,
      taxonomyQuery,
      wallsQuery,
      healthReadyQuery,
      intakeFilesQuery,
      intakeExportsQuery,
      weeklyDropsQuery,
      weeklyFilesQuery(),
      weeklyFileQuery(INV),
      lookthroughRunsQuery,
      lookthroughRunQuery(INV),
      exceptionsQuery(),
      exceptionQuery(INV),
      opsDropDropsQuery,
      investmentQuery(INV),
      investmentPerformanceQuery(INV),
      valueCreationQuery,
      investmentValueCreationQuery(INV),
      underwritingQuery(INV),
      waitingCasesQuery(),
      classesQuery(INV),
      classesQuery(LATER, EXIT_DATE),
      classHistoryQuery(INV, CLASS),
      saleQuery(INV, {}),
      sponsorQuery(SPO),
      sponsorContactsQuery(SPO),
      interactionsQuery('sponsor', SPO),
      vehicleQuery(VEH),
      capitalNoticeQuery(NOT),
      valuationsQuery(),
      valuationsQuery({ investmentId: INV }),
      capitalNoticesQuery(),
      capitalNoticesQuery({ investmentId: INV }),
      auditQuery(),
      auditQuery({ entityId: INV }),
      auditQuery({ show: 'changes' }),
      auditChoicesQuery,
      viewsQuery,
      searchQuery('example'),
      investmentsQuery(CREDIT_POSITIONS),
      investmentsQuery(REALIZED_POSITIONS),
      documentsQuery(),
      documentsQuery({ q: 'report', reviewStatus: 'NeedsReview' }),
      documentsOfQuery({ investmentId: INV }),
      documentsOfQuery({ opportunityId: INV }),
      documentQuery(INV),
      documentPagesQuery(INV),
      reviewQueueQuery,
      expectedDocumentsQuery(),
      expectedDocumentsQuery({ periodEnd: '2025-06-30', status: 'late', asOf: '2025-09-30' }),
      expectedDocumentsQuery({ investmentId: INV }),
      lateDocumentsQuery,
      extractionBatchesQuery,
      extractionRunsQuery(),
      extractionRunsQuery({ state: 'Succeeded' }),
      extractionRunQuery(INV),
      monitoringBoardQuery(),
      monitoringBoardQuery({ periodEnd: '2025-06-30', asOf: '2025-09-30' }),
      realizationOutlookQuery(INV),
      suggestionsQuery(),
      suggestionsQuery({ state: 'all' }),
      suggestionsQuery({ investmentId: INV }),
      suggestionsQuery({ investmentId: INV, periodEnd: '2025-06-30' }),
      suggestionsQuery({ extractionRunId: INV, state: 'all' }),
      suggestionQuery(INV),
      reportPackagesQuery(),
      reportPackageQuery(INV),
      weeklyIssuesQuery,
      weeklyIssueQuery(INV),
      workQuery({ who: 'mine', on: '2025-06-30' }),
      workQuery({ who: 'everyone', investmentId: INV, on: '2025-06-30' }),
      peopleQuery,
      tasksQuery(null, 'done'),
      tasksQuery({ entity: 'core.sponsor', id: SPO }, 'open'),
      commentsQuery({ entity: 'core.investment', id: INV }),
      calendarQuery({ months: 1, on: AS_OF }),
      calendarQuery({ month: '2025-06', months: 2, on: AS_OF, kind: 'team' }),
      entryQuery(ENTRY),
    ];
    for (const limit of [undefined, ...INVESTMENT_LIMITS])
      for (const dealType of [undefined, ...DEAL_TYPES])
        for (const active of ACTIVE_FILTERS)
          options.push(
            investmentsQuery({ limit, dealType, active: active as 'true' | 'false' | undefined }),
          );
    const missing: string[] = [];
    const simulated: string[] = [];
    for (const option of options) {
      const path = await pathOf(option);
      if (simulatedGet(path)) simulated.push(path);
      else if (!planned.has(keyOf(path))) missing.push(path);
    }
    expect(missing).toEqual([]);
    // Intake files, reconcile runs and data exceptions exist only once the simulation stages
    // them, so the shim answers those reads (every source, every drop folder, the queue); the
    // document hub, the extraction engine and the monitoring board are simulated the same way
    // over the bundled document set.
    expect(simulated).toEqual([
      '/api/v1/intake/files?limit=200',
      '/api/v1/intake/accounting/exports',
      '/api/v1/intake/weekly/drops',
      '/api/v1/intake/files?limit=200&source=weekly',
      `/api/v1/intake/weekly/files/${INV}`,
      '/api/v1/intake/files?limit=200&source=lookthrough',
      `/api/v1/intake/lookthrough/runs/${INV}`,
      '/api/v1/data-exceptions?limit=200',
      `/api/v1/data-exceptions/${INV}`,
      '/api/v1/intake/ops-drop/drops',
      // The one-pager is simulated too, so a position a simulated close created has one; every
      // recorded position still answers from its recording through the same route.
      `/api/v1/investments/${INV}`,
      // The comparison with the base case is worked out in the shim on every read, from the
      // recorded read of the position and its other recordings.
      `/api/v1/investments/${INV}/underwriting`,
      // Those that wait for a second person are read from the same cases.
      '/api/v1/underwriting-cases/waiting',
      // A sale of the company is recorded at the value the record starts from; the shim works
      // out another one over the recorded stack.
      `/api/v1/investments/${INV}/capital-structure`,
      // The views somebody keeps are of the session, and the search asks what the session shows.
      '/api/v1/views',
      '/api/v1/search?q=example',
      '/api/v1/documents?limit=200',
      '/api/v1/documents?limit=200&q=report&reviewStatus=NeedsReview',
      `/api/v1/documents?limit=200&investmentId=${INV}`,
      `/api/v1/documents?limit=200&opportunityId=${INV}`,
      `/api/v1/documents/${INV}`,
      `/api/v1/documents/${INV}/pages`,
      '/api/v1/documents/review-queue?limit=200',
      '/api/v1/expected-documents?limit=200',
      '/api/v1/expected-documents?limit=200&periodEnd=2025-06-30&status=late&asOf=2025-09-30',
      `/api/v1/expected-documents?limit=200&investmentId=${INV}`,
      '/api/v1/expected-documents/late',
      '/api/v1/extraction/batches?limit=200',
      '/api/v1/extraction/runs?limit=200',
      '/api/v1/extraction/runs?limit=200&state=Succeeded',
      `/api/v1/extraction/runs/${INV}`,
      '/api/v1/monitoring/board',
      '/api/v1/monitoring/board?asOf=2025-09-30&periodEnd=2025-06-30',
      `/api/v1/monitoring/outlook/${INV}`,
      // Valuation suggestions are never recorded: one exists only once a statement or a report
      // is approved in the session, so the shim answers every read of them.
      '/api/v1/valuation-suggestions?limit=200',
      '/api/v1/valuation-suggestions?limit=200&state=all',
      `/api/v1/valuation-suggestions?investmentId=${INV}&limit=200`,
      `/api/v1/valuation-suggestions?investmentId=${INV}&limit=200&periodEnd=2025-06-30`,
      `/api/v1/valuation-suggestions?extractionRunId=${INV}&limit=200&state=all`,
      `/api/v1/valuation-suggestions/${INV}`,
      // Reporting packages are never recorded either: the book seeds none, so the shim answers
      // the list and each package from what the session started.
      '/api/v1/report-packages',
      `/api/v1/report-packages/${INV}`,
      // Nor are the issued weekly reports: one exists only once operations issue it in the session.
      '/api/v1/reports/weekly/issues',
      `/api/v1/reports/weekly/issues/${INV}`,
      // My work gathers what the other pages answer as the session stands; tasks and comments
      // exist only once somebody writes one in the session.
      '/api/v1/work?who=mine&on=2025-06-30',
      `/api/v1/work?who=everyone&investmentId=${INV}&on=2025-06-30`,
      '/api/v1/people',
      '/api/v1/tasks?state=done&limit=200',
      `/api/v1/tasks?entity=core.sponsor&entityId=${SPO}&state=open&limit=200`,
      `/api/v1/comments?entity=core.investment&entityId=${INV}&limit=200`,
      // The team schedule is cut from the recorded years, with the session's own laid over it.
      '/api/v1/calendar?months=1&on=2025-06-30',
      '/api/v1/calendar?months=2&on=2025-06-30&month=2025-06&kind=team',
      `/api/v1/schedule-entries/${ENTRY}`,
    ]);
    // The API's own list of what waits is recorded for the probe to hold the demo's against.
    expect(planned.has(keyOf('/api/v1/work?who=everyone'))).toBe(true);
    // The simulation asks for the recorded years, tasks and entries under the plan's own keys.
    for (let year = 0; year < CALENDAR_YEARS; year += 1) {
      const path = recordedCalendar(recordedFrom(AS_OF, year));
      expect(planned.has(keyOf(path)), path).toBe(true);
    }
    for (const path of [
      recordedTasks('open'),
      recordedTasks('done'),
      `/api/v1/schedule-entries/${ENTRY}`,
    ])
      expect(planned.has(keyOf(path)), path).toBe(true);
    // The hub's empty state, each investment's documents, its outlook, its base case and the sale
    // of its company are recorded all the same, so the recordings hold the API's own answer before
    // the simulation adds anything.
    for (const path of [
      `/api/v1/investments/${INV}/underwriting`,
      '/api/v1/underwriting-cases/waiting',
      `/api/v1/investments/${INV}/capital-structure`,
      '/api/v1/documents?limit=200',
      '/api/v1/documents/review-queue?limit=200',
      '/api/v1/expected-documents?limit=200',
      '/api/v1/extraction/batches?limit=200',
      '/api/v1/extraction/runs?limit=200',
      '/api/v1/monitoring/board',
      `/api/v1/documents?limit=200&investmentId=${INV}`,
      `/api/v1/monitoring/outlook/${INV}`,
    ])
      expect(planned.has(keyOf(path)), path).toBe(true);
  });

  it('records whole every list the shim takes a part out of, and the recorder watches each', () => {
    const wholes = NARROWED_LISTS.map(({ whole }) => keyOf(whole));
    expect(WHOLE_LISTS.map(keyOf)).toEqual(wholes);
    for (const whole of wholes) expect(planned.has(whole), whole).toBe(true);
    expect(NARROWED_LISTS.filter(({ whole }) => simulatedGet(whole))).toEqual([]);
  });

  it('records nothing for the reporting packages: the book seeds none, so the shim answers them', () => {
    const paths = ['/api/v1/report-packages', `/api/v1/report-packages/${INV}`];
    for (const path of paths) {
      expect(simulatedGet(path), path).toBe(true);
      expect(planned.has(keyOf(path)), path).toBe(false);
    }
    expect(
      plan.families.flatMap((f) => f.paths).filter((p) => p.includes('/report-packages')),
    ).toEqual([]);
    // The two writes are simulated beside them, so no package request reaches the recordings.
    for (const [method, path] of [
      ['POST', '/api/v1/report-packages'],
      ['POST', `/api/v1/report-packages/${INV}/commands`],
    ] as const)
      expect(
        SIM_ROUTES.some((r) => r.method === method && r.match(path) !== null),
        `${method} ${path}`,
      ).toBe(true);
    // What a generate reads is recorded for every user: the clients and each position's one-pager.
    expect(planned.has(keyOf('/api/v1/clients'))).toBe(true);
    expect(planned.has(keyOf(`/api/v1/investments/${INV}`))).toBe(true);
  });

  it('records nothing for the issued weekly reports: the shim answers them from the session', () => {
    const issues = '/api/v1/reports/weekly/issues';
    for (const path of [issues, `${issues}/${INV}`]) {
      expect(simulatedGet(path), path).toBe(true);
      expect(planned.has(keyOf(path)), path).toBe(false);
    }
    expect(SIM_ROUTES.some((r) => r.method === 'POST' && r.match(issues) !== null)).toBe(true);
    // What an issue freezes is recorded for every user: the weekly report as each reads it.
    expect(planned.has(keyOf('/api/v1/reports/weekly'))).toBe(true);
    expect(simulatedGet('/api/v1/reports/weekly')).toBe(false);
  });

  it('records the disclosure library for every user: the session seeds from it and the shim answers it', () => {
    const library = '/api/v1/disclosures';
    expect(planned.has(keyOf(library))).toBe(true);
    expect(simulatedGet(library)).toBe(true);
    for (const path of [library, `${library}/${INV}/commands`])
      expect(
        SIM_ROUTES.some((r) => r.method === 'POST' && r.match(path) !== null),
        path,
      ).toBe(true);
  });

  it('records the approved statistics register for every user: the session seeds from it and the shim answers it', () => {
    const register = '/api/v1/approved-statistics';
    expect(planned.has(keyOf(register))).toBe(true);
    expect(simulatedGet(register)).toBe(true);
    for (const path of [register, `${register}/${INV}/commands`])
      expect(
        SIM_ROUTES.some((r) => r.method === 'POST' && r.match(path) !== null),
        path,
      ).toBe(true);
  });

  it('records every id for every family that takes one, and the audit trail first', () => {
    const paths = (name: string): string[] =>
      plan.families.find((f) => f.name === name)?.paths ?? [];
    const each = (make: (id: string) => string): string[] => INVESTMENTS.map((i) => make(i.id));
    expect(paths('investment detail')).toEqual(each((id) => `/api/v1/investments/${id}`));
    expect(paths('investment performance')).toEqual(
      each((id) => `/api/v1/investments/${id}/performance`),
    );
    expect(paths('investment value creation')).toEqual(
      each((id) => `/api/v1/investments/${id}/value-creation`),
    );
    expect(paths('investment underwriting')).toEqual(
      each((id) => `/api/v1/investments/${id}/underwriting`),
    );
    // The Securities tab (decision 0041, D21): every position, so the API's own 422, 404 and 403
    // are what a credential replays, and every security class the dataset seeds.
    expect(paths('investment securities')).toEqual(
      each(
        (id) => `/api/v1/investments/${id}/securities${id === LATER ? `?asOf=${EXIT_DATE}` : ''}`,
      ),
    );
    expect(paths('investment capital structure')).toEqual(
      each((id) => `/api/v1/investments/${id}/capital-structure`),
    );
    expect(paths('security class detail')).toEqual([`/api/v1/security-classes/${CLASS}`]);
    expect(paths('vehicle detail')).toEqual([`/api/v1/vehicles/${VEH}`]);
    expect(paths('sponsor detail')).toEqual([`/api/v1/sponsors/${SPO}`]);
    // Contacts and interactions (docs/04 M6): recorded for every user, so the role gate's 403 and
    // a wall's 404 are the API's own.
    expect(paths('sponsor contacts')).toEqual([`/api/v1/sponsors/${SPO}/contacts`]);
    expect(paths('sponsor interactions')).toEqual([
      `/api/v1/sponsors/${SPO}/interactions?limit=200`,
    ]);
    expect(paths('capital notice detail')).toEqual([`/api/v1/capital-notices/${NOT}`]);
    expect(paths('investment documents')).toEqual(
      each((id) => `/api/v1/documents?investmentId=${id}&limit=200`),
    );
    expect(paths('realization outlook')).toEqual(each((id) => `/api/v1/monitoring/outlook/${id}`));
    // The Phase 3 controls (decision 0013): the versions of the first positions by number in
    // detail, every ticket, instruction, request, deal and closing, and the lists they seed from.
    expect(paths('valuation detail')).toEqual([`/api/v1/valuations/${VAL}`]);
    expect(paths('trade tickets')).toEqual([TICKETS_PATH, `/api/v1/trade-tickets/${TICKET}`]);
    expect(paths('wire register')).toEqual([WIRES_PATH, `/api/v1/wire-instructions/${WIRE}`]);
    expect(paths('change requests')).toEqual([
      CHANGE_REQUESTS_PATH,
      `/api/v1/change-requests/${REQUEST}`,
    ]);
    expect(paths('pipeline')).toEqual([
      OPPORTUNITIES_PATH,
      `/api/v1/opportunities/${OPP}`,
      `/api/v1/opportunities/${OPP}/fit`,
    ]);
    expect(paths('closings')).toEqual([`/api/v1/closings/${CLOSING}`]);
    expect(plan.families.map((f) => f.name)).not.toContain('intake');
    expect(paths('investment lists')).toHaveLength(
      INVESTMENT_LIMITS.length * (DEAL_TYPES.length + 1) * ACTIVE_FILTERS.length,
    );
    expect(plan.families.filter((f) => f.recordFirst === true).map((f) => f.name)).toEqual([
      'audit trail',
    ]);
    const [choices, ...trails] = paths('audit trail');
    expect(choices).toBe('/api/v1/audit/choices');
    expect(trails.every((p) => p.startsWith('/api/v1/audit/events?'))).toBe(true);
  });

  it('records the unfiltered lists the simulation seeds from', () => {
    for (const path of [
      VALUATIONS_PATH,
      NOTICES_PATH,
      WIRES_PATH,
      TICKETS_PATH,
      CHANGE_REQUESTS_PATH,
      OPPORTUNITIES_PATH,
    ])
      expect(planned.has(getKey('u', path)), path).toBe(true);
  });

  it('takes the active deal-type codes from the taxonomy', () => {
    expect(
      dealTypeCodes({
        domains: [
          { domain: 'sector', terms: [{ code: 'sector.software', active: true }] },
          {
            domain: 'deal_type',
            terms: [
              { code: 'deal_type.a', active: true },
              { code: 'deal_type.b', active: false },
            ],
          },
        ],
      }),
    ).toEqual(['deal_type.a']);
    expect(() => dealTypeCodes({ domains: [] })).toThrow(/deal_type/);
  });
});
