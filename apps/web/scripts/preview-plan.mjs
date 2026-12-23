/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- plain JavaScript shared by the build scripts; src/preview/plan.test.ts declares and checks its shape */
// The declarative recording plan of the static preview.
//
// scripts/build-preview.mjs records every path below from the real API over the small synthetic
// profile; scripts/probe-preview.mjs and src/preview/plan.test.ts read the same plan. A family is
// one request shape the pages send through the builders in src/app/queries.ts, with the same fixed
// parameters. Ids come from the dataset and the deal-type codes from the seeded taxonomy, so nothing
// is listed by hand. Every per-user family is recorded for every mock user, so the API's own role
// guard and row-level security decide between 200, 403 and 404 for each credential (a viewer
// replays the real 404 for the walled deal and the real 403 for the audit trail).
//
// The API audits reads (SEC-11) with the wall-clock time and a fresh request id. Families marked
// `recordFirst` (the audit trail) are recorded for every user before any audited read, so the
// recorded trail holds only what the seeded database holds, never the recorder's own reads, and
// stays byte-stable from build to build.

/** Page size of the workflow lists and the sponsor directory; must match LIST_LIMIT in src/app/queries.ts. */
export const LIST_LIMIT = 200;
/** Page size of the audit trail (auditQuery in src/app/queries.ts). */
export const AUDIT_LIMIT = 100;
/** Page sizes investmentsQuery sends: the grid default (100) and the position views (200). */
export const INVESTMENT_LIMITS = [100, 200];
/** The active filter: absent (all positions), active only, realized only. */
export const ACTIVE_FILTERS = [undefined, 'true', 'false'];
/** Routes the API serves without a credential; recorded once with an empty credential. */
export const PUBLIC_PATHS = ['/health/live', '/health/ready', '/api/v1/auth/mock-users'];
/**
 * The positions whose valuation versions are recorded in detail (GET /valuations/{id}): the first
 * ones by investment number. Every version of the small profile is too many; the simulation
 * builds the detail of any other version from its list row.
 */
export const VALUATION_DETAIL_INVESTMENTS = 10;

/** How many years of the team schedule are recorded: the one the book ends in and the two after it. */
export const CALENDAR_YEARS = 3;
/** A year in one answer, the most the calendar gives; recordedFrom of src/preview/routes/schedule.ts. */
export const CALENDAR_MONTHS = 12;

/** The first month of each recorded year: the first of them ends with the month of the book's day. */
export function calendarYears(asOf) {
  const [year, month] = asOf.split('-').map(Number);
  return Array.from({ length: CALENDAR_YEARS }, (_, i) =>
    new Date(Date.UTC(year + i - 1, month, 1)).toISOString().slice(0, 7),
  );
}

/**
 * `${credential}|${METHOD} ${pathname}?${sorted query}`. Parameters are sorted by name in code
 * point order (not locale order, so every runtime agrees) and re-encoded, so the order a page
 * builds them in does not matter. src/preview/keys.ts implements the same rule; a unit test keeps
 * the two in step.
 */
export function normalizeKey(credential, method, pathname, search) {
  const params = new URLSearchParams(search);
  const sorted = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const query =
    sorted.length === 0
      ? ''
      : `?${sorted.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')}`;
  return `${credential}|${method.toUpperCase()} ${pathname}${query}`;
}

/** Key of a path that may carry a query string. */
export function keyFor(credential, method, path) {
  const url = new URL(path, 'http://preview.invalid');
  return normalizeKey(credential, method, url.pathname, url.search);
}

/** A path with the given parameters; undefined or empty values are left out, as the builders do. */
export function withQuery(pathname, params = {}) {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(name, String(value));
  }
  const query = search.toString();
  return query === '' ? pathname : `${pathname}?${query}`;
}

/** Active deal-type codes from a recorded GET /api/v1/taxonomy body. */
export function dealTypeCodes(taxonomy) {
  const domain = taxonomy.domains.find((d) => d.domain === 'deal_type');
  if (domain === undefined) throw new Error('the taxonomy has no deal_type domain');
  const codes = domain.terms.filter((t) => t.active).map((t) => t.code);
  if (codes.length === 0) throw new Error('the taxonomy lists no active deal types');
  return codes;
}

/**
 * The lists the demo takes a part out of itself where a page asks for more than is recorded: a
 * search, a state, a vehicle (src/preview/narrow.ts). Each is whole in its first page; the recorder
 * stops when one no longer is.
 */
export const WHOLE_LISTS = [
  '/api/v1/vehicles',
  '/api/v1/clients',
  withQuery('/api/v1/sponsors', { limit: LIST_LIMIT }),
  withQuery('/api/v1/investments', { limit: LIST_LIMIT }),
  withQuery('/api/v1/valuations', { limit: LIST_LIMIT }),
  withQuery('/api/v1/capital-notices', { limit: LIST_LIMIT }),
  withQuery('/api/v1/audit/events', { limit: AUDIT_LIMIT }),
];

const segment = (prefix, id, suffix = '') => `${prefix}/${encodeURIComponent(id)}${suffix}`;
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Every request family for one dataset. `public` paths are recorded once without a credential;
 * each family's paths are recorded for every mock user, `recordFirst` families before the rest.
 */
export function buildPlan(dataset, { dealTypes }) {
  const investmentIds = dataset.investments.map((i) => i.id);
  const detailedInvestments = new Set(
    [...dataset.investments]
      .sort((a, b) => byText(a.investmentNumber ?? '', b.investmentNumber ?? ''))
      .slice(0, VALUATION_DETAIL_INVESTMENTS)
      .map((i) => i.id),
  );
  const valuationIds = (dataset.valuations ?? [])
    .filter((v) => detailedInvestments.has(v.investmentId))
    .map((v) => v.id);
  const idsOf = (rows) => (rows ?? []).map((r) => r.id);
  const investmentLists = [];
  for (const limit of INVESTMENT_LIMITS) {
    for (const dealType of [undefined, ...dealTypes]) {
      for (const active of ACTIVE_FILTERS) {
        investmentLists.push(withQuery('/api/v1/investments', { limit, dealType, active }));
      }
    }
  }
  return {
    public: [...PUBLIC_PATHS],
    families: [
      {
        name: 'session and reference data',
        paths: [
          '/api/v1/auth/me',
          '/api/v1/flags',
          '/api/v1/taxonomy',
          '/api/v1/walls',
          '/api/v1/data-health',
          // What is missing (M1, decision 0041 D17): recorded for every user, since a wall and the
          // clients a person may see decide what is in any count; the shim lays the base cases
          // confirmed in the session over it (src/preview/overlay.ts).
          '/api/v1/data/missing',
          '/api/v1/data-dictionary',
          // The disclosure library (decision 0031 D25): recorded for every user, so the session's
          // library starts from the reference wording the database seeds; the shim answers the
          // reads and the writes from then on (src/preview/routes/disclosures.ts).
          '/api/v1/disclosures',
          // The approved statistics register (decision 0031 D26): recorded for every user, so
          // the session's register starts from the statistic the seed approves (a 404 for
          // whoever may not read it); the shim answers from then on
          // (src/preview/routes/statistics.ts).
          '/api/v1/approved-statistics',
        ],
      },
      {
        name: 'portfolio aggregates',
        paths: [
          '/api/v1/vehicles',
          // Every company once, whoever holds it (decision 0041, D27); the page narrows it.
          '/api/v1/companies',
          // What each vehicle has left to invest: for those who read every client, 403 for others.
          '/api/v1/capital-left',
          // Where the limits stand: those of a vehicle for the same readers, a client's for its own.
          '/api/v1/limits',
          withQuery('/api/v1/sponsors', { limit: LIST_LIMIT }),
          '/api/v1/analytics/summary',
          // Value creation and entry metrics (M13, M20): the two tabs read one answer and filter,
          // roll up and sort it in the page, so each credential's own rows (the wall decides) are
          // all the preview needs: no recording per filter.
          '/api/v1/analytics/value-creation',
          // Parts sold (docs/08 rule 27.2), below the realized positions.
          '/api/v1/analytics/parts-sold',
          '/api/v1/monitoring/watchlist',
          '/api/v1/reports/weekly',
          '/api/v1/commitments',
          // Pacing and targets (M17, decision 0033): recorded for every user like the commitments
          // and the summary it is built from, so each credential's figures are the API's own
          // (client entitlement and walls decide) and nothing is worked out here.
          '/api/v1/analytics/pacing',
          '/api/v1/clients',
        ],
      },
      {
        name: 'audit trail',
        recordFirst: true,
        paths: [
          // Who and what the trail can be narrowed by (auditChoicesQuery).
          '/api/v1/audit/choices',
          // As both pages open, and with what was only opened (auditQuery in src/app/queries.ts).
          ...[undefined, ...investmentIds].flatMap((entityId) =>
            ['changes', undefined].map((show) =>
              withQuery('/api/v1/audit/events', { entityId, limit: AUDIT_LIMIT, show }),
            ),
          ),
        ],
      },
      {
        name: 'workflow lists',
        paths: [
          withQuery('/api/v1/valuations', { limit: LIST_LIMIT }),
          withQuery('/api/v1/capital-notices', { limit: LIST_LIMIT }),
          // The ledger: every payment a reader sees, in one answer. The shim narrows it and adds up
          // what is left (src/preview/routes/cashFlows.ts).
          withQuery('/api/v1/cash-flows', { limit: LIST_LIMIT }),
        ],
      },
      // Intake is not recorded: its files, the weekly values files, the look-through runs and the
      // data exceptions exist only once the simulation stages them, so the shim answers every
      // intake, drop folder, run and exception route itself (src/preview/routes/) over
      // preview/book.json and the bundled samples.
      { name: 'investment lists', paths: investmentLists },
      {
        name: 'investment detail',
        paths: investmentIds.map((id) => segment('/api/v1/investments', id)),
      },
      {
        name: 'investment performance',
        paths: investmentIds.map((id) => segment('/api/v1/investments', id, '/performance')),
      },
      // The value creation card of the deal workspace: every position, so a credit position
      // replays the API's own "no row" and a walled one its 404.
      {
        name: 'investment value creation',
        paths: investmentIds.map((id) => segment('/api/v1/investments', id, '/value-creation')),
      },
      // The base case card of the deal workspace (decision 0022): every position, so one that
      // holds no base case replays the API's own "no form" and a walled one its 404.
      {
        name: 'investment underwriting',
        paths: investmentIds.map((id) => segment('/api/v1/investments', id, '/underwriting')),
      },
      // Those that wait for a second person (decision 0041, D22): the shim draws the list from the
      // reads above, and the probe holds it against the API's own answer.
      {
        name: 'underwriting waiting',
        paths: ['/api/v1/underwriting-cases/waiting'],
      },
      // The Securities tab of a position (decision 0041, D21): its classes, today or on the day of
      // its exit, and a sale of its company at the value the record starts from. Every position,
      // so one that is no equity holding replays the API's own 422, a walled one its 404 and a
      // role outside the routes its 403. A sale at a value somebody types is worked out over the
      // recorded stack in the page (src/preview/routes/capitalStructure.ts). Each class the
      // dataset seeds is recorded with its history.
      {
        name: 'investment securities',
        paths: dataset.investments.map(({ id, exitDate }) =>
          withQuery(segment('/api/v1/investments', id, '/securities'), {
            asOf: exitDate ?? undefined,
          }),
        ),
      },
      {
        name: 'investment capital structure',
        paths: investmentIds.map((id) => segment('/api/v1/investments', id, '/capital-structure')),
      },
      {
        name: 'security class detail',
        paths: idsOf(dataset.securityClasses).map((id) => segment('/api/v1/security-classes', id)),
      },
      {
        name: 'investment valuations',
        paths: investmentIds.map((id) =>
          withQuery('/api/v1/valuations', { investmentId: id, limit: LIST_LIMIT }),
        ),
      },
      {
        name: 'investment capital notices',
        paths: investmentIds.map((id) =>
          withQuery('/api/v1/capital-notices', { investmentId: id, limit: LIST_LIMIT }),
        ),
      },
      // The document hub, the extraction engine and the monitoring board are simulated in the
      // page (src/preview/routes/documents.ts, extraction.ts, monitoring.ts) over the bundled
      // document set, so the shim answers these reads itself. They are still recorded, for every
      // user, so the recordings hold the API's own empty state (the as-built answer of each list
      // before any index, generation or batch) and the simulation can fall back to it, and the
      // realization outlook keeps the seeded rows and the wall's 404 per credential.
      {
        name: 'document hub',
        paths: [
          withQuery('/api/v1/documents', { limit: LIST_LIMIT }),
          withQuery('/api/v1/documents/review-queue', { limit: LIST_LIMIT }),
          withQuery('/api/v1/expected-documents', { limit: LIST_LIMIT }),
          withQuery('/api/v1/extraction/batches', { limit: LIST_LIMIT }),
          withQuery('/api/v1/extraction/runs', { limit: LIST_LIMIT }),
          '/api/v1/monitoring/board',
        ],
      },
      {
        name: 'investment documents',
        paths: investmentIds.map((id) =>
          withQuery('/api/v1/documents', { investmentId: id, limit: LIST_LIMIT }),
        ),
      },
      {
        name: 'realization outlook',
        paths: investmentIds.map((id) => segment('/api/v1/monitoring/outlook', id)),
      },
      {
        name: 'vehicle detail',
        paths: dataset.vehicles.map((v) => segment('/api/v1/vehicles', v.id)),
      },
      {
        name: 'capital left',
        paths: dataset.vehicles.map((v) => segment('/api/v1/capital-left', v.id)),
      },
      {
        name: 'limits',
        paths: [
          ...dataset.vehicles.map((v) => withQuery('/api/v1/limits', { vehicleId: v.id })),
          ...dataset.clients.map((c) => withQuery('/api/v1/limits', { clientId: c.id })),
        ],
      },
      // Every company, so one that is held only behind a wall replays the API's own 404.
      {
        name: 'company detail',
        paths: idsOf(dataset.portfolioCompanies).map((id) => segment('/api/v1/companies', id)),
      },
      {
        name: 'sponsor detail',
        paths: dataset.sponsors.map((s) => segment('/api/v1/sponsors', s.id)),
      },
      // Contacts and interactions (docs/04 M6): personal data, so the API's role gate answers a
      // viewer, investor relations and a platform admin 403, and that is what they replay.
      {
        name: 'sponsor contacts',
        paths: dataset.sponsors.map((s) => `${segment('/api/v1/sponsors', s.id)}/contacts`),
      },
      {
        name: 'sponsor interactions',
        paths: dataset.sponsors.map((s) =>
          withQuery(`${segment('/api/v1/sponsors', s.id)}/interactions`, { limit: LIST_LIMIT }),
        ),
      },
      {
        name: 'capital notice detail',
        paths: dataset.capitalNotices.map((n) => segment('/api/v1/capital-notices', n.id)),
      },
      // The Phase 3 controls (decision 0013). The simulation seeds its register, tickets, change
      // requests, pipeline and closings from these recordings and answers every read and write
      // itself (src/preview/routes/), so each is recorded for every user: the API's own 403 for a
      // role outside a route and 404 past a wall decide what each credential may see. The wire
      // detail is recorded with its bank details stripped (scripts/build-preview.mjs); the book
      // carries the synthetic details for the simulated reveal.
      {
        name: 'valuation detail',
        paths: valuationIds.map((id) => segment('/api/v1/valuations', id)),
      },
      {
        name: 'trade tickets',
        paths: [
          withQuery('/api/v1/trade-tickets', { limit: LIST_LIMIT }),
          ...idsOf(dataset.tradeTickets).map((id) => segment('/api/v1/trade-tickets', id)),
        ],
      },
      {
        name: 'wire register',
        paths: [
          withQuery('/api/v1/wire-instructions', { limit: LIST_LIMIT }),
          ...idsOf(dataset.wireInstructions).map((id) => segment('/api/v1/wire-instructions', id)),
        ],
      },
      {
        name: 'change requests',
        paths: [
          withQuery('/api/v1/change-requests', { limit: LIST_LIMIT }),
          ...idsOf(dataset.changeRequests).map((id) => segment('/api/v1/change-requests', id)),
        ],
      },
      {
        name: 'pipeline',
        paths: [
          withQuery('/api/v1/opportunities', { limit: LIST_LIMIT }),
          ...idsOf(dataset.opportunities).map((id) => segment('/api/v1/opportunities', id)),
          // How each deal sits against the portfolio (docs/08 section 8): the radar chart's figures.
          ...idsOf(dataset.opportunities).map((id) => segment('/api/v1/opportunities', id, '/fit')),
          // What each deal would do to the limits of whoever takes a part of it (docs/08 rule 27.5).
          ...idsOf(dataset.opportunities).map((id) =>
            segment('/api/v1/opportunities', id, '/limits'),
          ),
        ],
      },
      {
        name: 'closings',
        paths: idsOf(dataset.closings).map((id) => segment('/api/v1/closings', id)),
      },
      // My work (decision 0041 D32) is worked out in the page from the lists above as the session
      // stands (src/preview/routes/work.ts). The API's own answer is recorded beside it, so the
      // probe can hold the demo's opening list against it, line by line.
      { name: 'my work', paths: [withQuery('/api/v1/work', { who: 'everyone' })] },
      // The team schedule (docs/18 section 26): the days of the records, a year in each answer,
      // which the shim cuts to the months asked for, and the made-up tasks and entries the
      // session opens on (src/preview/routes/schedule.ts), each as its reader is shown it.
      {
        name: 'team schedule',
        paths: [
          ...calendarYears(dataset.asOf).map((month) =>
            withQuery('/api/v1/calendar', { month, months: CALENDAR_MONTHS }),
          ),
          ...['open', 'done'].map((state) =>
            withQuery('/api/v1/tasks', { state, limit: LIST_LIMIT }),
          ),
          ...idsOf(dataset.scheduleEntries).map((id) => segment('/api/v1/schedule-entries', id)),
        ],
      },
    ],
  };
}
