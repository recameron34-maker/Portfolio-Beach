import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ADAPTER_SLOTS,
  CHECK_OUTCOMES,
  CLEARANCE_GATES,
  CONNECTION_STATES,
  IMPLEMENTATION_KINDS,
  authConfig,
  connectionCheck,
  connectionDetail,
  connectionList,
  connectionSettingName,
  connectionState,
  connectionTestResult,
  connectionsConfig,
  selectImplementation,
  setupStatus,
  type CheckOutcome,
  type ConnectionFacts,
  type ConnectionState,
  type ConnectionsConfig,
  type ImplementationKind,
} from './connections.js';

/*
 * The connection registry and its contract (decision 0028, D1 to D3, D8 and D24; slice S3). The
 * committed config/connections.json is read here and by nothing at run time yet: composition
 * starts reading it in slice S5.
 */

function committed(): unknown {
  return JSON.parse(
    readFileSync(new URL('../../../config/connections.json', import.meta.url), 'utf8'),
  );
}

function registry(): ConnectionsConfig {
  return connectionsConfig.parse(committed());
}

/** The smallest file the contract accepts: one slot connection with a stand-in and nothing connected. */
function smallFile(): {
  settings: Record<string, unknown>;
  connections: Record<string, unknown>[];
} {
  return {
    settings: {
      probeTimeoutMs: 5000,
      checkEveryMinutes: 15,
      staleAfterMinutes: 45,
      testCooldownSeconds: 30,
      historyShown: 20,
      defaultResilience: {
        timeoutMs: 8000,
        retries: 2,
        breakerFailures: 5,
        breakerResetMs: 30000,
      },
      switchOffLimit: 3,
    },
    connections: [
      {
        key: 'documents',
        name: 'Document store',
        purpose: 'Where received documents are kept and read from.',
        group: 'files',
        slot: 'documents',
        killSwitch: 'adapter.documents',
        critical: false,
        gate: 'G3',
        check: { sendsContent: false },
        whenOff: 'No document can be opened.',
        default: 'stand_in',
        resilience: null,
        implementations: [
          {
            id: 'stand_in',
            kind: 'mock',
            built: true,
            label: 'Stand-in on made-up files',
            settings: [],
            auth: 'none',
            hosts: [],
            permissions: [],
          },
          {
            id: 'somewhere',
            kind: 'real',
            built: false,
            label: 'Somewhere real',
            notBuiltReason: 'Needs a tenant to build and test against.',
            hosts: ['files.example.com'],
            permissions: [
              {
                api: 'Example API',
                name: 'Files.Example',
                type: 'delegated',
                sentence: 'Read the files in the one place IT names.',
                adminConsent: false,
                why: 'Documents kept where the team keeps them.',
                ifRefused: 'Documents stay where they are.',
              },
            ],
          },
          {
            id: 'none',
            kind: 'absent',
            built: true,
            label: 'Nothing connected',
            settings: [],
            auth: 'none',
            hosts: [],
            permissions: [],
          },
        ],
        licence: null,
        delivery: null,
        connectSteps: [{ who: 'platform_admin', text: 'Open Connections and test it.' }],
        runbooks: ['connection-check'],
      },
    ],
  };
}

type Mutable = Record<string, unknown>;

/** The first connection of a small file, and its implementations, open for a test to change. */
function parts(file: ReturnType<typeof smallFile>): { entry: Mutable; impls: Mutable[] } {
  const entry = file.connections[0]!;
  return { entry, impls: entry.implementations as Mutable[] };
}

function refused(file: unknown): string {
  const parsed = connectionsConfig.safeParse(file);
  expect(parsed.success).toBe(false);
  return parsed.success ? '' : parsed.error.issues.map((issue) => issue.message).join('\n');
}

describe('the committed connection registry', () => {
  it('parses strictly, and holds the three entries this slice writes', () => {
    const file = registry();
    expect(file.connections.map((entry) => entry.key)).toEqual(
      expect.arrayContaining(['documents', 'sign_in', 'power_bi']),
    );
  });

  it('refuses a key the contract does not name, at every level', () => {
    const top = committed() as Mutable;
    expect(refused({ ...top, extra: true })).toMatch(/Unrecognized key/);

    const inSettings = committed() as { settings: Mutable };
    inSettings.settings.extra = 1;
    expect(refused(inSettings)).toMatch(/Unrecognized key/);

    const inEntry = committed() as { connections: Mutable[] };
    inEntry.connections[0]!.extra = 1;
    expect(refused(inEntry)).toMatch(/Unrecognized key/);

    const inImplementation = committed() as { connections: { implementations: Mutable[] }[] };
    inImplementation.connections[0]!.implementations[0]!.value = 'x';
    expect(refused(inImplementation)).toMatch(/Unrecognized key/);
  });

  it('gives every connection its own key and every switch to one connection', () => {
    const { connections } = registry();
    const keys = connections.map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);
    const switches = connections.flatMap((entry) =>
      entry.killSwitch === null ? [] : [entry.killSwitch],
    );
    expect(new Set(switches).size).toBe(switches.length);
    const slots = connections.flatMap((entry) => (entry.slot === null ? [] : [entry.slot]));
    expect(new Set(slots).size).toBe(slots.length);
  });

  it('gives every connection with a slot exactly one default, and the default is built', () => {
    for (const entry of registry().connections.filter((e) => e.slot !== null)) {
      const defaults = entry.implementations.filter((impl) => impl.id === entry.default);
      expect(defaults, entry.key).toHaveLength(1);
      expect(defaults[0]!.built, entry.key).toBe(true);
    }
  });

  it('lets every slot but sign-in be honestly absent', () => {
    for (const entry of registry().connections.filter((e) => e.slot !== null)) {
      const absent = entry.implementations.filter((impl) => impl.kind === 'absent');
      if (entry.slot === 'identity') {
        expect(absent, entry.key).toEqual([]);
      } else {
        expect(
          absent.map((impl) => impl.id),
          entry.key,
        ).toEqual(['none']);
        expect(absent[0]!.built, entry.key).toBe(true);
      }
    }
  });

  it('asks only for delegated permissions, each said in a plain sentence', () => {
    // An application permission needs a decision record before its adapter is built (CLAUDE.md
    // rule 3), so none is in the registry. A plain sentence starts with a capital, ends with a
    // period and holds no dotted name: the name IT searches for has a field of its own.
    const permissions = registry().connections.flatMap((entry) =>
      entry.implementations.flatMap((impl) =>
        impl.permissions.map((permission) => ({ where: `${entry.key}.${impl.id}`, permission })),
      ),
    );
    expect(permissions.length).toBeGreaterThan(0);
    for (const { where, permission } of permissions) {
      expect(permission.type, where).toBe('delegated');
      for (const line of [permission.sentence, permission.why, permission.ifRefused]) {
        expect(line, where).toMatch(/^[A-Z].*\.$/);
        expect(line, where).not.toMatch(/[A-Za-z]\.[A-Za-z]/);
      }
    }
  });

  it('names a data clearance gate on every connection', () => {
    for (const entry of registry().connections) {
      expect(CLEARANCE_GATES, entry.key).toContain(entry.gate);
    }
  });

  it('gives every connection with something built a switch and a check block', () => {
    for (const entry of registry().connections) {
      const anythingBuilt = entry.implementations.some((impl) => impl.built);
      if (anythingBuilt) {
        expect(entry.killSwitch, entry.key).not.toBeNull();
        expect(entry.check, entry.key).not.toBeNull();
        expect(entry.whenOff, entry.key).not.toBeNull();
      } else {
        expect(entry.killSwitch, entry.key).toBeNull();
        expect(entry.default, entry.key).toBeNull();
      }
    }
  });

  it('counts a check for three scheduled rounds, and no longer', () => {
    const { settings } = registry();
    expect(settings.staleAfterMinutes).toBe(3 * settings.checkEveryMinutes);
  });

  it('holds setting names and host names only, never a value', () => {
    for (const entry of registry().connections) {
      for (const impl of entry.implementations) {
        for (const setting of impl.settings ?? []) {
          expect(Object.keys(setting).sort(), `${entry.key}.${impl.id}`).toEqual([
            'env',
            'secret',
            'words',
          ]);
          expect(setting.env).toMatch(/^PB_[A-Z][A-Z0-9_]*$/);
        }
        for (const host of impl.hosts) expect(host).toMatch(/^[a-z0-9.-]+\.[a-z]+$/);
      }
    }
  });

  it('carries the Document store as the specification writes it', () => {
    const documents = registry().connections.find((entry) => entry.key === 'documents')!;
    expect(documents).toMatchObject({
      slot: 'documents',
      killSwitch: 'adapter.documents',
      critical: false,
      gate: 'G3',
      check: { sendsContent: false },
      default: 'stand_in',
    });
    expect(documents.implementations.map((impl) => [impl.id, impl.kind])).toEqual([
      ['stand_in', 'mock'],
      ['mounted_folder', 'real'],
      ['sharepoint_site', 'real'],
      ['none', 'absent'],
    ]);
    // The two vendor facts read from the current Microsoft pages (decision 0028, as built, S3):
    // the delegated permission asks for no administrator consent, and granting the one site is a
    // separate step of that implementation.
    const site = documents.implementations.find((impl) => impl.id === 'sharepoint_site')!;
    expect(site.permissions.map((p) => [p.name, p.type, p.adminConsent])).toEqual([
      ['Sites.Selected', 'delegated', false],
    ]);
    expect(site.connectSteps?.some((step) => step.who === 'it_admin')).toBe(true);
    expect(documents.delivery).not.toBeNull();
  });

  it('carries sign-in as critical, with no way to be absent', () => {
    const signIn = registry().connections.find((entry) => entry.key === 'sign_in')!;
    expect(signIn).toMatchObject({
      slot: 'identity',
      killSwitch: 'adapter.identity',
      critical: true,
      gate: 'G0',
      default: 'mock_picker',
    });
    expect(signIn.implementations.map((impl) => [impl.id, impl.kind])).toEqual([
      ['mock_picker', 'mock'],
      ['entra', 'real'],
    ]);
  });

  it('names the sign-in audience as an id, which is what a version 2 token carries', () => {
    // Microsoft's access token claims reference (decision 0028, as built, S3): "In v2.0 tokens,
    // this value is always the client ID of the API". An administrator who entered the service's
    // address here would have every token refused for its audience.
    const signIn = registry().connections.find((entry) => entry.key === 'sign_in')!;
    const entra = signIn.implementations.find((impl) => impl.id === 'entra')!;
    const audience = (entra.settings ?? []).find((s) => s.env === 'PB_ENTRA_AUDIENCE')!;
    expect(audience.words).toMatch(/\bid\b/);
    expect(audience.words).not.toMatch(/address/i);
  });

  it('tells IT who assigns the role groups, and that a group inside a group does not count', () => {
    const signIn = registry().connections.find((entry) => entry.key === 'sign_in')!;
    const entra = signIn.implementations.find((impl) => impl.id === 'entra')!;
    const steps = (entra.connectSteps ?? []).map((step) => step.text).join(' ');
    expect(steps).toMatch(/the install's access step does this/);
    expect(steps).toMatch(/direct member/);
    expect(steps).toMatch(/a group inside the group does not count/);
  });

  it('carries one connection that is not built, with its reason and its licence', () => {
    const powerBi = registry().connections.find((entry) => entry.key === 'power_bi')!;
    expect(powerBi).toMatchObject({ slot: null, killSwitch: null, default: null, gate: 'G3' });
    expect(powerBi.implementations.every((impl) => !impl.built)).toBe(true);
    expect(powerBi.licence).not.toBeNull();
    for (const impl of powerBi.implementations) {
      expect(impl.built ? '' : impl.notBuiltReason).toMatch(/^[A-Z].*\.$/);
    }
  });
});

describe('the two sources of the Team holdings read in the registry (decision 0034, slice A1)', () => {
  const entryOf = (key: string): ConnectionsConfig['connections'][number] =>
    registry().connections.find((entry) => entry.key === key)!;

  it('carries each as an entry with nothing built: no slot, no switch, no check, no default', () => {
    for (const key of ['team_workbooks', 'team_tables']) {
      const entry = entryOf(key);
      expect(entry, key).toMatchObject({
        slot: null,
        killSwitch: null,
        critical: false,
        gate: 'G3',
        check: null,
        whenOff: null,
        default: null,
        resilience: null,
        delivery: null,
      });
      expect(entry.implementations, key).toHaveLength(1);
      const [impl] = entry.implementations;
      expect(impl!.kind, key).toBe('real');
      expect(impl!.built, key).toBe(false);
      // The reason is words for a person: a sentence, saying where the read happens, and citing
      // no record of the build.
      const reason = impl!.built ? '' : impl!.notBuiltReason;
      expect(reason, key).toMatch(/^[A-Z].*\.$/);
      expect(reason, key).toMatch(/in the reader's own browser/);
      expect(reason, key).not.toMatch(/decision|docs\/|SEC-/);
      expect(selectImplementation(entry, undefined), key).toEqual({
        ok: false,
        problem: 'nothing_built',
        chosen: null,
      });
    }
  });

  it('asks for one delegated permission each, the narrowest that reaches the source', () => {
    const permissionsOf = (key: string): unknown[] =>
      entryOf(key).implementations.flatMap((impl) =>
        impl.permissions.map((p) => [p.api, p.name, p.type, p.adminConsent]),
      );
    // Microsoft's permissions reference: the delegated permission to selected files needs an
    // administrator's consent, and grants nothing until a role is granted on the item itself.
    expect(permissionsOf('team_workbooks')).toEqual([
      ['Microsoft Graph', 'Files.SelectedOperations.Selected', 'delegated', true],
    ]);
    // Microsoft's registration tutorial for Dataverse: the one delegated permission, with consent
    // granted for the organization, or the app "will receive a consent error at run-time".
    expect(permissionsOf('team_tables')).toEqual([
      ['Dataverse', 'user_impersonation', 'delegated', true],
    ]);
  });

  it('names only hosts every installation shares, never an organization or a file host', () => {
    expect(entryOf('team_workbooks').implementations[0]!.hosts).toEqual([
      'login.microsoftonline.com',
      'graph.microsoft.com',
    ]);
    expect(entryOf('team_tables').implementations[0]!.hosts).toEqual(['login.microsoftonline.com']);
  });

  it('tells IT and the owner what each must do, and that identifiers stay out of the repository', () => {
    for (const key of ['team_workbooks', 'team_tables']) {
      const steps = entryOf(key).connectSteps;
      expect(steps.filter((step) => step.who === 'it_admin').length, key).toBeGreaterThan(1);
      const owner = steps.filter((step) => step.who === 'owner').map((step) => step.text);
      expect(owner, key).toHaveLength(1);
      expect(owner[0], key).toMatch(/never in the repository and never in a session/);
      const all = steps.map((step) => step.text).join(' ');
      expect(all, key).toMatch(/single-page application/);
      expect(all, key).toMatch(/wall/);
      expect(all, key).toMatch(/client/);
    }
    // A selected permission reads nothing until the item itself is granted: a step of its own.
    expect(
      entryOf('team_workbooks')
        .connectSteps.map((step) => step.text)
        .join(' '),
    ).toMatch(/separate step from agreeing to the permission/);
  });
});

describe('what the registry contract refuses', () => {
  it('accepts the small file the cases below change', () => {
    expect(connectionsConfig.safeParse(smallFile()).success).toBe(true);
  });

  it('two connections with one key, one switch or one slot', () => {
    const sameKey = smallFile();
    sameKey.connections.push({
      ...sameKey.connections[0]!,
      killSwitch: 'adapter.other',
      slot: 'mail',
    });
    expect(refused(sameKey)).toMatch(/key documents is used twice/);

    const sameSwitch = smallFile();
    sameSwitch.connections.push({ ...sameSwitch.connections[0]!, key: 'other', slot: 'mail' });
    expect(refused(sameSwitch)).toMatch(/switch adapter\.documents is used twice/);

    const sameSlot = smallFile();
    sameSlot.connections.push({
      ...sameSlot.connections[0]!,
      key: 'other',
      killSwitch: 'adapter.other',
    });
    expect(refused(sameSlot)).toMatch(/slot documents is filled twice/);
  });

  it('a default that is missing, unknown or not built', () => {
    const missing = smallFile();
    parts(missing).entry.default = null;
    expect(refused(missing)).toMatch(/needs a default/);

    const unknown = smallFile();
    parts(unknown).entry.default = 'elsewhere';
    expect(refused(unknown)).toMatch(/default elsewhere is not one of its implementations/);

    const notBuilt = smallFile();
    parts(notBuilt).entry.default = 'somewhere';
    expect(refused(notBuilt)).toMatch(/default somewhere is not built/);
  });

  it('a slot that cannot be absent, and a sign-in that can', () => {
    const noNone = smallFile();
    parts(noNone).entry.implementations = parts(noNone).impls.filter((impl) => impl.id !== 'none');
    expect(refused(noNone)).toMatch(/needs the implementation none/);

    const signIn = smallFile();
    parts(signIn).entry.slot = 'identity';
    expect(refused(signIn)).toMatch(/sign-in cannot be absent/);
  });

  it('nothing connected under another name, or with anything to set', () => {
    const renamed = smallFile();
    parts(renamed).impls[2]!.id = 'nothing';
    expect(refused(renamed)).toMatch(/only the implementation none is of kind absent/);

    const mislabelled = smallFile();
    parts(mislabelled).impls[2]!.kind = 'real';
    expect(refused(mislabelled)).toMatch(/only the implementation none is of kind absent/);

    const withSettings = smallFile();
    parts(withSettings).impls[2]!.settings = [
      { env: 'PB_EXAMPLE_ROOT', words: 'A folder', secret: false },
    ];
    expect(refused(withSettings)).toMatch(/none takes no setting, host or permission/);
  });

  it('a stand-in that calls a host or asks for a permission', () => {
    const file = smallFile();
    parts(file).impls[0]!.hosts = ['files.example.com'];
    expect(refused(file)).toMatch(/a stand-in calls no host and asks for no permission/);

    const unbuilt = smallFile();
    Object.assign(parts(unbuilt).impls[0]!, { built: false, notBuiltReason: 'Later.' });
    expect(refused(unbuilt)).toMatch(/a stand-in is always built/);
  });

  it('two implementations with one name', () => {
    const file = smallFile();
    parts(file).impls[1]!.id = 'stand_in';
    expect(refused(file)).toMatch(/implementation stand_in is listed twice/);
  });

  it('something built with no switch, no check, no sentence for off or no step', () => {
    for (const [field, words] of [
      ['killSwitch', /needs a switch/],
      ['check', /needs a check block/],
      ['whenOff', /needs the sentence for what stops when it is off/],
    ] as const) {
      const file = smallFile();
      parts(file).entry[field] = null;
      expect(refused(file), field).toMatch(words);
    }
    const noStep = smallFile();
    parts(noStep).entry.connectSteps = [];
    expect(refused(noStep)).toMatch(/needs at least one step to connect it/);
  });

  it('nothing built, yet a switch, a default or a slot', () => {
    const file = smallFile();
    const { entry, impls } = parts(file);
    entry.implementations = [impls[1]!];
    expect(refused(file)).toMatch(/nothing is built for it, so it has no slot/);
    expect(refused(file)).toMatch(/nothing is built for it, so it has no killSwitch/);
    expect(refused(file)).toMatch(/nothing is built for it, so it has no default/);

    Object.assign(entry, {
      slot: null,
      killSwitch: null,
      check: null,
      whenOff: null,
      default: null,
      connectSteps: [],
    });
    expect(connectionsConfig.safeParse(file).success).toBe(true);
  });

  it('a permission sentence that is not plain words', () => {
    const permission = (file: ReturnType<typeof smallFile>): Mutable =>
      (parts(file).impls[1]!.permissions as Mutable[])[0]!;
    const named = smallFile();
    permission(named).sentence = 'Uses Files.Example to read files.';
    expect(refused(named)).toMatch(/plain sentence/);

    const unfinished = smallFile();
    permission(unfinished).sentence = 'read the files';
    expect(refused(unfinished)).toMatch(/plain sentence/);

    const unknownType = smallFile();
    permission(unknownType).type = 'both';
    expect(connectionsConfig.safeParse(unknownType).success).toBe(false);
  });

  it('a key, a setting name, a host or a gate of the wrong shape', () => {
    const key = smallFile();
    parts(key).entry.key = 'Documents';
    expect(connectionsConfig.safeParse(key).success).toBe(false);

    const setting = smallFile();
    parts(setting).impls[0]!.settings = [
      { env: 'DOCUMENT_ROOT', words: 'A folder', secret: false },
    ];
    expect(connectionsConfig.safeParse(setting).success).toBe(false);

    for (const host of ['https://files.example.com', 'files.example.com/path', '*.example.com']) {
      const file = smallFile();
      parts(file).impls[1]!.hosts = [host];
      expect(refused(file), host).toMatch(/host name/);
    }

    const gate = smallFile();
    parts(gate).entry.gate = 'G5';
    expect(connectionsConfig.safeParse(gate).success).toBe(false);

    const noGate = smallFile();
    delete parts(noGate).entry.gate;
    expect(connectionsConfig.safeParse(noGate).success).toBe(false);
  });

  it('a setting named as the setting that chooses an implementation, or as the second lock', () => {
    // PB_CONNECTION_<KEY> chooses an implementation (D2) and PB_MOCK_IDENTITY is the guard's
    // second lock (D4): neither is ever a value a connection needs, and PB_INSTALLATION names the
    // installation's clearance record (D24).
    for (const env of [
      'PB_CONNECTION_DOCUMENTS',
      'PB_CONNECTION_SIGN_IN',
      'PB_MOCK_IDENTITY',
      'PB_INSTALLATION',
    ]) {
      const file = smallFile();
      parts(file).impls[0]!.settings = [{ env, words: 'A folder', secret: false }];
      expect(refused(file), env).toContain(`${env} is not a name a setting may take`);
    }
  });

  it('one setting name said to be a secret in one place and not in another', () => {
    const file = smallFile();
    const { impls } = parts(file);
    impls[0]!.settings = [{ env: 'PB_EXAMPLE_ROOT', words: 'A folder', secret: false }];
    impls[1]!.settings = [{ env: 'PB_EXAMPLE_ROOT', words: 'The same folder', secret: true }];
    expect(refused(file)).toMatch(
      /setting PB_EXAMPLE_ROOT is a secret in one place and not in another/,
    );

    const agreed = smallFile();
    parts(agreed).impls[0]!.settings = [
      { env: 'PB_EXAMPLE_ROOT', words: 'A folder', secret: false },
    ];
    parts(agreed).impls[1]!.settings = [
      { env: 'PB_EXAMPLE_ROOT', words: 'The same folder', secret: false },
    ];
    expect(connectionsConfig.safeParse(agreed).success).toBe(true);
  });

  it('a host given as an address in numbers', () => {
    for (const host of ['10.0.0.1', '192.0.2.7', 'files.example.123']) {
      const file = smallFile();
      parts(file).impls[1]!.hosts = [host];
      expect(refused(file), host).toMatch(/host name/);
    }
  });

  it('a sign-in that is not critical, and a critical connection that is not sign-in', () => {
    const documents = smallFile();
    parts(documents).entry.critical = true;
    expect(refused(documents)).toMatch(/documents: only sign-in is critical/);

    const signIn = smallFile();
    const { entry, impls } = parts(signIn);
    Object.assign(entry, { key: 'sign_in', slot: 'identity', critical: false });
    entry.implementations = impls.filter((impl) => impl.id !== 'none');
    expect(refused(signIn)).toMatch(/sign_in: sign-in is critical/);
    entry.critical = true;
    expect(connectionsConfig.safeParse(signIn).success).toBe(true);
  });

  it('a check that would never count, and a missing setting', () => {
    const stale = smallFile();
    stale.settings.staleAfterMinutes = 15;
    expect(refused(stale)).toMatch(/staleAfterMinutes must be longer than checkEveryMinutes/);

    const missing = smallFile();
    delete missing.settings.switchOffLimit;
    expect(connectionsConfig.safeParse(missing).success).toBe(false);
  });
});

describe('connectionState', () => {
  const NOW = '2026-12-02T12:00:00.000Z';
  const STALE = 45;
  const minutesBefore = (minutes: number): string =>
    new Date(Date.parse(NOW) - Math.round(minutes * 60_000)).toISOString();

  /**
   * The order of section 5 of the specification, written as a list of rules: the state is the
   * first whose rule holds. The function under test is written another way; the two must agree
   * on every combination.
   */
  const ORDER: readonly (readonly [ConnectionState, (facts: ConnectionFacts) => boolean])[] = [
    ['not_built', (f) => !f.anythingBuilt || f.selectedKind === null],
    ['not_connected', (f) => f.selectedKind === 'absent'],
    ['off', (f) => f.switchOn === false],
    [
      'unchecked',
      (f) =>
        f.latestCheck === null ||
        f.latestCheck.outcome === 'skipped' ||
        Math.abs(Date.parse(f.now) - Date.parse(f.latestCheck.checkedAt)) >
          f.staleAfterMinutes * 60_000,
    ],
    ['failing', (f) => f.latestCheck?.outcome === 'failed'],
    ['stand_in', (f) => f.selectedKind === 'mock'],
    ['connected', (f) => f.selectedKind === 'real'],
  ];

  /** A small seeded generator (mulberry32), so the ages are the same on every run. */
  function seeded(seed: number): () => number {
    let state = seed;
    return () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const random = seeded(28);
  /**
   * Ages of the latest check in minutes: the edges of the limit on both sides of the time given (a
   * negative age is a check dated after it), a year either way, and two hundred drawn at random
   * up to a week.
   */
  const AGES: readonly number[] = [
    0,
    1 / 60_000,
    1,
    STALE - 1 / 60_000,
    STALE,
    STALE + 1 / 60_000,
    STALE + 1,
    24 * 60,
    365 * 24 * 60,
    -1 / 60_000,
    -1,
    -STALE,
    -(STALE + 1 / 60_000),
    -365 * 24 * 60,
    ...Array.from({ length: 200 }, () => random() * 7 * 24 * 60),
  ];
  const KINDS: readonly (ImplementationKind | null)[] = [null, ...IMPLEMENTATION_KINDS];
  const SWITCHES: readonly (boolean | null)[] = [true, false, null];
  const OUTCOMES: readonly (CheckOutcome | null)[] = [null, ...CHECK_OUTCOMES];

  function* everyCombination(): Generator<ConnectionFacts> {
    for (const anythingBuilt of [true, false])
      for (const selectedKind of KINDS)
        for (const switchOn of SWITCHES)
          for (const outcome of OUTCOMES)
            for (const age of outcome === null ? [0] : AGES)
              yield {
                anythingBuilt,
                selectedKind,
                switchOn,
                latestCheck: outcome === null ? null : { outcome, checkedAt: minutesBefore(age) },
                now: NOW,
                staleAfterMinutes: STALE,
              };
  }

  it('gives exactly one state for every combination of its facts, the time included', () => {
    const seen = new Set<ConnectionState>();
    let combinations = 0;
    for (const facts of everyCombination()) {
      combinations += 1;
      const state = connectionState(facts);
      expect(CONNECTION_STATES.filter((name) => name === state)).toHaveLength(1);
      const holding = ORDER.filter(([, rule]) => rule(facts)).map(([name]) => name);
      expect(holding.length, JSON.stringify(facts)).toBeGreaterThan(0);
      expect(state, JSON.stringify(facts)).toBe(holding[0]);
      seen.add(state);
    }
    // 2 built x 4 kinds x 3 switches x (1 with no check + 3 outcomes x 214 ages).
    expect(combinations).toBe(2 * 4 * 3 * (1 + 3 * AGES.length));
    expect([...seen].sort()).toEqual([...CONNECTION_STATES].sort());
  });

  const facts = (over: Partial<ConnectionFacts>): ConnectionFacts => ({
    anythingBuilt: true,
    selectedKind: 'real',
    switchOn: true,
    latestCheck: { outcome: 'passed', checkedAt: minutesBefore(4) },
    now: NOW,
    staleAfterMinutes: STALE,
    ...over,
  });

  it('reads each state in the order the specification gives', () => {
    expect(connectionState(facts({}))).toBe('connected');
    expect(connectionState(facts({ selectedKind: 'mock' }))).toBe('stand_in');
    expect(
      connectionState(facts({ latestCheck: { outcome: 'failed', checkedAt: minutesBefore(4) } })),
    ).toBe('failing');
    expect(connectionState(facts({ latestCheck: null }))).toBe('unchecked');
    expect(connectionState(facts({ switchOn: false }))).toBe('off');
    expect(connectionState(facts({ selectedKind: 'absent', switchOn: false }))).toBe(
      'not_connected',
    );
    expect(connectionState(facts({ anythingBuilt: false, selectedKind: 'absent' }))).toBe(
      'not_built',
    );
    expect(connectionState(facts({ selectedKind: null }))).toBe('not_built');
  });

  it('counts a check up to staleAfterMinutes and not one millisecond longer', () => {
    for (const outcome of ['passed', 'failed'] as const) {
      const at = (age: number): ConnectionState =>
        connectionState(facts({ latestCheck: { outcome, checkedAt: minutesBefore(age) } }));
      const counted = outcome === 'passed' ? 'connected' : 'failing';
      expect(at(STALE - 1 / 60_000)).toBe(counted);
      expect(at(STALE)).toBe(counted);
      expect(at(STALE + 1 / 60_000)).toBe('unchecked');
    }
  });

  it('does not count a check that was skipped, or one whose time cannot be read', () => {
    expect(
      connectionState(facts({ latestCheck: { outcome: 'skipped', checkedAt: minutesBefore(1) } })),
    ).toBe('unchecked');
    expect(
      connectionState(facts({ latestCheck: { outcome: 'passed', checkedAt: 'yesterday' } })),
    ).toBe('unchecked');
    expect(connectionState(facts({ now: 'now' }))).toBe('unchecked');
  });

  it('counts a check dated a little after the time given, and not one dated far after it', () => {
    // Two replicas' clocks never agree to the millisecond: a check stamped by one and read by
    // another a moment behind is still that check. One dated further ahead than the limit is a
    // record that cannot be trusted, and it counts no more than one that is too old.
    for (const outcome of ['passed', 'failed'] as const) {
      const at = (age: number): ConnectionState =>
        connectionState(facts({ latestCheck: { outcome, checkedAt: minutesBefore(age) } }));
      const counted = outcome === 'passed' ? 'connected' : 'failing';
      expect(at(-1 / 60_000)).toBe(counted);
      expect(at(-STALE)).toBe(counted);
      expect(at(-(STALE + 1 / 60_000))).toBe('unchecked');
      expect(at(-365 * 24 * 60)).toBe('unchecked');
    }
  });

  it('does not read a time that names no zone, which a machine would read as its own', () => {
    const local = '2026-12-02T11:56:00';
    expect(connectionState(facts({ latestCheck: { outcome: 'passed', checkedAt: local } }))).toBe(
      'unchecked',
    );
    expect(connectionState(facts({ now: '2026-12-02T12:00:00' }))).toBe('unchecked');
    expect(connectionState(facts({ now: '2026-12-02' }))).toBe('unchecked');
    // An offset is a zone: the same instant written two ways reads the same.
    const check = { outcome: 'passed', checkedAt: '2026-12-02T12:56:00+01:00' } as const;
    expect(connectionState(facts({ latestCheck: check }))).toBe('connected');
  });

  it('takes the time as a fact and never reads a clock', () => {
    // The same check, read at two times a decade from today: only the time given decides.
    const check = { outcome: 'passed', checkedAt: '2016-01-01T00:00:00.000Z' } as const;
    expect(connectionState(facts({ latestCheck: check, now: '2016-01-01T00:45:00.000Z' }))).toBe(
      'connected',
    );
    expect(connectionState(facts({ latestCheck: check, now: '2016-01-01T00:45:00.001Z' }))).toBe(
      'unchecked',
    );
  });

  it('reads the committed registry: the entries with nothing built are not built yet', () => {
    const file = registry();
    // Power BI, and the two sources the Team holdings page reads in the reader's own browser
    // (decision 0034): the service has no implementation of any of the three.
    const nothingBuilt = ['power_bi', 'team_workbooks', 'team_tables'];
    expect(
      file.connections
        .filter((entry) => !entry.implementations.some((impl) => impl.built))
        .map((entry) => entry.key)
        .sort(),
    ).toEqual([...nothingBuilt].sort());
    for (const entry of file.connections) {
      const selection = selectImplementation(entry, undefined);
      const state = connectionState({
        anythingBuilt: entry.implementations.some((impl) => impl.built),
        selectedKind: selection.ok ? selection.implementation.kind : null,
        switchOn: entry.killSwitch === null ? null : true,
        latestCheck: null,
        now: NOW,
        staleAfterMinutes: file.settings.staleAfterMinutes,
      });
      expect(state, entry.key).toBe(nothingBuilt.includes(entry.key) ? 'not_built' : 'unchecked');
    }
  });
});

describe('connectionSettingName', () => {
  it('derives the one setting that chooses an implementation from the connection key', () => {
    expect(connectionSettingName('documents')).toBe('PB_CONNECTION_DOCUMENTS');
    expect(connectionSettingName('sign_in')).toBe('PB_CONNECTION_SIGN_IN');
    expect(connectionSettingName('ai_model')).toBe('PB_CONNECTION_AI_MODEL');
  });

  it('gives every registry key a name of its own', () => {
    const names = registry().connections.map((entry) => connectionSettingName(entry.key));
    for (const name of names) expect(name).toMatch(/^PB_CONNECTION_[A-Z][A-Z0-9_]*$/);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('selectImplementation', () => {
  const documents = (): ConnectionsConfig['connections'][number] =>
    registry().connections.find((entry) => entry.key === 'documents')!;

  it('takes the registry default when nothing is set', () => {
    const selection = selectImplementation(documents(), undefined);
    expect(selection).toMatchObject({ ok: true, chosenBy: 'default' });
    expect(selection.ok && selection.implementation.id).toBe('stand_in');
  });

  it('takes the named implementation when it is built', () => {
    const selection = selectImplementation(documents(), 'none');
    expect(selection).toMatchObject({ ok: true, chosenBy: 'setting' });
    expect(selection.ok && selection.implementation.kind).toBe('absent');
  });

  it('refuses a name that does not exist or is not built, and never falls back', () => {
    expect(selectImplementation(documents(), 'elsewhere')).toEqual({
      ok: false,
      problem: 'unknown',
      chosen: 'elsewhere',
    });
    expect(selectImplementation(documents(), 'sharepoint_site')).toEqual({
      ok: false,
      problem: 'not_built',
      chosen: 'sharepoint_site',
    });
    // A setting that is present and empty names nothing: it is not the same as unset.
    expect(selectImplementation(documents(), '')).toEqual({
      ok: false,
      problem: 'unknown',
      chosen: '',
    });
  });

  it('says nothing is built for a connection with no default', () => {
    const powerBi = registry().connections.find((entry) => entry.key === 'power_bi')!;
    expect(selectImplementation(powerBi, undefined)).toEqual({
      ok: false,
      problem: 'nothing_built',
      chosen: null,
    });
  });
});

describe('what the API answers about a connection', () => {
  const ID = '7f000000-0000-4000-8000-000000000001';
  const check = {
    id: ID,
    implementation: 'stand_in',
    outcome: 'passed',
    reason: 'ok',
    latencyMs: 180,
    trigger: 'manual',
    newestItemAt: null,
    checkedAt: '2026-12-02T11:56:00.000Z',
  };
  const summary = {
    key: 'documents',
    name: 'Document store',
    group: 'files',
    state: 'stand_in',
    inUse: 'Stand-in on made-up files',
    switchOn: true,
    latestCheck: check,
  };

  it('holds a check only in the shapes the check log allows', () => {
    expect(connectionCheck.safeParse(check).success).toBe(true);
    expect(connectionCheck.safeParse({ ...check, reason: 'timeout' }).success).toBe(false);
    expect(connectionCheck.safeParse({ ...check, outcome: 'failed' }).success).toBe(false);
    expect(
      connectionCheck.safeParse({ ...check, outcome: 'failed', reason: 'timeout' }).success,
    ).toBe(true);
    expect(
      connectionCheck.safeParse({ ...check, outcome: 'skipped', reason: 'switched_off' }).success,
    ).toBe(true);
    expect(
      connectionCheck.safeParse({ ...check, outcome: 'skipped', reason: 'error' }).success,
    ).toBe(false);
    expect(
      connectionCheck.safeParse({ ...check, outcome: 'failed', reason: 'not_connected' }).success,
    ).toBe(false);
    expect(connectionCheck.safeParse({ ...check, latencyMs: 600_001 }).success).toBe(false);
    // A time is an instant with its zone, or it is refused: never a word, never a local time.
    for (const time of ['yesterday', '2026-12-02', '2026-12-02T11:56:00']) {
      expect(connectionCheck.safeParse({ ...check, checkedAt: time }).success, time).toBe(false);
      expect(connectionCheck.safeParse({ ...check, newestItemAt: time }).success, time).toBe(false);
    }
    expect(
      connectionCheck.safeParse({ ...check, newestItemAt: '2026-12-02T12:56:00+01:00' }).success,
    ).toBe(true);
    expect(connectionCheck.safeParse({ ...check, trigger: 'cron' }).success).toBe(false);
  });

  it('counts every state in the list, and carries the time it was worked out', () => {
    const counts = Object.fromEntries(CONNECTION_STATES.map((state) => [state, 0]));
    const list = { asOf: '2026-12-02T12:00:00.000Z', counts, connections: [summary] };
    expect(connectionList.safeParse(list).success).toBe(true);
    const { connected: _connected, ...short } = counts;
    expect(connectionList.safeParse({ ...list, counts: short }).success).toBe(false);
    const { asOf: _asOf, ...timeless } = list;
    expect(connectionList.safeParse(timeless).success).toBe(false);
    expect(connectionList.safeParse({ ...list, asOf: 'now' }).success).toBe(false);
  });

  it('says of a setting only its words and whether it is set', () => {
    const detail = {
      asOf: '2026-12-02T12:00:00.000Z',
      connection: summary,
      purpose: 'Where received documents are kept and read from.',
      critical: false,
      whenOff: 'No document can be opened, uploaded or read for extraction.',
      notBuiltReason: null,
      switchChanged: null,
      sendsContent: false,
      settings: [{ words: 'Folder of the file share', set: true }],
      permissions: [],
      licence: null,
      delivery: null,
      steps: [{ who: 'platform_admin', text: 'Open Connections and test it.' }],
      gate: 'G3',
      gateOpen: false,
      checks: [check],
    };
    expect(connectionDetail.safeParse(detail).success).toBe(true);
    const withValue = { ...detail, settings: [{ words: 'Folder', set: true, value: '/mnt/x' }] };
    expect(connectionDetail.safeParse(withValue).success).toBe(false);
    expect(connectionTestResult.safeParse({ asOf: detail.asOf, check }).success).toBe(true);
  });

  it('tells the browser which kind of sign-in this installation uses', () => {
    expect(authConfig.safeParse({ kind: 'mock', syntheticOnly: true }).success).toBe(true);
    const entra = {
      kind: 'entra',
      clientId: '00000000-0000-4000-8000-000000000000',
      authority: 'https://login.example.com/tenant',
      scope: 'api://example/access_as_user',
      syntheticOnly: false,
    };
    expect(authConfig.safeParse(entra).success).toBe(true);
    const { scope: _scope, ...noScope } = entra;
    expect(authConfig.safeParse(noScope).success).toBe(false);
    expect(authConfig.safeParse({ ...entra, authority: 'http://login.example.com' }).success).toBe(
      false,
    );
    expect(authConfig.safeParse({ kind: 'mock', syntheticOnly: true, clientId: 'x' }).success).toBe(
      false,
    );
  });

  it('reports the setup facts the list does not carry', () => {
    const status = {
      asOf: '2026-12-02T12:00:00.000Z',
      database: 'answering',
      schema: 'current',
      fieldKey: 'test_key',
      clearance: {
        installation: null,
        syntheticOnly: true,
        gates: Object.fromEntries(CLEARANCE_GATES.map((gate) => [gate, false])),
        goLive: false,
      },
    };
    expect(setupStatus.safeParse(status).success).toBe(true);
    expect(setupStatus.safeParse({ ...status, schema: 'ahead' }).success).toBe(false);
    const { G4: _g4, ...fewer } = status.clearance.gates;
    expect(
      setupStatus.safeParse({ ...status, clearance: { ...status.clearance, gates: fewer } })
        .success,
    ).toBe(false);
  });

  it('names the nine adapter slots a connection can fill', () => {
    expect([...ADAPTER_SLOTS]).toEqual([
      'identity',
      'documents',
      'mail',
      'accounting',
      'weeklyDrop',
      'opsDrop',
      'lookThrough',
      'ai',
      'benchmarks',
    ]);
  });
});
