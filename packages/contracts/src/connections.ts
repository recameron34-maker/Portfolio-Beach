import { z } from 'zod';
import { plainText, uuid } from './schemas.js';

/*
 * Connections (decision 0028; docs/17 sections 5 and 6). A connection is one outside system
 * Portfolio Beach reads from or writes to. config/connections.json is the one registry of them
 * (D1): the adapter set, the start refusals, the checks, the Connections page and the guides all
 * read it, and nothing about a connection is stated anywhere else. This file is the strict
 * contract of that registry, the closed lists a check is recorded in, the pure rules that turn
 * facts into a state (D8) and a setting into an implementation (D2), and the shapes the API
 * answers in. It holds names and words only: no value of any setting ever passes through it.
 */

/** The shape of a connection key and of an implementation's name: the check log holds the same pattern. */
export const CONNECTION_NAME = /^[a-z][a-z0-9_]{1,40}$/;
export const connectionKey = z.string().regex(CONNECTION_NAME);
export const implementationId = z.string().regex(CONNECTION_NAME);

/**
 * The data clearance gates a connection's real data can need (docs/10). G5, the go-live sign-off,
 * is not one of them: it is shown on the Setup card and gates no connection (D24).
 */
export const CLEARANCE_GATES = ['G0', 'G1', 'G2', 'G3', 'G4'] as const;
export const clearanceGate = z.enum(CLEARANCE_GATES);
export type ClearanceGate = z.infer<typeof clearanceGate>;

/** The slots of the adapter set a connection can fill. The clock is not a connection. */
export const ADAPTER_SLOTS = [
  'identity',
  'documents',
  'mail',
  'accounting',
  'weeklyDrop',
  'opsDrop',
  'lookThrough',
  'ai',
  'benchmarks',
] as const;
export const adapterSlot = z.enum(ADAPTER_SLOTS);
export type AdapterSlot = z.infer<typeof adapterSlot>;

/** The groups the Connections page lists under: "Microsoft", "Files", "Data and AI". */
export const CONNECTION_GROUPS = ['microsoft', 'files', 'data_ai'] as const;
export const connectionGroup = z.enum(CONNECTION_GROUPS);

/**
 * What an implementation is: a stand-in on made-up data (never in production), the real thing,
 * or nothing connected (D3: it holds no data and every call fails, so production allows it).
 */
export const IMPLEMENTATION_KINDS = ['mock', 'real', 'absent'] as const;
export const implementationKind = z.enum(IMPLEMENTATION_KINDS);
export type ImplementationKind = z.infer<typeof implementationKind>;

/** The one name "nothing connected" goes by, on every slot that has it. */
export const ABSENT_IMPLEMENTATION = 'none';

/** One line of words for a person: never empty. */
const words = (max: number): z.ZodString => plainText(max).min(1);

const HOST_LABEL = /^[a-z0-9-]{1,63}$/;

/**
 * A host name and nothing more: no scheme, no path, no port, no wildcard, and no address in
 * numbers. A name ends in a label that holds a letter; an address in numbers does not, and it
 * names a machine nobody reviewing the registry could recognise.
 */
function isHostName(value: string): boolean {
  if (value.length > 253) return false;
  const labels = value.split('.');
  return (
    labels.length >= 2 &&
    labels.every(
      (label) => HOST_LABEL.test(label) && !label.startsWith('-') && !label.endsWith('-'),
    ) &&
    /[a-z]/.test(labels[labels.length - 1] ?? '')
  );
}

/** Every setting that chooses a connection's implementation starts with this (D2). */
const SELECTION_PREFIX = 'PB_CONNECTION_';
/**
 * Names of the installation's own that no connection may claim as a setting it needs: the guard's
 * second lock (D4) and the name of the installation's clearance record (D24).
 */
const RESERVED_SETTINGS: readonly string[] = ['PB_MOCK_IDENTITY', 'PB_INSTALLATION'];

/** A setting an implementation needs: its name in the environment and what it is, in words. Never its value. */
export const connectionSetting = z
  .object({
    env: z.string().regex(/^PB_[A-Z][A-Z0-9_]{1,60}$/),
    words: words(200),
    /** Whether the value is a secret, kept in the vault and never in a values file. */
    secret: z.boolean(),
  })
  .strict()
  .superRefine((setting, ctx) => {
    // A setting that chooses an implementation, or one of the installation's own locks, is never
    // a value a connection needs: listed as one, a guide would tell IT to set it for the wrong
    // reason, and a page would show it as "set".
    if (setting.env.startsWith(SELECTION_PREFIX) || RESERVED_SETTINGS.includes(setting.env))
      ctx.addIssue({
        code: 'custom',
        path: ['env'],
        message: `${setting.env} is not a name a setting may take: it chooses an implementation or belongs to the installation itself`,
      });
  });

/** Starts with a capital, ends with a period, and does not repeat the vendor's name for the permission. */
function isPlainSentence(sentence: string, vendorName: string): boolean {
  return /^[A-Z]/.test(sentence) && sentence.endsWith('.') && !sentence.includes(vendorName);
}

/**
 * A permission an implementation asks of the tenant: the vendor's own name for it (the term IT
 * searches for), and beside it what it lets the product do, why, and what happens if it is
 * refused, each as a plain sentence. Whether it is delegated is stated, never assumed; the
 * registry test keeps every committed one delegated (CLAUDE.md rule 3).
 */
export const connectionPermission = z
  .object({
    api: words(80),
    name: words(120),
    type: z.enum(['delegated', 'application']),
    sentence: words(300),
    /** Whether an administrator must agree once for everyone, as the vendor's page states it. */
    adminConsent: z.boolean(),
    why: words(300),
    ifRefused: words(300),
  })
  .strict()
  .superRefine((permission, ctx) => {
    for (const field of ['sentence', 'why', 'ifRefused'] as const) {
      if (!isPlainSentence(permission[field], permission.name))
        ctx.addIssue({
          code: 'custom',
          path: [field],
          message: `${field} must be a plain sentence: a capital, a period, and not the permission's own name`,
        });
    }
  });
export type ConnectionPermission = z.infer<typeof connectionPermission>;

/** Who does a step of connecting: the page prefixes each step with the person in words. */
export const CONNECT_STEP_ACTORS = ['it_admin', 'platform_admin', 'teams_admin', 'owner'] as const;
export const connectStep = z
  .object({ who: z.enum(CONNECT_STEP_ACTORS), text: words(400) })
  .strict();
export type ConnectStep = z.infer<typeof connectStep>;

/**
 * How an implementation proves itself to the other system: it presents nothing of its own, or
 * the service's managed identity. There is no value for a stored secret, by design.
 */
export const connectionAuth = z.enum(['none', 'managed_identity']);

const implementationCommon = {
  id: implementationId,
  kind: implementationKind,
  label: words(120),
  /** The source system recorded on what was read through it, where the slot records one. */
  sourceSystem: z.string().regex(CONNECTION_NAME).optional(),
  hosts: z.array(
    z.string().refine(isHostName, 'Not a host name: no scheme, path, port or wildcard'),
  ),
  permissions: z.array(connectionPermission),
  /** Steps that belong to this implementation alone, after the connection's own. */
  connectSteps: z.array(connectStep).optional(),
};

/**
 * One way a connection can be filled. A built one states its settings and how it authenticates.
 * One that is not built says why, and may already state what it will need, because that is what
 * IT reads first.
 */
export const connectionImplementation = z.discriminatedUnion('built', [
  z
    .object({
      ...implementationCommon,
      built: z.literal(true),
      settings: z.array(connectionSetting),
      auth: connectionAuth,
    })
    .strict(),
  z
    .object({
      ...implementationCommon,
      built: z.literal(false),
      notBuiltReason: words(400),
      settings: z.array(connectionSetting).optional(),
      auth: connectionAuth.optional(),
    })
    .strict(),
]);
export type ConnectionImplementation = z.infer<typeof connectionImplementation>;

/** Timeout, retries (reads only) and the breaker of every call through a connection (docs/17 section 5). */
export const connectionResilience = z
  .object({
    timeoutMs: z.number().int().min(1).max(600_000),
    retries: z.number().int().min(0).max(10),
    breakerFailures: z.number().int().min(1).max(100),
    breakerResetMs: z.number().int().min(1).max(3_600_000),
  })
  .strict();
export type ConnectionResilience = z.infer<typeof connectionResilience>;

/** How another system delivers files to a connection that receives them (D13). */
export const connectionDelivery = z
  .object({ from: words(400), signsInAs: words(400), networkPath: words(400) })
  .strict();

/** One connection of the registry. Every key is stated; null says "none", so nothing is left to a default in code. */
export const connectionEntry = z
  .object({
    key: connectionKey,
    name: words(80),
    purpose: words(300),
    group: connectionGroup,
    /** The adapter slot it fills, or null for a connection nothing in the adapter set stands for. */
    slot: adapterSlot.nullable(),
    /** Its kill switch (a row of ops.feature_flag), or null while nothing is built for it. */
    killSwitch: z
      .string()
      .regex(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/)
      .max(80)
      .nullable(),
    /** A critical connection cannot be switched off from a page (sign-in). */
    critical: z.boolean(),
    /** The data clearance gate its real data needs (docs/10, D24). */
    gate: clearanceGate,
    /** Whether its check sends anything to the other system (D25); null while nothing is built. */
    check: z.object({ sendsContent: z.boolean() }).strict().nullable(),
    /** What stops when it is off, as the switch dialog and the refusal say it. */
    whenOff: words(300).nullable(),
    /** The implementation in use when the installation names none; null while nothing is built. */
    default: implementationId.nullable(),
    /** Its own resilience; null means settings.defaultResilience applies. */
    resilience: connectionResilience.nullable(),
    implementations: z.array(connectionImplementation).min(1),
    /** The licence it needs, in words, or null for none beyond what the firm already has. */
    licence: words(400).nullable(),
    delivery: connectionDelivery.nullable(),
    connectSteps: z.array(connectStep),
    /** The runbooks of ops/runbooks that act on it, by name. */
    runbooks: z.array(z.string().regex(/^[a-z][a-z0-9-]{1,60}$/)),
  })
  .strict();
export type ConnectionEntry = z.infer<typeof connectionEntry>;

/** The registry's own settings (specification section 4.10). None has a default in code. */
export const connectionSettings = z
  .object({
    /** How long a Test connection or a scheduled check may wait for the other system. */
    probeTimeoutMs: z.number().int().min(1).max(600_000),
    checkEveryMinutes: z.number().int().min(1).max(1440),
    /** A check older than this no longer counts: the state reads "Not checked". */
    staleAfterMinutes: z.number().int().min(1).max(10_080),
    testCooldownSeconds: z.number().int().min(0).max(3600),
    /** How many of the latest checks one connection's page shows. */
    historyShown: z.number().int().min(1).max(200),
    defaultResilience: connectionResilience,
    /** How many times the switch-off runbook may run in an hour. */
    switchOffLimit: z.number().int().min(1).max(100),
  })
  .strict();
export type ConnectionSettings = z.infer<typeof connectionSettings>;

/** What is wrong with one entry on its own, in words that name it. */
function entryProblems(entry: ConnectionEntry): string[] {
  const problems: string[] = [];
  const say = (text: string): void => void problems.push(`${entry.key}: ${text}`);
  const ids = entry.implementations.map((impl) => impl.id);
  for (const id of new Set(ids.filter((id, at) => ids.indexOf(id) !== at)))
    say(`implementation ${id} is listed twice`);

  for (const impl of entry.implementations) {
    if ((impl.kind === 'absent') !== (impl.id === ABSENT_IMPLEMENTATION))
      say(`only the implementation ${ABSENT_IMPLEMENTATION} is of kind absent (${impl.id})`);
    const asksForNothing = impl.hosts.length === 0 && impl.permissions.length === 0;
    if (impl.kind === 'absent') {
      if (!impl.built) say(`${ABSENT_IMPLEMENTATION} is always built`);
      if (!asksForNothing || (impl.settings ?? []).length > 0)
        say(`${ABSENT_IMPLEMENTATION} takes no setting, host or permission`);
    }
    if (impl.kind === 'mock') {
      if (!impl.built) say(`a stand-in is always built (${impl.id})`);
      if (!asksForNothing) say(`a stand-in calls no host and asks for no permission (${impl.id})`);
    }
  }

  const absent = entry.implementations.some((impl) => impl.kind === 'absent');
  if (entry.slot === 'identity' && absent) say('sign-in cannot be absent');
  // Critical means "cannot be switched from a page", and sign-in is the one connection that
  // holds for: a platform admin who closed it there could not sign in to reopen it. Any other
  // connection marked critical would have a switch nobody could use from the page.
  if (entry.slot === 'identity' && !entry.critical)
    say('sign-in is critical: it cannot be switched off from a page');
  if (entry.slot !== 'identity' && entry.critical) say('only sign-in is critical');
  if (entry.slot !== null && entry.slot !== 'identity' && !absent)
    say(`a slot needs the implementation ${ABSENT_IMPLEMENTATION}`);

  if (entry.implementations.some((impl) => impl.built)) {
    if (entry.killSwitch === null) say('something is built for it, so it needs a switch');
    if (entry.check === null) say('something is built for it, so it needs a check block');
    if (entry.whenOff === null)
      say('something is built for it, so it needs the sentence for what stops when it is off');
    if (entry.connectSteps.length === 0)
      say('something is built for it, so it needs at least one step to connect it');
    const chosen = entry.implementations.find((impl) => impl.id === entry.default);
    if (entry.default === null) say('something is built for it, so it needs a default');
    else if (chosen === undefined)
      say(`default ${entry.default} is not one of its implementations`);
    else if (!chosen.built) say(`default ${entry.default} is not built`);
  } else {
    for (const field of [
      'slot',
      'killSwitch',
      'check',
      'whenOff',
      'default',
      'resilience',
    ] as const)
      if (entry[field] !== null) say(`nothing is built for it, so it has no ${field}`);
  }
  return problems;
}

/** The names that appear more than once in a list. */
function repeated(names: readonly string[]): string[] {
  return [...new Set(names.filter((name, at) => names.indexOf(name) !== at))];
}

/**
 * config/connections.json: the registry (D1). Read strictly: an unknown key, a missing key or a
 * broken rule stops the reader with the connection named. It cannot be overridden per
 * installation, so what a guide or a page says of a connection is what the product does.
 */
export const connectionsConfig = z
  .object({
    _note: z.string().optional(),
    settings: connectionSettings,
    connections: z.array(connectionEntry).min(1),
  })
  .strict()
  .superRefine((file, ctx) => {
    const issue = (message: string): void =>
      void ctx.addIssue({ code: 'custom', path: ['connections'], message });
    if (file.settings.staleAfterMinutes <= file.settings.checkEveryMinutes)
      ctx.addIssue({
        code: 'custom',
        path: ['settings', 'staleAfterMinutes'],
        message: 'staleAfterMinutes must be longer than checkEveryMinutes, or no check ever counts',
      });
    for (const key of repeated(file.connections.map((entry) => entry.key)))
      issue(`key ${key} is used twice`);
    for (const key of repeated(file.connections.flatMap((entry) => entry.killSwitch ?? [])))
      issue(`switch ${key} is used twice`);
    for (const slot of repeated(file.connections.flatMap((entry) => entry.slot ?? [])))
      issue(`slot ${slot} is filled twice`);
    for (const entry of file.connections) entryProblems(entry).forEach(issue);
    // One name is one setting of the installation, wherever it is listed: it is a secret, kept in
    // the vault, or it is not, and two entries may not answer that differently.
    const secretOf = new Map<string, boolean>();
    const disagreeing = new Set<string>();
    for (const entry of file.connections)
      for (const impl of entry.implementations)
        for (const setting of impl.settings ?? []) {
          const known = secretOf.get(setting.env);
          if (known !== undefined && known !== setting.secret) disagreeing.add(setting.env);
          secretOf.set(setting.env, setting.secret);
        }
    for (const env of disagreeing)
      issue(`setting ${env} is a secret in one place and not in another`);
  });
export type ConnectionsConfig = z.infer<typeof connectionsConfig>;

/**
 * The name of the one setting that chooses a connection's implementation for an installation
 * (D2): PB_CONNECTION_DOCUMENTS for the key documents. The configuration schema and the guides
 * derive their names here, so they cannot drift.
 */
export function connectionSettingName(key: string): string {
  return `${SELECTION_PREFIX}${key.toUpperCase()}`;
}

/** Which implementation a connection uses, or why none can be said. */
export type ImplementationSelection =
  | { ok: true; implementation: ConnectionImplementation; chosenBy: 'setting' | 'default' }
  | { ok: false; problem: 'nothing_built' | 'unknown' | 'not_built'; chosen: string | null };

/**
 * The implementation a connection uses (D2): the one the installation names, else the registry's
 * default. A name that does not exist or is not built is a problem for the caller to refuse the
 * start with; there is no fallback to the default, and a setting that is present but empty is a
 * name that does not exist, not "unset".
 */
export function selectImplementation(
  entry: ConnectionEntry,
  chosen: string | undefined,
): ImplementationSelection {
  const named = chosen ?? entry.default;
  if (named === null) return { ok: false, problem: 'nothing_built', chosen: null };
  const implementation = entry.implementations.find((impl) => impl.id === named);
  if (implementation === undefined) return { ok: false, problem: 'unknown', chosen: named };
  if (!implementation.built) return { ok: false, problem: 'not_built', chosen: named };
  return { ok: true, implementation, chosenBy: chosen === undefined ? 'default' : 'setting' };
}

/* ---- The state of a connection (D8) ---- */

/** The seven states, in the words of the page: Not built yet, Not connected, Off, Not checked, Failing, Stand-in, Connected. */
export const CONNECTION_STATES = [
  'not_built',
  'not_connected',
  'off',
  'unchecked',
  'failing',
  'stand_in',
  'connected',
] as const;
/** The state as a value. The rule that works it out has the name connectionState (D8). */
export const connectionStateName = z.enum(CONNECTION_STATES);
export type ConnectionState = z.infer<typeof connectionStateName>;

export const CHECK_OUTCOMES = ['passed', 'failed', 'skipped'] as const;
export const checkOutcome = z.enum(CHECK_OUTCOMES);
export type CheckOutcome = z.infer<typeof checkOutcome>;

/** Why a check ended as it did: a closed list, so no free text (which could hold a path) is ever stored or shown. */
export const CHECK_REASONS = [
  'ok',
  'timeout',
  'refused',
  'not_found',
  'unreachable',
  'misconfigured',
  'switched_off',
  'not_connected',
  'error',
] as const;
export const checkReason = z.enum(CHECK_REASONS);
export type CheckReason = z.infer<typeof checkReason>;

/** The two reasons a check is skipped for; no other reason goes with that outcome. */
export const SKIP_REASONS: readonly CheckReason[] = ['switched_off', 'not_connected'];

/** What started a check: a person's Test connection, the schedule, the start of the service, or the canary. */
export const CHECK_TRIGGERS = ['manual', 'scheduled', 'startup', 'canary'] as const;
export const checkTrigger = z.enum(CHECK_TRIGGERS);
export type CheckTrigger = z.infer<typeof checkTrigger>;

/** How far a check goes (D25): local never leaves the process or its mounts; reach goes to the other system. */
export const CHECK_MODES = ['local', 'reach'] as const;
export const checkMode = z.enum(CHECK_MODES);
export type CheckMode = z.infer<typeof checkMode>;

/** What connectionState decides from. */
export interface ConnectionFacts {
  /** Whether any implementation of the connection is built. */
  anythingBuilt: boolean;
  /** The kind of the implementation in use; null when none is. */
  selectedKind: ImplementationKind | null;
  /** The kill switch: true on, false off, null for a connection that has none. */
  switchOn: boolean | null;
  /** The latest check on record, or null when there is none. */
  latestCheck: { outcome: CheckOutcome; checkedAt: string } | null;
  /** The time the state is worked out at, as an ISO instant with its zone: the server's, given in, never read here. */
  now: string;
  /** settings.staleAfterMinutes of the registry. */
  staleAfterMinutes: number;
}

/** An instant written with its zone (Z or an offset), to the minute at least. */
const ZONED_INSTANT =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

/**
 * An instant as milliseconds, or NaN when it cannot be read. A time that names no zone is not
 * read: the machine reading it would take it as its own local time, and the state would then
 * depend on where the reader runs.
 */
function instantMs(value: string): number {
  return ZONED_INSTANT.test(value) ? Date.parse(value) : Number.NaN;
}

/**
 * The state of a connection, worked out and never typed in (D8). In order: not built, then not
 * connected, then off, then not checked (no check, a skipped one, or one further than
 * staleAfterMinutes from the time given), then failing, then stand-in or connected. A check counts
 * up to the limit and not a millisecond past it, on either side of the time given: a check dated
 * a little after it is two clocks disagreeing and still counts, and one dated further ahead than
 * the limit is a record that cannot be trusted and counts no more than one that is too old. A
 * time that cannot be read, or that names no zone, counts as no check.
 */
export function connectionState(facts: ConnectionFacts): ConnectionState {
  if (!facts.anythingBuilt || facts.selectedKind === null) return 'not_built';
  if (facts.selectedKind === 'absent') return 'not_connected';
  if (facts.switchOn === false) return 'off';
  const check = facts.latestCheck;
  if (check === null || check.outcome === 'skipped') return 'unchecked';
  const apartMs = Math.abs(instantMs(facts.now) - instantMs(check.checkedAt));
  if (!(apartMs <= facts.staleAfterMinutes * 60_000)) return 'unchecked';
  if (check.outcome === 'failed') return 'failing';
  return facts.selectedKind === 'mock' ? 'stand_in' : 'connected';
}

/* ---- What the API answers (specification section 4.5; the routes arrive in slices S9 and S11) ---- */

/**
 * An instant as the API writes it: ISO 8601 with its zone (UTC as the API writes it; an offset
 * is read too). A word, a date alone or a time with no zone is refused.
 */
const instant = z.iso.datetime({ offset: true });

/**
 * One recorded check (ops.connection_check). The pairs the table's constraints allow are the only
 * ones this accepts: passed goes with ok and with nothing else, skipped with the two skip reasons.
 */
export const connectionCheck = z
  .object({
    id: uuid,
    implementation: implementationId,
    outcome: checkOutcome,
    reason: checkReason,
    latencyMs: z.number().int().min(0).max(600_000).nullable(),
    trigger: checkTrigger,
    /** For a folder's reach check, the modified time of the newest file: a time, never a name. */
    newestItemAt: instant.nullable(),
    checkedAt: instant,
  })
  .superRefine((check, ctx) => {
    if ((check.outcome === 'passed') !== (check.reason === 'ok'))
      ctx.addIssue({
        code: 'custom',
        path: ['reason'],
        message: 'passed goes with ok, and only it',
      });
    if ((check.outcome === 'skipped') !== SKIP_REASONS.includes(check.reason))
      ctx.addIssue({
        code: 'custom',
        path: ['reason'],
        message: 'skipped goes with switched_off or not_connected, and only they',
      });
  });
export type ConnectionCheck = z.infer<typeof connectionCheck>;

/** One connection as the list shows it. */
export const connectionSummary = z.object({
  key: connectionKey,
  name: z.string(),
  group: connectionGroup,
  state: connectionStateName,
  /** The label of the implementation in use; null when nothing is built. */
  inUse: z.string().nullable(),
  /** The switch: true on, false off, null for a connection that has none. */
  switchOn: z.boolean().nullable(),
  latestCheck: connectionCheck.nullable(),
});
export type ConnectionSummary = z.infer<typeof connectionSummary>;

/** GET /api/v1/connections. Every elapsed time on the page is measured against asOf, never the browser's clock. */
export const connectionList = z.object({
  asOf: instant,
  counts: z.record(connectionStateName, z.number().int().min(0)),
  connections: z.array(connectionSummary),
});
export type ConnectionList = z.infer<typeof connectionList>;

/** GET /api/v1/connections/{key}. A setting is its words and whether it is set: never a name's value. */
export const connectionDetail = z.object({
  asOf: instant,
  connection: connectionSummary,
  purpose: z.string(),
  critical: z.boolean(),
  whenOff: z.string().nullable(),
  notBuiltReason: z.string().nullable(),
  /** When the switch last changed and who changed it, by name; null when it never has. */
  switchChanged: z.object({ at: instant, by: z.string() }).nullable(),
  /** Whether its check sends content, which decides if it can be tested while off; null when not built. */
  sendsContent: z.boolean().nullable(),
  settings: z.array(z.object({ words: z.string(), set: z.boolean() }).strict()),
  permissions: z.array(connectionPermission),
  licence: z.string().nullable(),
  delivery: connectionDelivery.nullable(),
  steps: z.array(connectStep),
  gate: clearanceGate,
  gateOpen: z.boolean(),
  /** The latest checks, newest first, at most settings.historyShown. */
  checks: z.array(connectionCheck),
});
export type ConnectionDetail = z.infer<typeof connectionDetail>;

/** POST /api/v1/connections/{key}/test: the check just recorded. */
export const connectionTestResult = z.object({ asOf: instant, check: connectionCheck });
export type ConnectionTestResult = z.infer<typeof connectionTestResult>;

/**
 * GET /api/v1/setup: only what the list does not carry. The database, the schema against the
 * installed version, the key that protects bank details, and this installation's data clearance.
 */
export const setupStatus = z.object({
  asOf: instant,
  database: z.enum(['answering', 'not_answering']),
  /** unknown when the database does not answer. */
  schema: z.enum(['current', 'behind', 'unknown']),
  fieldKey: z.enum(['set', 'test_key']),
  clearance: z.object({
    /** The installation's name when the clearance file names it; null when it gets the top-level record. */
    installation: z.string().nullable(),
    syntheticOnly: z.boolean(),
    gates: z.record(clearanceGate, z.boolean()),
    goLive: z.boolean(),
  }),
});
export type SetupStatus = z.infer<typeof setupStatus>;

/**
 * GET /api/v1/auth/config: the kind of sign-in this installation uses, so the sign-in page knows
 * what to show before anyone is signed in. It carries public identifiers only.
 */
export const authConfig = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('mock'), syntheticOnly: z.boolean() }).strict(),
  z
    .object({
      kind: z.literal('entra'),
      clientId: z.string().min(1),
      authority: z.string().regex(/^https:\/\/[^\s/]+(\/\S*)?$/),
      scope: z.string().min(1),
      syntheticOnly: z.boolean(),
    })
    .strict(),
]);
export type AuthConfig = z.infer<typeof authConfig>;
