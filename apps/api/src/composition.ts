import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertProductionSafe, SystemClock } from '@pb/adapters';
import type { AdapterSet, Clock, IdentityProvider } from '@pb/adapters';
import { AiError, loadExtractionSchemas } from '@pb/ai';
import type { ExtractionSchemas, Truth } from '@pb/ai';
import {
  ADAPTER_SLOTS,
  closingChecklist,
  dealPapersConfig,
  diligenceTemplates,
  lookthroughMapping,
  opsDropTemplates,
  pacingConfig,
  pacingPlansOffRecord,
  readClientReports,
  reportTemplates,
  securitiesConfig,
} from '@pb/contracts';
import type {
  ClientReports,
  ClosingChecklist,
  DiligenceTemplates,
  LookthroughMapping,
  OpsDropTemplates,
  PacingConfig,
  ReportTemplates,
  SecuritiesConfig,
} from '@pb/contracts';
import {
  APP_ROLES,
  SYSTEM_USER_ID,
  createDb,
  dbConfigFromEnv,
  knowsTimeZone,
  migrate,
  schema,
  withUserContext,
} from '@pb/db';
import type { DbHandle, FieldCipher } from '@pb/db';
import {
  lintTemplates,
  packageFilesRenderer,
  renderSettingsOf,
  weeklyFileRenderer,
} from '@pb/report-engine';
import type {
  PackageFilesRenderer,
  PackageRenderSettings,
  WeeklyFileRenderer,
} from '@pb/report-engine';
import { z } from 'zod';
import { sayPlansOffRecord } from './analytics/pacing-plans.js';
import { bookFileReader } from './book/file-reader.js';
import type { BookFileReader } from './book/reader.js';
import { bookSettingsOf } from './book/settings.js';
import type { ApiConfig } from './config.js';
import { fieldCipherFor } from './common/fieldCipher.js';
import { createLogger } from './common/logging.js';
import type { Logger } from './common/logging.js';
import { zodIssues } from './common/problem.js';
import type { MockUser, StandIns } from './connections/factories.mock.js';
import { dealPapersSet } from './deals/settings.js';
import type { DealPapersSet } from './deals/settings.js';
import { documentSettingsOf, extractionSettingsOf } from './documents/settings.js';
import { fitFlagFloorsOf } from './pipeline/fit.js';
import { icConditionTaskConfigOf } from './pipeline/ic.js';
import { checkPipelineSettings } from './pipeline/settings.js';
import { captureSettingsOf } from './relationships/settings.js';
import { suggestionSchemasOf, suggestionSettingsOf } from './suggestions/settings.js';

export interface Runtime {
  config: ApiConfig;
  db: DbHandle;
  adapters: AdapterSet;
  /**
   * The adapter set with nothing wrapped around it, for a test that reaches into a stand-in.
   * Nothing wraps an adapter yet (the guard arrives in slice S8 of decision 0028), so today it
   * holds the same objects as `adapters`.
   */
  raw: AdapterSet;
  /**
   * The made-up people of the stand-in sign-in in use, as it lists them, whoever built it: asked
   * for through the one door to the stand-ins (connections/factories.mock.ts), and empty when
   * sign-in is anything else.
   */
  mockUsers: readonly MockUser[];
  logger: Logger;
  definitions: Record<string, unknown>;
  /** config/accounting_layout.json as parsed JSON; validated where it is used (a bad layout is a 500 there). */
  accountingLayout: unknown;
  /** config/lookthrough_mapping.json, checked at startup: a bad mapping stops the process. */
  lookthroughMapping: LookthroughMapping;
  /** config/ops_drop_templates.json, checked at startup: a bad template file stops the process. */
  opsDropTemplates: OpsDropTemplates;
  /** Reads the team's own files into rows (decision 0041, D7); the one place it is named. */
  bookReader: BookFileReader;
  /** config/extraction_schema.json as @pb/ai loads it, checked at startup: a bad schema file stops the process. */
  extractionSchemas: ExtractionSchemas;
  /** config/closing_checklist.json, checked at startup: the items every closing starts with (docs/04 M8). */
  closingChecklist: ClosingChecklist;
  /** config/diligence_templates.json, checked at startup: the tasks per deal type on entering Diligence (docs/04 M7). */
  diligenceTemplates: DiligenceTemplates;
  /** config/deal_papers.json, checked at startup with the templates it takes its look from: the papers of a deal (docs/04 M5). */
  dealPapers: DealPapersSet;
  /** config/pacing.json, checked at startup (each plan's vehicle against the record too): each vehicle's plan by vintage and the exposure target ranges (docs/04 M17). */
  pacing: PacingConfig;
  /** config/securities.json, checked at startup: the tolerances of the tie-out, the reach of the payoff curve and the roll's tolerance (docs/08 section 15, decision 0035). */
  securities: SecuritiesConfig;
  /** config/report_templates.json, checked and linted at startup: the templates a package's files are made from (docs/04 M14). */
  reportTemplates: ReportTemplates;
  /** config/client_reports.json, checked against the templates at startup: which files a client's package becomes (decision 0031 D24). */
  clientReports: ClientReports;
  /** The renderer of a package's files, with its size limit and its missing-value placeholder from config (decision 0031, D5). */
  packageFileRenderer: PackageFilesRenderer;
  /** The renderer of a weekly issue's files, with the same two settings (decision 0031, D29). */
  weeklyFileRenderer: WeeklyFileRenderer;
  /** The recorded truths of <PB_DOCUMENT_ROOT>/truth/<contentHash>.json, the prototype extractor's fixtures (decision 0012). */
  truths: ReadonlyMap<string, Truth>;
  /** The cipher behind mon.wire_instruction.bank_details_enc (SEC-12.2): the environment's key, or the prototype key outside production. */
  fieldCipher: FieldCipher;
  /** How the desk this copy serves works, where the rules of My work depend on it (decision 0041 D32). */
  desk: Desk;
}

/** What the rules of My work ask about the desk, so that none of them asks where the app runs. */
export interface Desk {
  /** Notices are put through a trade ticket. Without one, a reviewed notice waits for its payment. */
  tradeTickets: boolean;
  /** A person on record who is a second seat of somebody already on it: nobody gives them a task. */
  isSecondSeat: (externalId: string) => boolean;
}

/** A desk with everything the app has. */
export const WHOLE_DESK: Desk = { tradeTickets: true, isSecondSeat: () => false };

export interface RuntimeOverrides {
  db?: DbHandle;
  adapters?: Partial<AdapterSet>;
  logger?: Logger;
  mockUsers?: readonly MockUser[];
  clock?: Clock;
  /** A reader that hands in rows in place of the one that reads files. */
  bookReader?: BookFileReader;
  /** The environment the field key is read from (PB_FIELD_KEY_HEX); process.env when omitted. */
  env?: NodeJS.ProcessEnv;
}

/**
 * The users block of the synthetic dataset. Roles are checked by value against the application
 * roles: the roles of a principal travel to Postgres as one comma-joined setting, so a role string
 * such as "viewer,service" from a users file would otherwise sign in as the system actor (SEC-5.3).
 */
const datasetUsers = z.object({
  users: z
    .array(
      z.object({
        id: z.string().min(1),
        externalId: z.string().min(1),
        displayName: z.string().min(1),
        roles: z.array(z.enum(APP_ROLES)),
        clientIds: z.array(z.string().min(1)).optional(),
      }),
    )
    .optional(),
});

/**
 * Mock sign-in users come from the synthetic dataset so the role switcher and the seeded database
 * agree. Only the door to the stand-ins (connections/factories.mock.ts) calls this and
 * dropFolders at run time; the two stay here because they need nothing from the mock entry point.
 */
export function loadMockUsers(path: string): MockUser[] {
  if (!existsSync(path)) return [];
  const parsed = datasetUsers.safeParse(JSON.parse(readFileSync(path, 'utf8')));
  if (!parsed.success) {
    const issues = zodIssues(parsed.error)
      .map((i) => `${i.path}: ${i.message}`)
      .join('; ');
    throw new Error(`mock users file is not valid (${path}): ${issues}`);
  }
  return (parsed.data.users ?? []).map((u) => ({
    id: u.id,
    externalId: u.externalId,
    displayName: u.displayName,
    roles: u.roles,
    clientIds: u.clientIds ?? [],
  }));
}

export function loadDefinitions(configDir: string): Record<string, unknown> {
  const path = join(configDir, 'definitions.json');
  return existsSync(path)
    ? (JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>)
    : {};
}

/** The accounting export layout (docs/04 M2); an absent file reads as an empty object, which fails validation at use. */
export function loadAccountingLayout(configDir: string): unknown {
  const path = join(configDir, 'accounting_layout.json');
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as unknown) : {};
}

/**
 * Reads a config file against its contract and refuses to start on a bad one, naming the file and
 * the path of each problem, never a value: an intake that read a half-right mapping or template
 * would stage wrong rows for everyone (rule 9), and a missing file is the same mistake.
 */
function loadStrict<T>(configDir: string, fileName: string, schema: z.ZodType<T>): T {
  const path = join(configDir, fileName);
  if (!existsSync(path)) throw new Error(`config file is missing: ${fileName}`);
  const parsed = schema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
  if (!parsed.success) {
    const issues = zodIssues(parsed.error)
      .map((i) => `${i.path}: ${i.message}`)
      .join('; ');
    throw new Error(`config file is not valid (${fileName}): ${issues}`);
  }
  return parsed.data;
}

/** config/lookthrough_mapping.json: provider labels onto taxonomy codes (docs/04 M1, M2). */
export function loadLookthroughMapping(configDir: string): LookthroughMapping {
  return loadStrict(configDir, 'lookthrough_mapping.json', lookthroughMapping);
}

/** config/ops_drop_templates.json: workbook templates by signature (docs/04 M2 ops-drop-import). */
export function loadOpsDropTemplates(configDir: string): OpsDropTemplates {
  return loadStrict(configDir, 'ops_drop_templates.json', opsDropTemplates);
}

/** config/closing_checklist.json: the required-document checklist of every closing (docs/04 M8, docs/18 section 12). */
export function loadClosingChecklist(configDir: string): ClosingChecklist {
  return loadStrict(configDir, 'closing_checklist.json', closingChecklist);
}

/** config/diligence_templates.json: the diligence tasks per deal type (docs/04 M7, docs/18 section 4). */
export function loadDiligenceTemplates(configDir: string): DiligenceTemplates {
  return loadStrict(configDir, 'diligence_templates.json', diligenceTemplates);
}

/** config/pacing.json: the plans and the target ranges the pacing view reads (docs/04 M17, docs/08 section 14). */
export function loadPacingConfig(configDir: string): PacingConfig {
  return loadStrict(configDir, 'pacing.json', pacingConfig);
}

/** config/securities.json: the settings the securities rules read (docs/08 section 15, decision 0035). */
export function loadSecuritiesConfig(configDir: string): SecuritiesConfig {
  return loadStrict(configDir, 'securities.json', securitiesConfig);
}

/**
 * config/pacing.json, with each plan's vehicle looked for on record: a plan whose vehicle is not
 * there is said in the log and stops nothing, since somebody's own book has other vehicles and
 * keeps its plans on record (decision 0033 item 33, decision 0041 D22). No other step of the start
 * reads the record; this one reads core.vehicle once, as the system actor since no person asks.
 * The book opens vehicles and can rename one while the process runs, so a vehicle renamed away
 * from its plan is said by the pacing view, not here. Over a record with no vehicle every name
 * would be missing, so they are not looked for and one line says so.
 */
async function loadPacingConfigOnRecord(
  configDir: string,
  db: DbHandle,
  logger: Logger,
): Promise<PacingConfig> {
  const pacing = loadPacingConfig(configDir);
  if (pacing.plans.length === 0) return pacing;
  const vehicles = await withUserContext(
    db.db,
    { userId: SYSTEM_USER_ID, roles: ['service'] },
    (tx) => tx.select({ name: schema.vehicle.name }).from(schema.vehicle),
  );
  if (vehicles.length === 0) {
    logger.warn(
      { plans: pacing.plans.length },
      'no vehicle on record, so the vehicles of the pacing plans were not checked at start; the pacing view checks them once vehicles are on record',
    );
    return pacing;
  }
  sayPlansOffRecord(logger, pacingPlansOffRecord(pacing, new Set(vehicles.map((v) => v.name))));
  return pacing;
}

/**
 * config/report_templates.json: the templates a reporting package's files are made from (docs/04
 * M14, decision 0031 D6). Read against its contract, then linted: a label that is a sentence, a
 * token or a style outside the closed lists or a note that is not a code stops the process, so
 * no file is ever made from a template with free text in it (docs/04 M19).
 */
export function loadReportTemplates(configDir: string): ReportTemplates {
  const fileName = 'report_templates.json';
  const file = loadStrict(configDir, fileName, reportTemplates);
  const problems = lintTemplates(file);
  if (problems.length > 0)
    throw new Error(`config file is not valid (${fileName}): ${problems.join('; ')}`);
  return file;
}

/**
 * config/client_reports.json: which files a client's package becomes, by default and by client
 * (docs/04 M14, decision 0031 D24), read by `readClientReports`, the one reading the static
 * preview's build runs too: a code that names no template of a package, or that no version
 * serving the basis it is listed under has, stops the process naming the code and its place,
 * and so does a missing file. No default in code stands in for one (rule 9).
 */
export function loadClientReports(configDir: string, templates: ReportTemplates): ClientReports {
  const fileName = 'client_reports.json';
  const path = join(configDir, fileName);
  if (!existsSync(path)) throw new Error(`config file is missing: ${fileName}`);
  return readClientReports(JSON.parse(readFileSync(path, 'utf8')), templates);
}

/**
 * The three things a renderer takes from config and never from what it renders: the size limit
 * of definitions.json, and the missing-value placeholder and the colours of brand.json, read by
 * `renderSettingsOf`, the one reading the static preview and the runbook that verifies kept
 * files share. Any one missing stops the process, naming the key.
 */
function loadRenderSettings(
  configDir: string,
  definitions: Record<string, unknown>,
): PackageRenderSettings {
  const fileName = 'brand.json';
  const path = join(configDir, fileName);
  if (!existsSync(path)) throw new Error(`config file is missing: ${fileName}`);
  return renderSettingsOf(definitions, JSON.parse(readFileSync(path, 'utf8')) as unknown);
}

/**
 * The renderer a package's files are made with (decision 0031, D1 and D5): its workbook, its
 * summary deck and, for each vehicle of its content, a document.
 */
export function loadPackageFileRenderer(
  configDir: string,
  definitions: Record<string, unknown>,
): PackageFilesRenderer {
  return packageFilesRenderer(loadRenderSettings(configDir, definitions));
}

/**
 * The renderer a weekly issue's files are made with (decision 0031, D29). The sentence an issue
 * copies into its content is the disclosure library's on its as-of date, read when it is issued.
 */
export function loadWeeklyFileRenderer(
  configDir: string,
  definitions: Record<string, unknown>,
): WeeklyFileRenderer {
  return weeklyFileRenderer(loadRenderSettings(configDir, definitions));
}

/** config/deal_papers.json: the papers of a deal, with the look of the report files (decision 0041, D33). */
export function loadDealPapers(
  configDir: string,
  definitions: Record<string, unknown>,
  templates: ReportTemplates,
): DealPapersSet {
  const { brand } = loadRenderSettings(configDir, definitions);
  return dealPapersSet(
    loadStrict(configDir, 'deal_papers.json', dealPapersConfig),
    templates,
    brand,
  );
}

/** config/extraction_schema.json through @pb/ai's loader (docs/04 M4): a missing or unusable file stops the process. */
export function loadExtractionSchemaConfig(configDir: string): ExtractionSchemas {
  const fileName = 'extraction_schema.json';
  const path = join(configDir, fileName);
  if (!existsSync(path)) throw new Error(`config file is missing: ${fileName}`);
  try {
    return loadExtractionSchemas(JSON.parse(readFileSync(path, 'utf8')));
  } catch (error) {
    if (error instanceof AiError)
      throw new Error(`config file is not valid (${fileName}): ${error.message}`, { cause: error });
    throw error;
  }
}

/** The drop folders under PB_DROP_ROOT, one per intake that reads files from a folder. */
export function dropFolders(dropRoot: string): {
  weekly: string;
  opsDrop: string;
  lookthrough: string;
} {
  return {
    weekly: join(dropRoot, 'weekly'),
    opsDrop: join(dropRoot, 'ops-drop'),
    lookthrough: join(dropRoot, 'lookthrough'),
  };
}

/** Whether a caller has given every slot of the adapter set, so that the door builds none. */
function everySlotGiven(
  given: Partial<AdapterSet> | undefined,
): given is Partial<AdapterSet> & Omit<AdapterSet, 'clock'> {
  return ADAPTER_SLOTS.every((slot) => given?.[slot] !== undefined);
}

/**
 * The one place the door to the stand-ins is loaded: on demand, never statically (decision 0028,
 * D5), so that a build without that file still starts when no stand-in is in use.
 */
const loadDoor = () => import('./connections/factories.mock.js');

/**
 * The made-up people of the sign-in in use. They belong to the stand-in sign-in, whoever built
 * it: the door's own list when the door built it, the given one's own list when a caller gave a
 * stand-in sign-in, and none when sign-in is anything else.
 */
async function madeUpPeople(
  identity: IdentityProvider,
  standIns: StandIns | undefined,
): Promise<readonly MockUser[]> {
  if (identity.info.kind !== 'mock') return [];
  if (standIns?.adapters.identity === identity) return standIns.mockUsers;
  return (await loadDoor()).madeUpPeopleOf(identity);
}

/**
 * The recorded truths, with the prototype models registered on the AI client in use when it is
 * the stand-in, whoever built it. With no stand-in client there is nothing to load them for.
 */
async function prototypeTruths(
  config: ApiConfig,
  ai: AdapterSet['ai'],
  standIns: StandIns | undefined,
): Promise<ReadonlyMap<string, Truth>> {
  if (standIns !== undefined) return standIns.prototypeModels(ai);
  if (ai.info.kind !== 'mock') return new Map<string, Truth>();
  return (await loadDoor()).prototypeModelsFor(config, ai);
}

/**
 * Builds everything the Nest module needs. In the prototype every adapter is a stand-in, and the
 * stand-ins come through one door (connections/factories.mock.ts, decision 0028 D5): it is
 * loaded on demand, only when a slot is left to a stand-in or a caller gave one, and this file
 * never imports it or the mock entry point of the adapter package statically. The production
 * guard runs before anything else is done with the set, so a misconfigured deployment stops here
 * (SEC-17.6).
 */
export async function buildRuntime(
  config: ApiConfig,
  overrides: RuntimeOverrides = {},
): Promise<Runtime> {
  const logger = overrides.logger ?? createLogger(config.PB_LOG_LEVEL);
  const clock = overrides.clock ?? new SystemClock(config.PB_TIME_ZONE);
  let standIns: StandIns | undefined;
  let adapters: AdapterSet;
  if (everySlotGiven(overrides.adapters)) {
    adapters = { clock, ...overrides.adapters };
  } else {
    standIns = (await loadDoor()).openStandIns(config, overrides.mockUsers);
    adapters = { clock, ...standIns.adapters, ...overrides.adapters };
  }
  assertProductionSafe(adapters, {
    NODE_ENV: config.NODE_ENV,
    PB_MOCK_IDENTITY: config.PB_MOCK_IDENTITY,
  });
  // The wire register's field key is part of the same guard: production without PB_FIELD_KEY_HEX
  // would encrypt bank details with the public prototype key, so it refuses to start (SEC-12.2).
  const fieldCipher = fieldCipherFor(config.NODE_ENV, overrides.env ?? process.env);
  const truths = await prototypeTruths(config, adapters.ai, standIns);
  logger.info({ truths: truths.size }, 'document truths loaded');

  let db = overrides.db;
  if (db === undefined) {
    const dbConfig = dbConfigFromEnv({
      PB_DATABASE_URL: config.PB_DATABASE_URL,
      PB_PGLITE_DIR: config.PB_PGLITE_DIR,
    });
    db = await createDb(dbConfig);
    const result = await migrate(db);
    logger.info(
      { applied: result.applied.length, skipped: result.skipped.length, kind: db.kind },
      'database migrated',
    );
  }
  // The days are counted here and in the database (decision 0041, D47): where one of the two does
  // not know the zone, a deal would be found on another day than its page says.
  const { zone } = adapters.clock;
  if (!(await knowsTimeZone(db, zone)))
    throw new Error(
      `The database does not know the time zone ${zone} (PB_TIME_ZONE). Name one that both it and the server know, or leave it out.`,
    );
  if (standIns?.mockUsers.length === 0 && adapters.identity.info.kind === 'mock') {
    logger.warn(
      { path: config.PB_MOCK_USERS },
      'no mock users found; run pnpm synth and pnpm db:seed:synthetic',
    );
  }
  const mockUsers = await madeUpPeople(adapters.identity, standIns);
  const definitions = loadDefinitions(config.PB_CONFIG_DIR);
  // The document hub and the extraction engine read their blocks at every request; a bad block
  // is refused here, before anything is served (rule 9), with the same readers.
  documentSettingsOf(definitions);
  extractionSettingsOf(definitions);
  // The valuation suggestions read their order of sources and their tolerances at every
  // derivation: the API refuses to start without them, and with a statement schema that lacks a
  // line the rules read (decision 0023).
  suggestionSettingsOf(definitions);
  // Mail capture reads its lookback and its two exclusion lists at every run (docs/04 M6).
  captureSettingsOf(definitions);
  // The pipeline board reads the floors of its fit flag at every list, and an IC decision reads
  // where its conditions are filed as tasks (decision 0033).
  fitFlagFloorsOf(definitions);
  icConditionTaskConfigOf(definitions);
  // So do the days a deal is due, its gates, its committee and its split (decision 0041, D33).
  checkPipelineSettings(definitions);
  // The book reads its currency and its limits at every file and form (decision 0041).
  bookSettingsOf(definitions);
  const extractionSchemas = loadExtractionSchemaConfig(config.PB_CONFIG_DIR);
  suggestionSchemasOf(extractionSchemas);
  const templates = loadReportTemplates(config.PB_CONFIG_DIR);
  return {
    config,
    db,
    adapters,
    raw: adapters,
    mockUsers,
    logger,
    definitions,
    accountingLayout: loadAccountingLayout(config.PB_CONFIG_DIR),
    lookthroughMapping: loadLookthroughMapping(config.PB_CONFIG_DIR),
    opsDropTemplates: loadOpsDropTemplates(config.PB_CONFIG_DIR),
    bookReader: overrides.bookReader ?? bookFileReader,
    extractionSchemas,
    closingChecklist: loadClosingChecklist(config.PB_CONFIG_DIR),
    diligenceTemplates: loadDiligenceTemplates(config.PB_CONFIG_DIR),
    dealPapers: loadDealPapers(config.PB_CONFIG_DIR, definitions, templates),
    pacing: await loadPacingConfigOnRecord(config.PB_CONFIG_DIR, db, logger),
    securities: loadSecuritiesConfig(config.PB_CONFIG_DIR),
    reportTemplates: templates,
    clientReports: loadClientReports(config.PB_CONFIG_DIR, templates),
    packageFileRenderer: loadPackageFileRenderer(config.PB_CONFIG_DIR, definitions),
    weeklyFileRenderer: loadWeeklyFileRenderer(config.PB_CONFIG_DIR, definitions),
    truths,
    fieldCipher,
    desk: WHOLE_DESK,
  };
}
