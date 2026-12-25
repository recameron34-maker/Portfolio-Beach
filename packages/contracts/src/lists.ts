import type { z } from 'zod';
import { BOOK_KINDS } from './book.js';
import { calendarMonth } from './calendar.js';
import { changeRequestState } from './controls.js';
import { decisionWord } from './deals.js';
import { EXPOSURE_DIMENSIONS } from './pacing.js';
import { reportPackageState } from './reporting.js';
import {
  actorId,
  capitalNoticeState,
  dataExceptionState,
  documentReviewStatus,
  expectedDocumentStatus,
  extractionRunState,
  filterText,
  isoDate,
  stagingState,
  tradeTicketState,
  uuid,
  valuationState,
  valueCreationStatus,
  wireInstructionState,
} from './schemas.js';
import { VALUATION_SUGGESTION_STATES } from './suggestions.js';

/*
 * The lists of the portal (decision 0041, D31): each by a name of its own, the route that answers
 * it and, for the main list of a page, what the page's address keeps. The address is the one place
 * a list's search, filters, order and grouping live, so a link, the back button, a view that is
 * kept and a file of the rows all mean the same rows. A value an address cannot mean is dropped,
 * never an error page.
 */

/** What a filter of a list holds, which decides what may stand in the address for it. */
export type ListFilterKind =
  /** Words a person types. They may name a company or a client, so no trail keeps them. */
  | 'words'
  /** One of a few values. */
  | 'choice'
  /** A code of the taxonomy ("deal_type.co_invest_equity"). */
  | 'code'
  /** The id of a record, which the reader may or may not be allowed to see. */
  | 'record'
  /** The id of a person who uses the portal. */
  | 'person'
  | 'date'
  | 'month'
  | 'year'
  /** A name the portal gives, such as the action of an event. */
  | 'name';

export interface ListFilter {
  /** What the filter is called over its control and in a file of the rows. */
  label: string;
  kind: ListFilterKind;
  /** The values of a choice. */
  values?: readonly string[];
}

export interface ListDefinition {
  /** What the list is called: in the audit trail and on the first sheet of a file of it. */
  title: string;
  /** The route that answers it, as `mayCall` takes one: who may ask it may take the list away. */
  route: string;
  /** The kind of record it belongs to, as the audit trail names one, when it is a table of a record's page. */
  of?: string;
  /** Whether it stands on a page of no record as well: the weekly report as it is, before one is issued. */
  orOfNone?: true;
  /** The page it is the main list of, which keeps its filters in the address and the views of it. */
  page?: string;
  filters?: Readonly<Record<string, ListFilter>>;
}

/** A table of the page of one record. */
const of =
  <const R extends string>(kind: string, route: R) =>
  (title: string, from: string = route): ListDefinition & { of: string } => ({
    title,
    route: from,
    of: kind,
  });
const ofInvestment = of('core.investment', '/investments/{id}');
const ofVehicle = of('core.vehicle', '/vehicles/{id}');
const ofSponsor = of('core.sponsor', '/sponsors/{id}');
const ofClient = of('core.client', '/clients');
const weekly = of('weekly_issue', '/reports/weekly');
const ofIssue = (title: string): ReturnType<typeof weekly> => ({
  ...weekly(title),
  orOfNone: true,
});
const ofPackage = of('rpt.package', '/report-packages/{id}');
const ofNotice = of('mon.capital_notice', '/capital-notices/{id}');
const ofRun = of('doc.extraction_run', '/extraction/runs/{id}');
const ofDeal = of('deal.opportunity', '/opportunities/{id}');
/** What stands beside a deal. */
const besideDeal = of('deal.opportunity', '/opportunities/{id}/dossier');
const ofFile = of('stg.intake_file', '/intake/files/{id}');
const ofValuation = of('mon.valuation', '/valuations/{id}');

const search: ListFilter = { label: 'Search', kind: 'words' };
const choice = <const V extends readonly string[]>(
  label: string,
  values: V,
): ListFilter & { values: V } => ({ label, kind: 'choice', values });
const record = (label: string): ListFilter => ({ label, kind: 'record' });
const code = (label: string): ListFilter => ({ label, kind: 'code' });
const day = (label: string): ListFilter => ({ label, kind: 'date' });
const name = (label: string): ListFilter => ({ label, kind: 'name' });

const stagedRows = { state: choice('State', stagingState.options), q: search };
/** The two tabs that narrow the rows of value creation, by the names their address has them. */
const bridgedPositions = {
  vehicleId: record('Vehicle'),
  sponsorId: record('Sponsor'),
  sector: code('Sector'),
  dealType: code('Deal type'),
  entryYear: { label: 'Entry year', kind: 'year' },
  status: choice('Status', valueCreationStatus.options),
} as const satisfies Record<string, ListFilter>;

/** What the map and the list under it are narrowed by. */
const onTheMap = {
  /** Absent, both kinds of deal the map is for. */
  dealType: choice('Deal type', [
    'deal_type.co_invest_equity',
    'deal_type.cv_single_asset',
    'none',
  ]),
  /** Absent, the positions still held. */
  status: choice('Status', ['realized', 'all']),
  vehicle: record('Vehicle'),
  sector: code('Sector'),
} as const satisfies Record<string, ListFilter>;

/** What the log of offers and its sums by sponsor are narrowed by. */
const offered = {
  sponsor: record('Sponsor'),
  from: day('Offered from'),
  to: day('Offered to'),
} as const satisfies Record<string, ListFilter>;

/** What the positions can be put under a heading by. */
export const POSITION_GROUPS = [
  'vehicle',
  'sponsor',
  'dealType',
  'sector',
  'geography',
  'vintage',
] as const;
/** What the exposure is cut by. */
export const EXPOSURE_GROUPS = [
  'sector',
  'geography',
  'dealType',
  'vehicle',
  'sponsor',
  'vintage',
  'currency',
] as const;
/** What the positions can be put in order by; with a minus, from the largest or the last. */
export const POSITION_ORDERS = [
  'number',
  'company',
  'invested',
  'distributed',
  'nav',
  'moic',
  'irr',
  'status',
  'vehicle',
  'sponsor',
  'dealType',
  'sector',
  'geography',
  'entry',
] as const;

export const LISTS = {
  positions: {
    title: 'Positions',
    route: '/investments',
    page: '/portfolio',
    filters: {
      q: search,
      /** Absent, the positions still held. */
      status: choice('Status', ['realized', 'all']),
      vehicle: record('Vehicle'),
      sponsor: record('Sponsor'),
      dealType: code('Deal type'),
      sector: code('Sector'),
      geography: code('Geography'),
      vintage: { label: 'Vintage', kind: 'year' },
      sort: choice(
        'Sorted by',
        POSITION_ORDERS.flatMap((order) => [order, `-${order}`] as const),
      ),
      group: choice('Grouped by', POSITION_GROUPS),
    },
  },
  vehicles: {
    title: 'Vehicles',
    route: '/vehicles',
    page: '/portfolio/vehicles',
    filters: { q: search },
  },
  flagged: {
    title: 'Flagged positions',
    route: '/monitoring/watchlist',
    page: '/portfolio/watchlist',
    filters: { severity: choice('Severity', ['bad', 'watch']) },
  },
  without_figures: { title: 'Positions without figures', route: '/monitoring/watchlist' },
  monitoring: {
    title: 'Monitoring board',
    route: '/monitoring/board',
    page: '/portfolio/monitoring',
    /** Absent, the quarter and the day are the API's. */
    filters: { quarter: day('Quarter'), asOf: day('Judged as of') },
  },
  exposure: {
    title: 'Exposure',
    route: '/analytics/summary',
    page: '/analytics',
    /** Absent, by sector. */
    filters: { by: choice('Grouped by', EXPOSURE_GROUPS) },
  },
  cash_years: { title: 'Cash flows by year', route: '/analytics/summary' },
  largest: { title: 'Largest positions', route: '/analytics/summary' },
  'pacing.ranges': {
    title: 'Shares against target ranges',
    route: '/analytics/pacing',
    filters: { by: choice('Grouped by', EXPOSURE_DIMENSIONS) },
  },
  value_creation: {
    title: 'Value creation by position',
    route: '/analytics/value-creation',
    page: '/analytics/value-creation',
    filters: bridgedPositions,
  },
  entry_multiple: {
    title: 'By entry purchase multiple',
    route: '/analytics/value-creation',
    page: '/analytics/entry-metrics',
    filters: bridgedPositions,
  },
  entry_leverage: {
    title: 'By entry net leverage',
    route: '/analytics/value-creation',
    page: '/analytics/entry-metrics',
    filters: bridgedPositions,
  },
  map: {
    title: 'Positions on the map',
    route: '/investments',
    page: '/analytics/map',
    filters: onTheMap,
  },
  'map.unplaced': {
    title: 'Positions not on the map',
    route: '/investments',
    filters: onTheMap,
  },
  credit_book: { title: 'Credit positions', route: '/investments' },
  realized: { title: 'Realized positions', route: '/investments' },
  clients: {
    title: 'Clients',
    route: '/clients',
    page: '/reporting/clients',
    filters: { q: search },
  },
  sponsors: {
    title: 'Sponsors',
    route: '/sponsors',
    page: '/sponsors',
    filters: { q: search },
  },
  deals: {
    title: 'Pipeline',
    route: '/opportunities',
    page: '/pipeline',
    filters: {
      q: search,
      lead: { label: 'Deal lead', kind: 'person' },
      dealType: code('Deal type'),
    },
  },
  decisions: {
    title: 'Decisions',
    route: '/deals/decisions',
    page: '/pipeline/decisions',
    filters: {
      q: search,
      decision: choice('Decision', decisionWord.options),
      sponsor: record('Sponsor'),
      reason: code('Reason of a pass'),
      from: day('Decided from'),
      to: day('Decided to'),
    },
  },
  coming_back: { title: 'Funds coming back', route: '/deals/coming-back' },
  closings: {
    title: 'Closings of a month',
    route: '/closings',
    /** Absent, the newest month with a closing to confirm. */
    filters: { month: { label: 'Month', kind: 'month' } },
  },
  'offers.by_sponsor': {
    title: 'Offers by sponsor',
    route: '/deals/offers',
    page: '/analytics/offers',
    filters: offered,
  },
  offers: {
    title: 'Offers and answers',
    route: '/deals/offers',
    page: '/analytics/offers',
    filters: offered,
  },
  'opportunity.stages': ofDeal('Stage history'),
  'opportunity.tasks': ofDeal('Diligence tasks'),
  'opportunity.decisions': ofDeal('IC decisions'),
  'opportunity.allocations': ofDeal('Allocations'),
  'opportunity.positions': ofDeal('Positions'),
  'opportunity.checklist': ofDeal('Closing checklist', '/closings/{id}'),
  'opportunity.terms': ofDeal('Legal terms', '/closings/{id}'),
  'opportunity.documents': ofDeal('Documents', '/documents'),
  'opportunity.earlier_deals': besideDeal('Earlier deals'),
  'opportunity.sponsor_positions': besideDeal('Our positions with the sponsor'),
  'opportunity.earlier_funds': besideDeal('Earlier funds'),
  'opportunity.conflict_looks': besideDeal('Looks for a conflict'),
  'opportunity.background_checks': besideDeal('Background checks'),
  'opportunity.votes': besideDeal('Votes'),
  'opportunity.papers': besideDeal('Papers sent'),
  'opportunity.split': besideDeal('Shares between our vehicles'),
  'opportunity.follow_ups': besideDeal('What became of it'),
  notices: {
    title: 'Capital notices',
    route: '/capital-notices',
    page: '/capital-activity',
    filters: {
      q: search,
      state: choice('State', capitalNoticeState.options),
      type: code('Type'),
      vehicle: record('Vehicle'),
      /** Absent, the settled ones are listed too. */
      settled: choice('Settled notices', ['no']),
    },
  },
  documents: {
    title: 'Documents',
    route: '/documents',
    page: '/documents',
    filters: {
      q: search,
      type: code('Type'),
      status: choice('Status', documentReviewStatus.options),
      period: day('Period end'),
    },
  },
  review_queue: { title: 'Review queue', route: '/documents/review-queue' },
  expected: {
    title: 'Expected documents',
    route: '/expected-documents',
    page: '/documents/expected',
    filters: {
      period: day('Period end'),
      status: choice('Status', expectedDocumentStatus.options),
      /** Absent, today. */
      asOf: day('Judged as of'),
    },
  },
  valuations: {
    title: 'Valuations',
    route: '/valuations',
    page: '/valuations',
    filters: {
      q: search,
      /** Absent, the latest quarter with a version. */
      period: day('Period'),
      state: choice('State', valuationState.options),
      vehicle: record('Vehicle'),
    },
  },
  'valuations.missing': { title: 'Missing marks', route: '/investments' },
  change_requests: {
    title: 'Change requests',
    route: '/change-requests',
    page: '/valuations/changes',
    filters: {
      state: choice('State', changeRequestState.options),
      position: record('Position'),
    },
  },
  'change_requests.unapplied': {
    title: 'Unapplied change requests',
    route: '/change-requests',
  },
  suggestions: {
    title: 'Valuation suggestions',
    route: '/valuation-suggestions',
    page: '/valuations/suggestions',
    /** Absent, the open ones. */
    filters: { state: choice('State', [...VALUATION_SUGGESTION_STATES, 'all']) },
  },
  'suggestion.inputs': {
    title: 'Inputs',
    route: '/valuation-suggestions/{id}',
    of: 'mon.valuation_suggestion',
  },
  'valuation.approvals': ofValuation('Approvals'),
  'valuation.changes': ofValuation('Open change requests'),
  commitments: {
    title: 'Commitments',
    route: '/commitments',
    page: '/capital-activity/commitments',
    filters: { q: search, vehicle: record('Vehicle') },
  },
  'notices.attention': { title: 'Notices in flight or due soon', route: '/capital-notices' },
  'notice.cash_flows': ofNotice('Cash flows'),
  wires: {
    title: 'Wire instructions',
    route: '/wire-instructions',
    page: '/capital-activity/wires',
    filters: {
      state: choice('State', wireInstructionState.options),
      counterparty: { label: 'Counterparty', kind: 'words' },
    },
  },
  'wire.versions': {
    title: 'Versions of this counterparty',
    route: '/wire-instructions/{id}',
    of: 'mon.wire_instruction',
  },
  tickets: {
    title: 'Trade tickets',
    route: '/trade-tickets',
    page: '/capital-activity/tickets',
    filters: { state: choice('State', tradeTicketState.options) },
  },
  /** The list of one kind; the kind is its filter. */
  records: {
    title: 'Records',
    route: '/book/records/{kind}',
    filters: { kind: choice('Kind', BOOK_KINDS), q: search },
  },
  record_kinds: { title: 'Kinds of record', route: '/book/records' },
  book: { title: 'Everything on record', route: '/book/records' },
  gaps: { title: 'What is missing', route: '/data/missing' },
  files_taken_in: { title: 'Files taken in', route: '/intake/files' },
  intake_files: { title: 'Intake files', route: '/intake/files' },
  drops: { title: 'Waiting in the drop folders', route: '/intake/files' },
  'intake.rows': { ...ofFile('Staged rows'), filters: stagedRows },
  'file.totals': ofFile('Control totals', '/book/files/{id}'),
  'file.figures': ofFile('The book before and after', '/book/files/{id}'),
  'file.left': ofFile('Rows to settle', '/book/files/{id}'),
  weekly_files: {
    title: 'Weekly files',
    route: '/intake/files',
    page: '/data/weekly',
    filters: { status: choice('Status', stagingState.options) },
  },
  'weekly_file.rows': {
    ...ofFile('Staged weekly values', '/intake/weekly/files/{id}'),
    filters: stagedRows,
  },
  reconcile_runs: { title: 'Reconcile runs', route: '/intake/files' },
  'reconcile_run.rows': ofFile('Reconciled positions', '/intake/lookthrough/runs/{id}'),
  taxonomy: {
    title: 'Taxonomy',
    route: '/taxonomy',
    page: '/data/taxonomy',
    filters: { q: search },
  },
  definitions: {
    title: 'Definitions',
    route: '/data-dictionary',
    page: '/data/dictionary',
    filters: { q: search },
  },
  'definitions.columns': {
    title: 'Columns of the data file',
    route: '/data-dictionary',
    page: '/data/dictionary',
    filters: { q: search },
  },
  audit: {
    title: 'Audit trail',
    route: '/audit/events',
    page: '/admin/audit',
    filters: {
      person: { label: 'Person', kind: 'person' },
      action: name('Action'),
      record: record('Record'),
      q: search,
      from: day('From'),
      to: day('To'),
      /** Absent, only what was changed. */
      opened: choice('What was only opened', ['yes']),
    },
  },
  roles: { title: 'What each role sees', route: '/walls' },
  flags: { title: 'Feature flags', route: '/flags' },
  switches: { title: 'Kill switches', route: '/flags' },
  exceptions: {
    title: 'Data exceptions',
    route: '/data-exceptions',
    page: '/data/exceptions',
    filters: {
      state: choice('State', dataExceptionState.options),
      source: name('Source'),
      severity: code('Severity'),
      file: record('File'),
    },
  },
  batches: { title: 'Extraction batches', route: '/extraction/batches' },
  runs: {
    title: 'Extraction runs',
    route: '/extraction/runs',
    page: '/documents/extraction',
    filters: { state: choice('State', extractionRunState.options) },
  },
  'run.values': ofRun('Extracted values'),
  'vehicle.schedule': ofVehicle('Schedule of investments'),
  'vehicle.fund_commitments': ofVehicle('Fund commitments'),
  'vehicle.client_commitments': ofVehicle('Client commitments'),
  'vehicle.plan': ofVehicle('Commitments against plan', '/analytics/pacing'),
  'sponsor.funds': ofSponsor('Funds'),
  'sponsor.positions': ofSponsor('Our positions'),
  'sponsor.commitments': ofSponsor('Commitments'),
  'sponsor.fund_companies': ofSponsor('What its funds hold'),
  'sponsor.contacts': ofSponsor('Contacts', '/sponsors/{id}/contacts'),
  'sponsor.coming_back': ofSponsor('Coming back', '/deals/coming-back'),
  'sponsor.offers': ofSponsor('Offers and answers', '/deals/offers'),
  'client.vehicles': ofClient('Share of each vehicle'),
  'client.commitments': ofClient('Own commitments'),
  'client.records': ofClient('What is kept of a client'),
  relations: { title: 'Clients and prospects', route: '/book/records' },
  relations_due: { title: 'Due with clients', route: '/book/records' },
  'weekly.by_vehicle': ofIssue('By vehicle'),
  'weekly.movers': ofIssue('Movers'),
  'weekly.capital': ofIssue('Capital activity'),
  'weekly.stages': ofIssue('Pipeline by stage'),
  'weekly.deals': ofIssue('Live deals'),
  'weekly.moves': ofIssue('Closed or passed'),
  'weekly.schedule': ofIssue('Schedule of investments'),
  issues: { title: 'Issued reports', route: '/reports/weekly/issues' },
  packages: {
    title: 'Client packages',
    route: '/report-packages',
    page: '/reporting/packages',
    filters: { client: record('Client'), state: choice('State', reportPackageState.options) },
  },
  'package.send_backs': ofPackage('Sent back'),
  'package.checks': ofPackage('Checks'),
  'package.positions': ofPackage('Positions'),
  'package.footnotes': ofPackage('Footnotes'),
  'package.client_share': ofPackage('Client share'),
  'package.explanations': ofPackage('Tie-out explanations'),
  'package.runs': ofPackage('Change log'),
  'package.overrides': ofPackage('Overrides'),
  'package.override_log': ofPackage('Overrides set or withdrawn'),
  'deal.performance': ofInvestment('Financial performance'),
  'deal.statements': ofInvestment('As stated'),
  'deal.suggested': ofInvestment('Suggested mark', '/valuation-suggestions'),
  'deal.valuations': ofInvestment('Valuation versions'),
  'deal.cash_flows': ofInvestment('Cash flows'),
  'deal.quarters': ofInvestment('Quarterly financials', '/investments/{id}/performance'),
  'deal.credit_quarters': ofInvestment('Credit metrics', '/investments/{id}/performance'),
  'deal.amortization': ofInvestment('Amortization schedule', '/investments/{id}/performance'),
  'deal.call_protection': ofInvestment('Call protection', '/investments/{id}/performance'),
  'deal.covenants': ofInvestment('Covenants', '/investments/{id}/performance'),
  'deal.plan_progress': ofInvestment(
    'Value creation against plan',
    '/investments/{id}/underwriting',
  ),
  'deal.plan': ofInvestment('Plan of the base case', '/investments/{id}/underwriting'),
  'deal.cases': ofInvestment('Versions of the base case', '/investments/{id}/underwriting'),
  cases_waiting: { title: 'Base cases to confirm', route: '/underwriting-cases/waiting' },
  'deal.classes': ofInvestment('Classes of the company', '/investments/{id}/securities'),
  'deal.sale': ofInvestment('A sale, class by class', '/investments/{id}/capital-structure'),
  'deal.sale_changes': ofInvestment(
    'Where the split changes',
    '/investments/{id}/capital-structure',
  ),
  'deal.since_entry': ofInvestment('Entry against current', '/investments/{id}/value-creation'),
  'deal.notices': ofInvestment('Capital notices', '/capital-notices'),
  'deal.change_requests': ofInvestment('Change requests', '/change-requests'),
  'deal.documents': ofInvestment('Documents', '/documents'),
  'deal.expected': ofInvestment('Expected documents', '/expected-documents'),
  'deal.sponsor_funds': ofInvestment('Sponsor funds', '/sponsors/{id}'),
  'deal.sponsor_positions': ofInvestment('Other positions', '/sponsors/{id}'),
} as const satisfies Record<string, ListDefinition>;

/** What the lists were called that are no more: the audit trail holds downloads of them. */
export const FORMER_LISTS: Readonly<Record<string, string>> = { passed: 'Pass log' };

export type ListName = keyof typeof LISTS;
export const LIST_NAMES = Object.keys(LISTS) as [ListName, ...ListName[]];
type FiltersOf<L extends ListName> = (typeof LISTS)[L] extends { filters: infer F } ? F : never;
type ValueOf<F> = F extends { values: readonly (infer V extends string)[] } ? V : string;

/** The filters of a list as its address has them: only the ones that are set. */
export type ListAddress<L extends ListName = ListName> = {
  [K in Extract<keyof FiltersOf<L>, string>]?: ValueOf<FiltersOf<L>[K]>;
};

const LONGEST_NAME = 100;
const SHAPES: Readonly<Record<ListFilterKind, z.ZodType<string>>> = {
  words: filterText,
  choice: filterText,
  code: filterText.regex(/^[a-z][a-z0-9_]*\.[a-z0-9_]+$/),
  record: uuid,
  person: actorId,
  date: isoDate,
  month: calendarMonth,
  year: filterText.regex(/^(?:19|20)\d{2}$/),
  name: filterText.max(LONGEST_NAME),
};

/** Whether a filter can hold a value. */
export const filterHolds = (filter: ListFilter, value: string): boolean =>
  SHAPES[filter.kind].safeParse(value).success && (filter.values?.includes(value) ?? true);

/** A value of an address as text: a router reads `?q=2021` as a number and `?q=true` as a yes. */
const asText = (value: unknown): string =>
  typeof value === 'string'
    ? value.trim()
    : typeof value === 'number' || typeof value === 'boolean'
      ? String(value)
      : '';

/** The filters a list has. */
export const filtersOf = (list: ListName): Readonly<Record<string, ListFilter>> => {
  const { filters = {} }: ListDefinition = LISTS[list];
  return filters;
};

/** What an address says of some filters: those it has, each with a value it can hold. */
export function listFilters(
  filters: Readonly<Record<string, ListFilter>>,
  address: Readonly<Record<string, unknown>>,
): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const [key, filter] of Object.entries(filters)) {
    const value = asText(address[key]);
    if (value !== '' && filterHolds(filter, value)) kept[key] = value;
  }
  return kept;
}

/** What an address says about a list. */
export const listAddress = <L extends ListName>(
  list: L,
  address: Readonly<Record<string, unknown>>,
): ListAddress<L> =>
  // Each value was held to its own filter, which is what the type says of it.
  listFilters(filtersOf(list), address) as ListAddress<L>;
