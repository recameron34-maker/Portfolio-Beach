/** Injection tokens for runtime objects built outside Nest (database, adapters, config, logger). */
export const DB_HANDLE = 'PB_DB_HANDLE';
export const ADAPTERS = 'PB_ADAPTERS';
export const CONFIG = 'PB_CONFIG';
export const LOGGER = 'PB_LOGGER';
export const DEFINITIONS = 'PB_DEFINITIONS';
/** config/accounting_layout.json as read from disk; the intake service parses it with @pb/validation. */
export const ACCOUNTING_LAYOUT = 'PB_ACCOUNTING_LAYOUT';
/** config/lookthrough_mapping.json, parsed and checked at startup (LookthroughMapping from @pb/contracts). */
export const LOOKTHROUGH_MAPPING = 'PB_LOOKTHROUGH_MAPPING';
/** config/ops_drop_templates.json, parsed and checked at startup (OpsDropTemplates from @pb/contracts). */
export const OPS_DROP_TEMPLATES = 'PB_OPS_DROP_TEMPLATES';
/** The reader of the team's own files (BookFileReader of book/reader.ts; decision 0041, D7). */
export const BOOK_READER = 'PB_BOOK_READER';
/** config/closing_checklist.json, parsed and checked at startup (ClosingChecklist from @pb/contracts). */
export const CLOSING_CHECKLIST = 'PB_CLOSING_CHECKLIST';
/** config/diligence_templates.json, parsed and checked at startup (DiligenceTemplates from @pb/contracts). */
export const DILIGENCE_TEMPLATES = 'PB_DILIGENCE_TEMPLATES';
/** config/deal_papers.json with the look its papers take (DealPapersSet of deals/settings.ts; decision 0041, D33). */
export const DEAL_PAPERS = 'PB_DEAL_PAPERS';
/** config/pacing.json, parsed and checked at startup (PacingConfig from @pb/contracts). */
export const PACING_CONFIG = 'PB_PACING_CONFIG';
/** config/securities.json, parsed and checked at startup (SecuritiesConfig from @pb/contracts; decision 0035). */
export const SECURITIES_CONFIG = 'PB_SECURITIES_CONFIG';
/** config/report_templates.json, parsed and linted at startup (ReportTemplates from @pb/contracts; decision 0031, D6). */
export const REPORT_TEMPLATES = 'PB_REPORT_TEMPLATES';
/** config/client_reports.json, read against the templates at startup (ClientReports from @pb/contracts; decision 0031, D24). */
export const CLIENT_REPORTS = 'PB_CLIENT_REPORTS';
/** The renderer of a package's files, made at startup from config (PackageFilesRenderer of @pb/report-engine; decision 0031, D1 and D5). */
export const PACKAGE_FILE_RENDERER = 'PB_PACKAGE_FILE_RENDERER';
/** The renderer of a weekly issue's files, made at startup from the same config (WeeklyFileRenderer of @pb/report-engine; decision 0031, D29). */
export const WEEKLY_FILE_RENDERER = 'PB_WEEKLY_FILE_RENDERER';
/**
 * The made-up people of the stand-in sign-in, for the role switcher's list. The one door to the
 * stand-ins (connections/factories.mock.ts) fills it; it is empty when sign-in is anything else.
 */
export const MOCK_USERS = 'PB_MOCK_USERS';
/** How the desk this copy serves works (Desk of composition.ts): whether notices go through trade tickets, and who is a second seat. */
export const DESK = 'PB_DESK';
