import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  assertProductionSafe,
  ProductionGuardError,
  StartRefusedError,
  SystemClock,
} from '@pb/adapters';
import type { AdapterSet, Clock, IdentityProvider } from '@pb/adapters';
import { AiError, loadExtractionSchemas } from '@pb/ai';
import type { ExtractionSchemas, Truth } from '@pb/ai';
import {
  ADAPTER_SLOTS,
  clearanceFor,
  closingChecklist,
  connectionSettingName,
  connectionsConfig,
  dataClearance,
  installationName,
  diligenceTemplates,
  lookthroughMapping,
  opsDropTemplates,
  pacingConfig,
  pacingPlansOffRecord,
  readClientReports,
  reportTemplates,
} from '@pb/contracts';
import type {
  ClientReports,
  AdapterSlot,
  ClearanceRecord,
  ClosingChecklist,
  ConnectionsConfig,
  DiligenceTemplates,
  LookthroughMapping,
  OpsDropTemplates,
  PacingConfig,
  ReportTemplates,
} from '@pb/contracts';
import {
  APP_ROLES,
  SYSTEM_USER_ID,
  createDb,
  dbConfigFromEnv,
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
import type { ApiConfig } from './config.js';
import { fieldCipherFor, isPrototypeFieldKey } from './common/fieldCipher.js';
import { createLogger } from './common/logging.js';
import type { Logger } from './common/logging.js';
import { zodIssues } from './common/problem.js';
import { factoryOf } from './connections/factories.js';
import { guardConnections } from './connections/guards.js';
import { RefusalCounter } from './connections/refusals.js';
import type { MockUser, StandIns } from './connections/factories.mock.js';
import { missingSwitchRows, selectConnections } from './connections/selection.js';
import type { Selection } from './connections/selection.js';
import { documentSettingsOf, extractionSettingsOf } from './documents/settings.js';
import { SwitchCache } from './flags/switches.js';
import { fitFlagFloorsOf } from './pipeline/fit.js';
import { icConditionTaskConfigOf } from './pipeline/ic.js';
import { captureSettingsOf } from './relationships/settings.js';
import { suggestionSchemasOf, suggestionSettingsOf } from './suggestions/settings.js';

export interface Runtime {
  config: ApiConfig;
  db: DbHandle;
  /** The adapter set the application uses: each guarded connection wrapped in its guard (decision 0028, D6). */
  adapters: AdapterSet;
  /**
   * The adapter set with nothing wrapped around it, for a test that reaches into a stand-in.
   * Since slice S8 the document store of `adapters` is wrapped in its guard and this one is not;
   * every other slot is the same object in both until it is guarded (S10, S21).
   */
  raw: AdapterSet;
  /** The one cache of ops.feature_flag: the guards and FlagsService read it (flags/switches.ts). */
  switches: SwitchCache;
  /** config/connections.json, read strictly at start (decision 0028, D1). */
  connections: ConnectionsConfig;
  /**
   * This installation's record in config/data_clearance.json, found by PB_INSTALLATION (D24):
   * the top-level record, synthetic only with every gate closed, when the file does not name it.
   */
  clearance: ClearanceRecord;
  /** The implementation in use for each connection with something selected, by key (D2). */
  selected: Selection['selected'];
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
  /** config/extraction_schema.json as @pb/ai loads it, checked at startup: a bad schema file stops the process. */
  extractionSchemas: ExtractionSchemas;
  /** config/closing_checklist.json, checked at startup: the items every closing starts with (docs/04 M8). */
  closingChecklist: ClosingChecklist;
  /** config/diligence_templates.json, checked at startup: the tasks per deal type on entering Diligence (docs/04 M7). */
  diligenceTemplates: DiligenceTemplates;
  /** config/pacing.json, checked at startup (each plan's vehicle against the record too): each vehicle's plan by vintage and the exposure target ranges (docs/04 M17). */
  pacing: PacingConfig;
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
}

export interface RuntimeOverrides {
  db?: DbHandle;
  adapters?: Partial<AdapterSet>;
  logger?: Logger;
  mockUsers?: readonly MockUser[];
  /** Business time: today, as-of dates, the times written on rows. */
  clock?: Clock;
  /**
   * The clock the connections' breakers wait on, the machine's own when omitted. It is never the
   * business clock: under a fixed business clock (every API harness, the browser suite's API, the
   * preview build) an open breaker would otherwise never close, and its Retry-After would be
   * false. The timeouts and the switch cache run on the machine's time too.
   */
  connectionClock?: Clock;
  /**
   * The environment the start reads besides the config: the field key (PB_FIELD_KEY_HEX), the
   * settings a selected implementation needs and any unknown selection setting. It must be the
   * environment the config was parsed from, or the selection and its checks read two different
   * sources; a caller that builds its config from its own record passes that record here.
   * process.env when omitted.
   */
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

/**
 * config/pacing.json, with each plan's vehicle checked against the record: a plan whose vehicle is
 * not on record stops the process, naming the plan by its path, never the vehicle
 * (pacingPlansOffRecord). No
 * other check at start reads the record; this one reads core.vehicle once, as the system actor
 * since no person asks, and that holds while the process runs because no route of the API writes
 * a vehicle (the seed or a load does). A record with no vehicle has no book loaded yet and would
 * refuse every name, so it is not checked and a warning says so, as for no made-up people; the
 * pacing view checks the plans once vehicles are on record (PacingService, decision 0033 item 33).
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
  const problems = pacingPlansOffRecord(pacing, new Set(vehicles.map((v) => v.name)));
  if (problems.length > 0)
    throw new Error(
      `config file is not valid (pacing.json): ${problems.map((p) => `${p.path}: ${p.message}`).join('; ')}`,
    );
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

/**
 * config/connections.json: the registry of connections (decision 0028, D1). Read strictly at
 * every start, and never overridden per installation: a missing or broken file stops the process.
 */
export function loadConnections(configDir: string): ConnectionsConfig {
  return loadStrict(configDir, 'connections.json', connectionsConfig);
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
 * config/data_clearance.json: which kinds of real data each named installation is cleared for
 * (docs/10; decision 0028, D24). Read strictly at every start: a missing or broken file stops the
 * process, and the product never writes it.
 */
export function loadClearance(
  configDir: string,
  installation: string | undefined,
): ClearanceRecord {
  return clearanceFor(loadStrict(configDir, 'data_clearance.json', dataClearance), installation);
}

/**
 * Refuses the start when a switch the registry names has no row once the database is migrated
 * (specification section 4.6, slice S7). Read as the system actor, since no person asks.
 */
async function refuseMissingSwitchRows(
  registry: ConnectionsConfig,
  db: DbHandle,
  logger: Logger,
): Promise<void> {
  const rows = await withUserContext(db.db, { userId: SYSTEM_USER_ID, roles: ['service'] }, (tx) =>
    tx.select({ key: schema.featureFlag.key }).from(schema.featureFlag),
  );
  const refusals = missingSwitchRows(registry, new Set(rows.map((row) => row.key)));
  if (refusals.length > 0) {
    logger.error({ event: 'startup.refused', offenders: refusals }, 'start refused');
    throw new StartRefusedError(refusals);
  }
}

/** The value of each selection setting the registry's connections have, as the config schema read it. */
function chosenIn(
  config: ApiConfig,
  registry: ConnectionsConfig,
): Record<string, string | undefined> {
  const values: Record<string, unknown> = config;
  return Object.fromEntries(
    registry.connections.map((entry) => {
      const name = connectionSettingName(entry.key);
      const value = values[name];
      return [name, typeof value === 'string' ? value : undefined];
    }),
  );
}

/**
 * The adapter set of this start (decision 0028, D2 to D5): for each slot, what a caller gave,
 * else the registry's choice, made by this build's factories, or by the door to the stand-ins
 * for a stand-in. The door is loaded only when a stand-in is chosen for a slot no caller gave.
 */
async function composeAdapters(
  config: ApiConfig,
  selection: Selection,
  overrides: RuntimeOverrides,
  clock: Clock,
): Promise<{ adapters: AdapterSet; standIns: StandIns | undefined }> {
  const given = overrides.adapters ?? {};
  const fromDoor = ADAPTER_SLOTS.filter(
    (slot) => given[slot] === undefined && selection.slots[slot].kind === 'mock',
  );
  const standIns =
    fromDoor.length > 0
      ? (await loadDoor()).openStandIns(config, fromDoor, overrides.mockUsers)
      : undefined;
  const made = (slot: AdapterSlot): AdapterSet[AdapterSlot] => {
    const choice = selection.slots[slot];
    const adapter =
      given[slot] ??
      (choice.kind === 'mock'
        ? standIns?.adapters[slot]
        : factoryOf(slot, choice.implementation)?.());
    // selectConnections refused every choice this build cannot make, so this is a programming error.
    if (adapter === undefined) throw new Error(`no adapter was made for the slot ${slot}`);
    return adapter;
  };
  const adapters = Object.fromEntries([
    ['clock', clock],
    ...ADAPTER_SLOTS.map((slot) => [slot, made(slot)]),
  ]) as unknown as AdapterSet;
  return { adapters, standIns };
}

/**
 * Builds everything the Nest module needs. Which implementation fills each slot comes from the
 * registry (config/connections.json) and the installation's settings (decision 0028, D2), and
 * every reason to refuse the start is found before anything is built: in production first, each
 * stand-in and the mock identity flag as the existing ProductionGuardError, then the field key,
 * then every other refusal as one StartRefusedError (specification section 4.6). The stand-ins
 * come through one door (connections/factories.mock.ts, D5), loaded on demand, and this file
 * never imports it or the mock entry point of the adapter package statically. The guard runs
 * again on the built set, so the registry is never the only witness of what is a stand-in
 * (SEC-17.6). Once the database is there and every switch the registry names has a row, the
 * document store is wrapped in its connection's guard (slice S8, connections/guards.ts), on the
 * one cache of the switches that FlagsService also reads, so a change on the flags page reaches
 * the guard at once; the unwrapped set stays on Runtime.raw.
 */
export async function buildRuntime(
  config: ApiConfig,
  overrides: RuntimeOverrides = {},
): Promise<Runtime> {
  const logger = overrides.logger ?? createLogger(config.PB_LOG_LEVEL);
  const clock = overrides.clock ?? new SystemClock();
  const env = overrides.env ?? process.env;
  const connections = loadConnections(config.PB_CONFIG_DIR);
  // A name of another shape is never looked up: the top-level record applies, and the start is
  // refused in words below, beside every other offender.
  const installationMalformed =
    config.PB_INSTALLATION !== undefined &&
    !installationName.safeParse(config.PB_INSTALLATION).success;
  const clearance = loadClearance(
    config.PB_CONFIG_DIR,
    installationMalformed ? undefined : config.PB_INSTALLATION,
  );
  const selection = selectConnections({
    registry: connections,
    nodeEnv: config.NODE_ENV,
    mockIdentity: config.PB_MOCK_IDENTITY,
    chosen: chosenIn(config, connections),
    env,
    clearance,
    installationMalformed,
    prototypeFieldKey: isPrototypeFieldKey(env),
    given: Object.fromEntries(
      ADAPTER_SLOTS.flatMap((slot) => {
        const adapter = overrides.adapters?.[slot];
        return adapter === undefined ? [] : [[slot, adapter.info.kind]];
      }),
    ),
  });
  if (selection.production.length > 0) {
    logger.error({ event: 'startup.refused', offenders: selection.production }, 'start refused');
    throw new ProductionGuardError(selection.production);
  }
  // The wire register's field key is part of the same guard: production without PB_FIELD_KEY_HEX
  // would encrypt bank details with the public prototype key, so it refuses to start (SEC-12.2).
  const fieldCipher = fieldCipherFor(config.NODE_ENV, env);
  if (selection.refusals.length > 0) {
    logger.error({ event: 'startup.refused', offenders: selection.refusals }, 'start refused');
    throw new StartRefusedError(selection.refusals);
  }
  const { adapters: raw, standIns } = await composeAdapters(config, selection, overrides, clock);
  assertProductionSafe(raw, {
    NODE_ENV: config.NODE_ENV,
    PB_MOCK_IDENTITY: config.PB_MOCK_IDENTITY,
  });
  logger.info(
    {
      event: 'startup.connections',
      connections: Object.entries(selection.selected).map(([key, implementation]) => ({
        key,
        implementation,
      })),
    },
    'connections selected',
  );
  const truths = await prototypeTruths(config, raw.ai, standIns);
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
  await refuseMissingSwitchRows(connections, db, logger);
  const switches = new SwitchCache(db);
  const connectionClock = overrides.connectionClock ?? new SystemClock();
  const refusals = new RefusalCounter(logger, connectionClock);
  const adapters = guardConnections(
    raw,
    connections,
    selection,
    switches,
    connectionClock,
    (key, code) => refusals.refused(key, code),
  );
  if (standIns?.adapters.identity !== undefined && standIns.mockUsers.length === 0) {
    logger.warn(
      { path: config.PB_MOCK_USERS },
      'no mock users found; run pnpm synth and pnpm db:seed:synthetic',
    );
  }
  const mockUsers = await madeUpPeople(raw.identity, standIns);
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
  const extractionSchemas = loadExtractionSchemaConfig(config.PB_CONFIG_DIR);
  suggestionSchemasOf(extractionSchemas);
  const templates = loadReportTemplates(config.PB_CONFIG_DIR);
  return {
    config,
    db,
    adapters,
    raw,
    switches,
    connections,
    clearance,
    selected: selection.selected,
    mockUsers,
    logger,
    definitions,
    accountingLayout: loadAccountingLayout(config.PB_CONFIG_DIR),
    lookthroughMapping: loadLookthroughMapping(config.PB_CONFIG_DIR),
    opsDropTemplates: loadOpsDropTemplates(config.PB_CONFIG_DIR),
    extractionSchemas,
    closingChecklist: loadClosingChecklist(config.PB_CONFIG_DIR),
    diligenceTemplates: loadDiligenceTemplates(config.PB_CONFIG_DIR),
    pacing: await loadPacingConfigOnRecord(config.PB_CONFIG_DIR, db, logger),
    reportTemplates: templates,
    clientReports: loadClientReports(config.PB_CONFIG_DIR, templates),
    packageFileRenderer: loadPackageFileRenderer(config.PB_CONFIG_DIR, definitions),
    weeklyFileRenderer: loadWeeklyFileRenderer(config.PB_CONFIG_DIR, definitions),
    truths,
    fieldCipher,
  };
}
