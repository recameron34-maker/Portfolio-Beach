/** Navigation groups from docs/06 section 2, with the secondary tabs each area shows. */
export const NAV_GROUPS: { label: string; to: string }[] = [
  { label: 'Home', to: '/' },
  // What waits for the person signed in (decision 0041 D32); a phone opens on it.
  { label: 'My work', to: '/work' },
  // Who does what and when, and what is due (decision 0041 D32).
  { label: 'Team schedule', to: '/schedule' },
  { label: 'Pipeline', to: '/pipeline' },
  { label: 'Portfolio', to: '/portfolio' },
  { label: 'Sponsors', to: '/sponsors' },
  { label: 'Documents', to: '/documents' },
  { label: 'Valuations', to: '/valuations' },
  { label: 'Capital activity', to: '/capital-activity' },
  { label: 'Reporting', to: '/reporting' },
  { label: 'Analytics', to: '/analytics' },
  { label: 'Assistants', to: '/assistants' },
  { label: 'Admin', to: '/admin/flags' },
];

/** How the portal looks and opens for the person signed in (decision 0046): the last line of the menu. */
export const PREFERENCES_LINK = {
  label: 'Preferences',
  to: '/preferences',
  href: '/preferences',
} as const;

// Phase 3: W1 valuations (M10) and change requests (M11)
/** Where the marks worked out from approved statements and reports are read and decided (decision 0023). */
export const SUGGESTIONS_PATH = '/valuations/suggestions';

/**
 * Valuations group tabs: the batch board, the suggested marks and the deal change request queue.
 * The Suggestions tab is shown to the roles that read suggestions only (valuationTabsFor in
 * pages/valuations/suggestions.ts); every other role sees the row without it.
 */
export const VALUATION_TABS = [
  { to: '/valuations', label: 'Board', exact: true },
  { to: SUGGESTIONS_PATH, label: 'Suggestions' },
  { to: '/valuations/changes', label: 'Change requests' },
];

/** Pipeline group tabs (docs/04 M5 and M8): the board, every decision, the funds that come back, the closings of a month. */
export const PIPELINE_TABS = [
  { to: '/pipeline', label: 'Board', exact: true },
  { to: '/pipeline/decisions', label: 'Decisions' },
  { to: '/pipeline/coming-back', label: 'Coming back' },
  { to: '/pipeline/closings', label: 'Closings by month' },
];

export const PORTFOLIO_TABS = [
  { to: '/portfolio', label: 'Positions', exact: true },
  { to: '/portfolio/vehicles', label: 'Vehicles' },
  { to: '/portfolio/watchlist', label: 'Watchlist' },
  { to: '/portfolio/monitoring', label: 'Monitoring' },
];
/** Documents group tabs (docs/04 M3 and M4, decision 0012): the hub, the queue, the tracker and extraction. */
export const DOCUMENTS_TABS = [
  { to: '/documents', label: 'Hub', exact: true },
  { to: '/documents/review', label: 'Review queue' },
  { to: '/documents/expected', label: 'Expected documents' },
  { to: '/documents/extraction', label: 'Extraction' },
];
export const CAPITAL_TABS = [
  { to: '/capital-activity', label: 'Notices', exact: true },
  { to: '/capital-activity/commitments', label: 'Commitments and unfunded' },
  // Phase 3 W2: capital activity (M16), the wire register and the trade tickets.
  { to: '/capital-activity/wires', label: 'Wire register' },
  { to: '/capital-activity/tickets', label: 'Trade tickets' },
];
/** Reporting group tabs: the weekly report, the client packages and their release gate (decision 0024), the clients and the disclosures. */
export const REPORTING_TABS = [
  { to: '/reporting', label: 'Weekly report', exact: true },
  { to: '/reporting/packages', label: 'Packages' },
  { to: '/reporting/clients', label: 'Clients' },
  { to: '/reporting/disclosures', label: 'Disclosures' },
];
export const ANALYTICS_TABS = [
  { to: '/analytics', label: 'Exposure', exact: true },
  // Commitments against plan and shares against target ranges (docs/04 M17, decision 0033).
  { to: '/analytics/pacing', label: 'Pacing and targets' },
  { to: '/analytics/performance', label: 'Performance' },
  { to: '/analytics/value-creation', label: 'Value creation' },
  { to: '/analytics/entry-metrics', label: 'Entry metrics' },
  { to: '/analytics/map', label: 'Map' },
  { to: '/analytics/credit', label: 'Credit book' },
  { to: '/analytics/realizations', label: 'Realizations' },
  // What each manager offered and what we answered (docs/04 M5).
  { to: '/analytics/offers', label: 'Offers' },
  { to: '/analytics/clients', label: 'Clients' },
];
export const ADMIN_TABS = [
  { to: '/admin/flags', label: 'Flags' },
  { to: '/admin/audit', label: 'Audit trail' },
  { to: '/admin/access', label: 'Access and walls' },
  { to: '/admin/health', label: 'Integration health' },
  { to: '/data/health', label: 'Data health' },
  { to: '/data/dictionary', label: 'Data dictionary' },
  { to: '/data/taxonomy', label: 'Taxonomy' },
  { to: '/data/intake', label: 'Intake' },
];

/** The team's own files and records (decision 0041): first in the Data group, and not in the demo. */
export const BOOK_LINKS: { label: string; to: string }[] = [
  { label: 'Add files', to: '/data/add' },
  { label: 'Records', to: '/data/records' },
];

/** The Data group of the main navigation (docs/03 section 4, docs/04 M2); icons live in AppShell. */
export const DATA_LINKS: { label: string; to: string }[] = [
  // What the record still lacks, right after the files and the records that close it.
  { label: 'What is missing', to: '/data/missing' },
  { label: 'Data health', to: '/data/health' },
  { label: 'Data dictionary', to: '/data/dictionary' },
  { label: 'Taxonomy', to: '/data/taxonomy' },
  { label: 'Intake', to: '/data/intake' },
  { label: 'Weekly values', to: '/data/weekly' },
  { label: 'Look-through', to: '/data/lookthrough' },
  { label: 'Exceptions', to: '/data/exceptions' },
];

/**
 * Pages whose work needs something the private portal does not have (decision 0041, D6 and D11):
 * bank details, a connected system or drop folder, a model that reads reports, switches for any
 * of them, or loans of our own. Files come in through Add files there, and its people have seats,
 * not roles.
 */
export const NOT_IN_PRIVATE: ReadonlySet<string> = new Set([
  '/capital-activity/wires',
  '/capital-activity/tickets',
  '/documents/extraction',
  '/analytics/credit',
  '/data/intake',
  '/data/weekly',
  '/data/lookthrough',
  '/admin/flags',
  '/admin/access',
  '/admin/health',
]);

/** The tab of the classes of shares and notes: for a position that holds a company of its own. */
export const SECURITIES_TAB = '/securities';

/** Deal workspace tabs (docs/06 section 2). The Overview tab is the one-pager. */
export const DEAL_TABS = [
  { path: '', label: 'Overview' },
  { path: '/performance', label: 'Performance' },
  { path: '/sponsor', label: 'Sponsor and contacts' },
  { path: '/diligence', label: 'Diligence' },
  { path: '/closing', label: 'Closing' },
  { path: SECURITIES_TAB, label: 'Securities' },
  { path: '/valuations', label: 'Valuations' },
  { path: '/capital', label: 'Capital activity' },
  { path: '/documents', label: 'Documents' },
  { path: '/tasks', label: 'Tasks' },
  { path: '/activity', label: 'Activity' },
] as const;
