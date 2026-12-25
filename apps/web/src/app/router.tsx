import type { ReactNode } from 'react';
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  notFound,
  Outlet,
  redirect,
} from '@tanstack/react-router';
import { AppShell } from '../components/AppShell.js';
import { PageFailed, PageNotFound, PageSkeleton } from '../components/ui.js';
import { useFirstView } from '../lib/kept-views.js';
import { AdminFlagsPage } from '../pages/AdminFlags.js';
import { AccessPage, HealthPage } from '../pages/admin/Admin.js';
import { AuditPage } from '../pages/admin/AuditPage.js';
import { TaxonomyPage } from '../pages/admin/Taxonomy.js';
import {
  AnalyticsLayout,
  ClientAnalyticsTab,
  CreditTab,
  EntryMetricsTab,
  ExposureTab,
  MapTab,
  OffersTab,
  PacingTab,
  PerformanceAnalyticsTab,
  RealizationsTab,
  ValueCreationTab,
} from '../pages/analytics/Analytics.js';
import { parseValueCreationSearch } from '../pages/analytics/value-creation-filters.js';
import { AssistantsPage } from '../pages/assistants/Assistants.js';
import {
  CapitalActivityPage,
  CapitalNoticePage,
  CommitmentsPage,
} from '../pages/capital/CapitalActivity.js';
import { DataDictionaryPage, DataHealthPage } from '../pages/Data.js';
import { AddFilesPage } from '../pages/book/AddFiles.js';
import { DoublePairPage } from '../pages/book/DoublePair.js';
import { DoublesPage } from '../pages/book/Doubles.js';
import { parseDoublesSearch } from '../pages/book/doubles.js';
import { FileTakenInPage } from '../pages/book/FileTakenIn.js';
import { ReadingPage } from '../pages/book/Reading.js';
import { RecordListPage } from '../pages/book/RecordList.js';
import { MissingPage } from '../pages/book/Missing.js';
import { RecordsPage } from '../pages/book/Records.js';
import { IntakePage } from '../pages/intake/Intake.js';
import { IntakeFilePage } from '../pages/intake/IntakeFile.js';
import { WeeklyPage } from '../pages/weekly/Weekly.js';
import { WeeklyFilePage } from '../pages/weekly/WeeklyFile.js';
import { ExceptionDetailPage } from '../pages/exceptions/ExceptionDetail.js';
import { ExceptionsPage } from '../pages/exceptions/Exceptions.js';
import { parseExceptionsSearch } from '../pages/exceptions/exceptions.js';
import { LookthroughPage } from '../pages/lookthrough/Lookthrough.js';
import { LookthroughRunPage } from '../pages/lookthrough/LookthroughRun.js';
import { MonitoringPage } from '../pages/monitoring/Monitoring.js';
import { ActivityTab } from '../pages/deal/ActivityTab.js';
import { CapitalTab } from '../pages/deal/CapitalTab.js';
import { DealWorkspace } from '../pages/deal/DealWorkspace.js';
import { DocumentsTab } from '../pages/deal/DocumentsTab.js';
import { TasksTab } from '../pages/deal/TasksTab.js';
import { PerformanceTab } from '../pages/deal/PerformanceTab.js';
import { SecuritiesTab } from '../pages/deal/SecuritiesTab.js';
import { SponsorTab } from '../pages/deal/SponsorTab.js';
import { ValuationsTab } from '../pages/deal/ValuationsTab.js';
import { DocumentDetailPage } from '../pages/documents/DocumentDetail.js';
import { parseDocumentSearch, parseExpectedSearch } from '../pages/documents/documents.js';
import { DocumentsPage } from '../pages/documents/Documents.js';
import { ExpectedDocumentsPage } from '../pages/documents/ExpectedDocuments.js';
import { ReviewQueuePage } from '../pages/documents/ReviewQueue.js';
import { ExtractionPage } from '../pages/extraction/Extraction.js';
import { ExtractionRunPage } from '../pages/extraction/ExtractionRun.js';
import { HomePage } from '../pages/Home.js';
import { InvestmentDetailPage } from '../pages/InvestmentDetail.js';
import { PipelinePage } from '../pages/pipeline/Pipeline.js';
import { ClosingMonthPage } from '../pages/pipeline/ClosingMonth.js';
import { ComingBackPage } from '../pages/pipeline/ComingBack.js';
import { DecisionsPage } from '../pages/pipeline/Decisions.js';
// Phase 3: W3 pipeline (M5), diligence and closing (M8, M22)
import { ClosingPage } from '../pages/pipeline/Closing.js';
import { NewOpportunityPage } from '../pages/pipeline/NewOpportunity.js';
import { OpportunityPage } from '../pages/pipeline/Opportunity.js';
import { ClosingTab } from '../pages/deal/ClosingTab.js';
import { DiligenceTab } from '../pages/deal/DiligenceTab.js';
import { PortfolioPage } from '../pages/Portfolio.js';
import { VehicleDetailPage, VehiclesPage } from '../pages/portfolio/Vehicles.js';
import { WatchlistPage } from '../pages/portfolio/Watchlist.js';
import { PreferencesPage } from '../pages/preferences/Preferences.js';
import { ClientsPage, WeeklyIssuePage, WeeklyReportPage } from '../pages/reporting/Reporting.js';
import { ClientPage } from '../pages/reporting/ClientPage.js';
import { DisclosuresPage } from '../pages/reporting/Disclosures.js';
// Reporting packages (decision 0024): the list, starting one, and a package with its release gate.
import { PackageDetailPage } from '../pages/reporting/packages/PackageDetail.js';
import { PackagesPage } from '../pages/reporting/packages/Packages.js';
import { parsePackagesSearch } from '../pages/reporting/packages/packages.js';
import { SignInPage } from '../pages/SignIn.js';
import { SponsorDetailPage, SponsorsPage } from '../pages/sponsors/Sponsors.js';
import { ValuationsPage } from '../pages/valuations/Valuations.js';
// Phase 3: W1 valuations (M10) and change requests (M11)
import { ChangeRequestsPage } from '../pages/valuations/ChangeRequests.js';
import { ValuationDetailPage } from '../pages/valuations/ValuationDetail.js';
// Valuation suggestions (decision 0023): marks worked out from approved statements and reports.
import { SuggestionsPage } from '../pages/valuations/Suggestions.js';
import { parseSuggestionsSearch } from '../pages/valuations/suggestions.js';
// Phase 3: W2 capital activity (M16), the wire register, one instruction and the trade tickets.
import { TradeTicketsPage } from '../pages/capital/TradeTickets.js';
import { WireInstructionPage } from '../pages/capital/WireInstruction.js';
import { WireRegisterPage } from '../pages/capital/WireRegister.js';
import { SchedulePage } from '../pages/calendar/SchedulePage.js';
import { parseCalendarSearch } from '../pages/calendar/calendar.js';
import { WorkPage } from '../pages/work/WorkPage.js';
import { parseWorkSearch } from '../pages/work/list.js';
import { previewMode, privateMode } from './env.js';
import { firstPage, opensElsewhere } from './first-page.js';
import { PREFERENCES_LINK } from './nav.js';
import { tabTitle } from './page-names.js';
import { getCredential } from './session.js';

const rootRoute = createRootRoute({
  component: () => <Outlet />,
  notFoundComponent: PageNotFound,
});

const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sign-in',
  component: SignInPage,
  beforeLoad: () => {
    // The private portal's sign-in is the private area's own page, before the app is served.
    // eslint-disable-next-line @typescript-eslint/only-throw-error -- router idiom
    if (privateMode) throw redirect({ to: '/' });
  },
});

/** Everything under the shell needs a credential; without one the user goes to sign-in. */
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  component: function App() {
    useFirstView();
    return <AppShell />;
  },
  notFoundComponent: PageNotFound,
  beforeLoad: ({ location, preload }) => {
    // TanStack Router signals a redirect by throwing its redirect object.
    // eslint-disable-next-line @typescript-eslint/only-throw-error -- router idiom
    if (getCredential() === null) throw redirect({ to: '/sign-in' });
    // eslint-disable-next-line @typescript-eslint/only-throw-error -- router idiom
    if (!preload && opensElsewhere(location.pathname)) throw redirect({ to: firstPage() });
  },
});

const child = <P extends string>(path: P, component: () => ReactNode) =>
  createRoute({ getParentRoute: () => appRoute, path, component });

const homeRoute = child('/', HomePage);
/** What waits (decision 0041 D32): the search says whose, and of which kind. */
const workRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/work',
  component: WorkPage,
  validateSearch: parseWorkSearch,
});
/** What falls on which day (decision 0041 D32): the search says which days, whose and how. */
const scheduleRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/schedule',
  component: SchedulePage,
  validateSearch: parseCalendarSearch,
});
/** How the portal looks and opens for the person signed in (decision 0046). */
const preferencesRoute = child(PREFERENCES_LINK.to, PreferencesPage);
const portfolioRoute = child('/portfolio', PortfolioPage);
const vehiclesRoute = child('/portfolio/vehicles', VehiclesPage);
const vehicleRoute = child('/portfolio/vehicles/$id', VehicleDetailPage);
const watchlistRoute = child('/portfolio/watchlist', WatchlistPage);
const monitoringRoute = child('/portfolio/monitoring', MonitoringPage);

/** Deal workspace: the one-pager is the Overview tab; the other tabs are children (docs/06 section 2). */
const investmentRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/portfolio/$id',
  component: DealWorkspace,
});
const dealTab = <P extends string>(path: P, component: () => ReactNode) =>
  createRoute({ getParentRoute: () => investmentRoute, path, component });
const dealOverviewRoute = dealTab('/', InvestmentDetailPage);
const dealPerformanceRoute = dealTab('/performance', PerformanceTab);
const dealSponsorRoute = dealTab('/sponsor', SponsorTab);
const dealDiligenceRoute = dealTab('/diligence', DiligenceTab);
const dealClosingRoute = dealTab('/closing', ClosingTab);
const dealSecuritiesRoute = dealTab('/securities', SecuritiesTab);
const dealValuationsRoute = dealTab('/valuations', ValuationsTab);
const dealCapitalRoute = dealTab('/capital', CapitalTab);
const dealDocumentsRoute = dealTab('/documents', DocumentsTab);
const dealTasksRoute = dealTab('/tasks', TasksTab);
const dealActivityRoute = dealTab('/activity', ActivityTab);

const pipelineRoute = child('/pipeline', PipelinePage);
// Phase 3: W3 pipeline (M5), diligence and closing (M8, M22). The literal path sits before $id.
const pipelineNewRoute = child('/pipeline/new', NewOpportunityPage);
// What is learned from all the deals together (docs/04 M5 and M8), before $id as well.
const decisionsRoute = child('/pipeline/decisions', DecisionsPage);
const comingBackRoute = child('/pipeline/coming-back', ComingBackPage);
const closingMonthRoute = child('/pipeline/closings', ClosingMonthPage);
const opportunityRoute = child('/pipeline/$id', OpportunityPage);
const opportunityClosingRoute = child('/pipeline/$id/closing', ClosingPage);
const sponsorsRoute = child('/sponsors', SponsorsPage);
const sponsorRoute = child('/sponsors/$id', SponsorDetailPage);
const documentsRoute = child('/documents', DocumentsPage);
const documentsReviewRoute = child('/documents/review', ReviewQueuePage);
/** What each quarter waits for; the search names the manager whose reminder is open. */
const documentsExpectedRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/documents/expected',
  component: ExpectedDocumentsPage,
  validateSearch: parseExpectedSearch,
});
/** A document; the search names the page of it a figure stands on. */
const documentRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/documents/$id',
  component: DocumentDetailPage,
  validateSearch: parseDocumentSearch,
});
const documentsExtractionRoute = child('/documents/extraction', ExtractionPage);
const documentsExtractionRunRoute = child('/documents/extraction/$id', ExtractionRunPage);
const valuationsRoute = child('/valuations', ValuationsPage);
// Phase 3: W1 valuations (M10) and change requests (M11): the queue is listed before the version
const valuationChangesRoute = child('/valuations/changes', ChangeRequestsPage);
/**
 * The suggested marks; the search names the suggestion shown with its workings and the state
 * listed. A value the list does not know is dropped, never an error page. Listed before the
 * version, as the queue is: a static segment outranks the version's $id.
 */
const valuationSuggestionsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/valuations/suggestions',
  component: SuggestionsPage,
  validateSearch: parseSuggestionsSearch,
});
const valuationDetailRoute = child('/valuations/$id', ValuationDetailPage);
const capitalRoute = child('/capital-activity', CapitalActivityPage);
const commitmentsRoute = child('/capital-activity/commitments', CommitmentsPage);
const capitalNoticeRoute = child('/capital-activity/$id', CapitalNoticePage);
// Phase 3: W2 capital activity (M16). Static segments outrank the notice's $id whatever the order.
const capitalWiresRoute = child('/capital-activity/wires', WireRegisterPage);
const capitalWireRoute = child('/capital-activity/wires/$id', WireInstructionPage);
const capitalTicketsRoute = child('/capital-activity/tickets', TradeTicketsPage);
const reportingRoute = child('/reporting', WeeklyReportPage);
// An issued weekly report (decision 0031 D29): the stored content at its own address.
const weeklyIssueRoute = child('/reporting/issues/$id', WeeklyIssuePage);
const clientsRoute = child('/reporting/clients', ClientsPage);
const clientRoute = child('/reporting/clients/$id', ClientPage);
const disclosuresRoute = child('/reporting/disclosures', DisclosuresPage);
// Reporting packages (decision 0024). The other Reporting pages are static segments, which
// outrank a package's $id under its own segment whatever the order.
// The list's search names a released package whose corrected version is being started; anything
// that is not a package id is dropped, never an error page.
const packagesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/reporting/packages',
  component: PackagesPage,
  validateSearch: parsePackagesSearch,
});
const packageRoute = child('/reporting/packages/$id', PackageDetailPage);

const analyticsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/analytics',
  component: AnalyticsLayout,
});
const analyticsTab = <P extends string>(path: P, component: () => ReactNode) =>
  createRoute({ getParentRoute: () => analyticsRoute, path, component });
const analyticsExposureRoute = analyticsTab('/', ExposureTab);
const analyticsPacingRoute = analyticsTab('/pacing', PacingTab);
const analyticsPerformanceRoute = analyticsTab('/performance', PerformanceAnalyticsTab);
/**
 * The two tabs that filter the value creation rows; the search carries the filters, so a filtered
 * view can be shared. A value the contract does not accept is dropped, never an error page.
 */
const filteredAnalyticsTab = <P extends string>(path: P, component: () => ReactNode) =>
  createRoute({
    getParentRoute: () => analyticsRoute,
    path,
    component,
    validateSearch: parseValueCreationSearch,
  });
const analyticsValueCreationRoute = filteredAnalyticsTab('/value-creation', ValueCreationTab);
const analyticsEntryMetricsRoute = filteredAnalyticsTab('/entry-metrics', EntryMetricsTab);
const analyticsMapRoute = analyticsTab('/map', MapTab);
const analyticsCreditRoute = analyticsTab('/credit', CreditTab);
const analyticsRealizationsRoute = analyticsTab('/realizations', RealizationsTab);
const analyticsOffersRoute = analyticsTab('/offers', OffersTab);
const analyticsClientsRoute = analyticsTab('/clients', ClientAnalyticsTab);

const assistantsRoute = child('/assistants', AssistantsPage);
const adminFlagsRoute = child('/admin/flags', AdminFlagsPage);
const adminAuditRoute = child('/admin/audit', AuditPage);
const adminAccessRoute = child('/admin/access', AccessPage);
const adminHealthRoute = child('/admin/health', HealthPage);
const dataAddRoute = child('/data/add', AddFilesPage);
const dataAddFileRoute = child('/data/add/$key', ReadingPage);
/** A file taken in; `takeBack` in the search opens the part that takes it back, for whoever came for that. */
const dataFileRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/data/files/$id',
  component: FileTakenInPage,
  validateSearch: (search: Record<string, unknown>): { takeBack?: boolean } =>
    search.takeBack === true || search.takeBack === 'true' ? { takeBack: true } : {},
});
const dataRecordsRoute = child('/data/records', RecordsPage);
const dataRecordListRoute = child('/data/records/$kind', RecordListPage);
/** Records entered twice; `kind` and `record` in the search are the one it was opened from. */
const dataDoublesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/data/doubles',
  component: DoublesPage,
  validateSearch: parseDoublesSearch,
});
const dataDoublePairRoute = child('/data/doubles/$kind/$stays/$leaves', DoublePairPage);
const dataMissingRoute = child('/data/missing', MissingPage);
const dataHealthRoute = child('/data/health', DataHealthPage);
const dataDictionaryRoute = child('/data/dictionary', DataDictionaryPage);
const dataTaxonomyRoute = child('/data/taxonomy', TaxonomyPage);
const dataIntakeRoute = child('/data/intake', IntakePage);
/** The staged file; `duplicate` in the search says the import that led here staged nothing new. */
const dataIntakeFileRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/data/intake/$id',
  component: IntakeFilePage,
  validateSearch: (search: Record<string, unknown>): { duplicate?: boolean } =>
    search.duplicate === true || search.duplicate === 'true' ? { duplicate: true } : {},
});
const dataWeeklyRoute = child('/data/weekly', WeeklyPage);
/** The staged weekly values file; `duplicate` in the search says the import that led here staged nothing new. */
const dataWeeklyFileRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/data/weekly/$id',
  component: WeeklyFilePage,
  validateSearch: (search: Record<string, unknown>): { duplicate?: boolean } =>
    search.duplicate === true || search.duplicate === 'true' ? { duplicate: true } : {},
});
const dataLookthroughRoute = child('/data/lookthrough', LookthroughPage);
/** A reconcile run; `duplicate` in the search says the reconcile that led here staged nothing new. */
const dataLookthroughRunRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/data/lookthrough/$id',
  component: LookthroughRunPage,
  validateSearch: (search: Record<string, unknown>): { duplicate?: boolean } =>
    search.duplicate === true || search.duplicate === 'true' ? { duplicate: true } : {},
});
/**
 * The exceptions queue; the search carries the API filters and, from a run or a file, that file's
 * id. A state or a severity the queue does not know is dropped, never an error page.
 */
const dataExceptionsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/data/exceptions',
  component: ExceptionsPage,
  validateSearch: parseExceptionsSearch,
});
const dataExceptionRoute = child('/data/exceptions/$id', ExceptionDetailPage);

/** A page only the private portal has (decision 0041): in any other build its address has none. */
const ofPrivatePortal = <P extends string>(
  path: P,
  component: ReturnType<typeof lazyRouteComponent>,
) =>
  createRoute({
    getParentRoute: () => appRoute,
    path,
    component,
    pendingComponent: PageSkeleton,
    beforeLoad: () => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- router idiom
      if (!privateMode) throw notFound();
    },
  });
const guideRoute = ofPrivatePortal(
  '/guide',
  lazyRouteComponent(() => import('../private/GuidePage.js')),
);
const relationsRoute = ofPrivatePortal(
  '/investor-relations',
  lazyRouteComponent(() => import('../private/RelationsPage.js')),
);
const investorRelationsRoute = ofPrivatePortal(
  '/guide/investor-relations',
  lazyRouteComponent(() => import('../private/InvestorRelationsPage.js')),
);
const logosRoute = ofPrivatePortal(
  '/data/logos',
  lazyRouteComponent(() => import('../private/LogosPage.js')),
);
const teamRoute = ofPrivatePortal(
  '/team',
  lazyRouteComponent(() => import('../private/TeamPage.js')),
);

/** Any other address: said inside the frame, so the way to every page is still there. */
const unknownRoute = child('$', PageNotFound);

const routeTree = rootRoute.addChildren([
  signInRoute,
  appRoute.addChildren([
    homeRoute,
    workRoute,
    scheduleRoute,
    preferencesRoute,
    portfolioRoute,
    vehiclesRoute,
    vehicleRoute,
    watchlistRoute,
    monitoringRoute,
    investmentRoute.addChildren([
      dealOverviewRoute,
      dealPerformanceRoute,
      dealSponsorRoute,
      dealDiligenceRoute,
      dealClosingRoute,
      dealSecuritiesRoute,
      dealValuationsRoute,
      dealCapitalRoute,
      dealDocumentsRoute,
      dealTasksRoute,
      dealActivityRoute,
    ]),
    pipelineRoute,
    // Phase 3: W3 pipeline (M5), diligence and closing (M8, M22)
    pipelineNewRoute,
    decisionsRoute,
    comingBackRoute,
    closingMonthRoute,
    opportunityRoute,
    opportunityClosingRoute,
    sponsorsRoute,
    sponsorRoute,
    documentsRoute,
    documentsReviewRoute,
    documentsExpectedRoute,
    documentRoute,
    documentsExtractionRoute,
    documentsExtractionRunRoute,
    valuationsRoute,
    // Phase 3: W1 valuations and change requests
    valuationChangesRoute,
    valuationSuggestionsRoute,
    valuationDetailRoute,
    capitalRoute,
    commitmentsRoute,
    capitalNoticeRoute,
    // Phase 3: W2 capital activity (M16).
    capitalWiresRoute,
    capitalWireRoute,
    capitalTicketsRoute,
    reportingRoute,
    weeklyIssueRoute,
    clientsRoute,
    clientRoute,
    disclosuresRoute,
    packagesRoute,
    packageRoute,
    analyticsRoute.addChildren([
      analyticsExposureRoute,
      analyticsPacingRoute,
      analyticsPerformanceRoute,
      analyticsValueCreationRoute,
      analyticsEntryMetricsRoute,
      analyticsMapRoute,
      analyticsCreditRoute,
      analyticsRealizationsRoute,
      analyticsOffersRoute,
      analyticsClientsRoute,
    ]),
    assistantsRoute,
    adminFlagsRoute,
    adminAuditRoute,
    adminAccessRoute,
    adminHealthRoute,
    dataAddRoute,
    dataAddFileRoute,
    dataFileRoute,
    dataRecordsRoute,
    dataRecordListRoute,
    dataDoublesRoute,
    dataDoublePairRoute,
    dataMissingRoute,
    dataHealthRoute,
    dataDictionaryRoute,
    dataTaxonomyRoute,
    dataIntakeRoute,
    dataIntakeFileRoute,
    dataWeeklyRoute,
    dataWeeklyFileRoute,
    dataLookthroughRoute,
    dataLookthroughRunRoute,
    dataExceptionsRoute,
    dataExceptionRoute,
    guideRoute,
    relationsRoute,
    investorRelationsRoute,
    logosRoute,
    teamRoute,
    unknownRoute,
  ]),
]);

// The demo and the private portal have no server to rewrite deep links: they route through the hash.
export const router = createRouter({
  routeTree,
  defaultPreload: 'intent',
  // The next record gets a page of its own. In the same page, what was typed about one record would
  // stand in the form of the next, and a card that shows its last answer until the next one is
  // there would show the figures of one under the name of the other.
  defaultRemountDeps: ({ params }) => params,
  // The router's own answer to a page that fails takes the frame away with the page.
  defaultErrorComponent: PageFailed,
  ...(previewMode || privateMode ? { history: createHashHistory() } : {}),
});

// The browser's tab, its history and a screen reader say which page is open.
router.subscribe('onResolved', () => {
  document.title = tabTitle(router.state.matches.at(-1)?.fullPath);
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
