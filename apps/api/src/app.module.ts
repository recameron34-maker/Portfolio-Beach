import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AnalyticsController } from './analytics/analytics.controller.js';
import { AnalyticsService } from './analytics/analytics.service.js';
import { PacingService } from './analytics/pacing.service.js';
import { AuditController } from './audit/audit.controller.js';
import { AuditService } from './audit/audit.service.js';
import { AuthController } from './auth/auth.controller.js';
import { BookController } from './book/book.controller.js';
import { BookService } from './book/book.service.js';
import { CapitalController } from './capital/capital.controller.js';
import { CapitalService } from './capital/capital.service.js';
import { WiresController } from './capital/wires.controller.js';
import { WiresService } from './capital/wires.service.js';
import { ChangeRequestsController } from './change-requests/change-requests.controller.js';
import { ChangeRequestsService } from './change-requests/change-requests.service.js';
import { ClosingController } from './closing/closing.controller.js';
import { ClosingService } from './closing/closing.service.js';
import { IdentityMiddleware } from './auth/identity.middleware.js';
import { AuthGuard } from './auth/principal.js';
import { FIELD_CIPHER } from './common/fieldCipher.js';
import { IdempotencyInterceptor } from './common/idempotency.js';
import { ProblemFilter } from './common/problem.js';
import {
  ACCOUNTING_LAYOUT,
  BOOK_READER,
  CLOSING_CHECKLIST,
  DILIGENCE_TEMPLATES,
  LOOKTHROUGH_MAPPING,
  OPS_DROP_TEMPLATES,
  PACING_CONFIG,
  SECURITIES_CONFIG,
  ADAPTERS,
  CONFIG,
  DB_HANDLE,
  DEFINITIONS,
  LOGGER,
  MOCK_USERS,
  PACKAGE_FILE_RENDERER,
  WEEKLY_FILE_RENDERER,
  REPORT_TEMPLATES,
  CLIENT_REPORTS,
  DESK,
} from './common/tokens.js';
import type { Runtime } from './composition.js';
import { DataController } from './data/data.controller.js';
import { DbService } from './db/db.service.js';
import { DisclosuresController } from './disclosures/disclosures.controller.js';
import { DisclosuresService } from './disclosures/disclosures.service.js';
import { SecuritiesController } from './securities/securities.controller.js';
import { SecuritiesService } from './securities/securities.service.js';
import { StatisticsController } from './statistics/statistics.controller.js';
import { StatisticsService } from './statistics/statistics.service.js';
import { DistributionsController } from './distributions/distributions.controller.js';
import { DistributionsService } from './distributions/distributions.service.js';
import { DocumentsController } from './documents/documents.controller.js';
import { DocumentsService } from './documents/documents.service.js';
import { ExpectedDocumentsService } from './documents/expected.service.js';
import { EXTRACTION_SCHEMAS } from './documents/settings.js';
import { ExceptionsController } from './exceptions/exceptions.controller.js';
import { ExtractionController } from './extraction/extraction.controller.js';
import { ExtractionService } from './extraction/extraction.service.js';
import { ExtractionReviewService } from './extraction/review.service.js';
import { ExtractionRunner } from './extraction/runner.js';
import { HIGHLIGHT_STYLE, loadHighlightStyle } from './extraction/settings.js';
import { ExceptionsService } from './exceptions/exceptions.service.js';
import { FlagsController } from './flags/flags.controller.js';
import { FlagsService } from './flags/flags.service.js';
import { HealthController } from './health/health.controller.js';
import { IntakeController } from './intake/intake.controller.js';
import { IntakeService } from './intake/intake.service.js';
import { OpsDropController } from './intake/ops-drop/ops-drop.controller.js';
import { OpsDropService } from './intake/ops-drop/ops-drop.service.js';
import { WeeklyController } from './intake/weekly/weekly.controller.js';
import { WeeklyService } from './intake/weekly/weekly.service.js';
import { LookthroughController } from './intake/lookthrough/lookthrough.controller.js';
import { LookthroughService } from './intake/lookthrough/lookthrough.service.js';
import { CapitalLeftController } from './capital-left/capital-left.controller.js';
import { CapitalLeftService } from './capital-left/capital-left.service.js';
import { LimitsController } from './limits/limits.controller.js';
import { LimitsService } from './limits/limits.service.js';
import { CompaniesController } from './companies/companies.controller.js';
import { CompaniesService } from './companies/companies.service.js';
import { LedgerController } from './ledger/ledger.controller.js';
import { LedgerService } from './ledger/ledger.service.js';
import { MissingController } from './missing/missing.controller.js';
import { MissingService } from './missing/missing.service.js';
import { MonitoringController } from './monitoring/monitoring.controller.js';
import { MonitoringService } from './monitoring/monitoring.service.js';
import { PerformanceController } from './performance/performance.controller.js';
import { PerformanceService } from './performance/performance.service.js';
import { PipelineController } from './pipeline/pipeline.controller.js';
import { PipelineService } from './pipeline/pipeline.service.js';
import { PortfolioController } from './portfolio/portfolio.controller.js';
import { PortfolioService } from './portfolio/portfolio.service.js';
import { PackagesController } from './packages/packages.controller.js';
import { PackagesService } from './packages/packages.service.js';
import { ReportsController } from './reports/reports.controller.js';
import { ReportsService } from './reports/reports.service.js';
import { ExportsController } from './exports/exports.controller.js';
import { ExportsService } from './exports/exports.service.js';
import { ViewsController } from './views/views.controller.js';
import { ViewsService } from './views/views.service.js';
import { SearchController } from './search/search.controller.js';
import { SearchService } from './search/search.service.js';
import { SponsorsController } from './sponsors/sponsors.controller.js';
import { CaptureService } from './relationships/capture.service.js';
import { NextStepsService } from './relationships/next-steps.service.js';
import { NotesController } from './relationships/notes.controller.js';
import { NotesService } from './relationships/notes.service.js';
import { RelationshipsController } from './relationships/relationships.controller.js';
import { RelationshipsService } from './relationships/relationships.service.js';
import { SponsorsService } from './sponsors/sponsors.service.js';
import { SuggestionDerivationService } from './suggestions/derivation.service.js';
import { SuggestionsController } from './suggestions/suggestions.controller.js';
import { SuggestionsService } from './suggestions/suggestions.service.js';
import { UnderwritingController } from './underwriting/underwriting.controller.js';
import { UnderwritingService } from './underwriting/underwriting.service.js';
import { ValuationsController } from './valuations/valuations.controller.js';
import { ValuationsService } from './valuations/valuations.service.js';
import { ValuationWorkflowService } from './valuations/workflow.service.js';
import { VehiclesController } from './vehicles/vehicles.controller.js';
import { VehiclesService } from './vehicles/vehicles.service.js';
import { CalendarService } from './work/calendar.js';
import { ScheduleController } from './work/schedule.controller.js';
import { ScheduleService } from './work/schedule.service.js';
import { CommentsService } from './work/comments.service.js';
import { TasksService } from './work/tasks.service.js';
import { WorkService } from './work/work.service.js';
import { WorkController } from './work/work.controller.js';

/** Every controller the API serves; the contract parity test reflects on this list. */
export const CONTROLLERS = [
  HealthController,
  AuthController,
  FlagsController,
  PortfolioController,
  DataController,
  MissingController,
  PerformanceController,
  UnderwritingController,
  SecuritiesController,
  DisclosuresController,
  StatisticsController,
  DistributionsController,
  VehiclesController,
  SponsorsController,
  RelationshipsController,
  NotesController,
  ValuationsController,
  SuggestionsController,
  CapitalController,
  WiresController,
  ChangeRequestsController,
  AnalyticsController,
  ReportsController,
  PackagesController,
  AuditController,
  IntakeController,
  OpsDropController,
  WeeklyController,
  LookthroughController,
  BookController,
  ExceptionsController,
  DocumentsController,
  ExtractionController,
  MonitoringController,
  PipelineController,
  ClosingController,
  SearchController,
  ExportsController,
  ViewsController,
  WorkController,
  ScheduleController,
  LedgerController,
  CompaniesController,
  CapitalLeftController,
  LimitsController,
] as const;

@Module({})
export class AppModule implements NestModule {
  static forRuntime(runtime: Runtime): DynamicModule {
    return {
      module: AppModule,
      controllers: [...CONTROLLERS],
      providers: [
        { provide: CONFIG, useValue: runtime.config },
        { provide: DB_HANDLE, useValue: runtime.db },
        { provide: ADAPTERS, useValue: runtime.adapters },
        { provide: MOCK_USERS, useValue: runtime.mockUsers },
        { provide: LOGGER, useValue: runtime.logger },
        { provide: DEFINITIONS, useValue: runtime.definitions },
        { provide: ACCOUNTING_LAYOUT, useValue: runtime.accountingLayout },
        { provide: LOOKTHROUGH_MAPPING, useValue: runtime.lookthroughMapping },
        { provide: OPS_DROP_TEMPLATES, useValue: runtime.opsDropTemplates },
        { provide: BOOK_READER, useValue: runtime.bookReader },
        { provide: CLOSING_CHECKLIST, useValue: runtime.closingChecklist },
        { provide: DILIGENCE_TEMPLATES, useValue: runtime.diligenceTemplates },
        { provide: PACING_CONFIG, useValue: runtime.pacing },
        { provide: SECURITIES_CONFIG, useValue: runtime.securities },
        { provide: REPORT_TEMPLATES, useValue: runtime.reportTemplates },
        { provide: CLIENT_REPORTS, useValue: runtime.clientReports },
        { provide: PACKAGE_FILE_RENDERER, useValue: runtime.packageFileRenderer },
        { provide: WEEKLY_FILE_RENDERER, useValue: runtime.weeklyFileRenderer },
        { provide: EXTRACTION_SCHEMAS, useValue: runtime.extractionSchemas },
        { provide: HIGHLIGHT_STYLE, useValue: loadHighlightStyle(runtime.config.PB_CONFIG_DIR) },
        { provide: FIELD_CIPHER, useValue: runtime.fieldCipher },
        { provide: DESK, useValue: runtime.desk },
        DbService,
        FlagsService,
        PortfolioService,
        MissingService,
        PerformanceService,
        UnderwritingService,
        SecuritiesService,
        DisclosuresService,
        StatisticsService,
        DistributionsService,
        VehiclesService,
        SponsorsService,
        CaptureService,
        RelationshipsService,
        NotesService,
        NextStepsService,
        ValuationsService,
        ValuationWorkflowService,
        SuggestionDerivationService,
        SuggestionsService,
        CapitalService,
        WiresService,
        ChangeRequestsService,
        AnalyticsService,
        PacingService,
        ReportsService,
        PackagesService,
        AuditService,
        IntakeService,
        OpsDropService,
        WeeklyService,
        LookthroughService,
        BookService,
        ExceptionsService,
        DocumentsService,
        ExpectedDocumentsService,
        ExtractionRunner,
        ExtractionService,
        ExtractionReviewService,
        MonitoringService,
        PipelineService,
        ClosingService,
        SearchService,
        ExportsService,
        ViewsService,
        TasksService,
        CommentsService,
        WorkService,
        CalendarService,
        ScheduleService,
        LedgerService,
        CompaniesService,
        CapitalLeftService,
        LimitsService,
        { provide: APP_GUARD, useClass: AuthGuard },
        // Idempotency-Key on the routes the contract marks idempotent (docs/17 section 3).
        { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
        { provide: APP_FILTER, useClass: ProblemFilter },
      ],
    };
  }

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(IdentityMiddleware).forRoutes('*path');
  }
}
