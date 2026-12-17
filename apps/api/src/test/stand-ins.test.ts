import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix, relative } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import request from 'supertest';
import ts from 'typescript';
import { ProductionGuardError, unguarded } from '@pb/adapters';
import type { AdapterSet, IdentityProvider } from '@pb/adapters';
import { MockAiClient, MockIdentityProvider } from '@pb/adapters/mocks';
import { ADAPTER_SLOTS, connectionsConfig, mockUserList, problemDetails } from '@pb/contracts';
import { createTestDb } from '@pb/db/testing';
import { createApp } from '../app.js';
import { createLogger } from '../common/logging.js';
import { buildRuntime } from '../composition.js';
import type { RuntimeOverrides } from '../composition.js';
import { loadConfig } from '../config.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * Stand-ins behind one door (decision 0028, D5; slice S4). One file,
 * connections/factories.mock.ts, is the only source file of the API that imports the mock entry
 * point of the adapter package, and composition loads it by dynamic import, so an image built
 * without that file and without the mock entry point still starts. This slice moves code and
 * changes no behaviour: the pins below held before the move and hold after it.
 */

const SRC = new URL('../', import.meta.url).pathname;
const DOOR = 'connections/factories.mock.ts';

/**
 * How a source text reaches another module: a value, a type only (erased when built), for its
 * effect, on demand, by require, by a name worked out at run time (which no scan can read), or by
 * making a require of its own.
 */
type ImportKind =
  'static' | 'type' | 'side-effect' | 'dynamic' | 'require' | 'computed' | 'own-require';

interface FoundImport {
  specifier: string;
  kind: ImportKind;
}

/** What stands in the list for a module named by anything but a plain string. */
const NOT_A_PLAIN_STRING = '(not a plain string)';

/**
 * Every module a source text reaches, with how. The text is read with the compiler's own parser,
 * not by pattern, so a comment inside the brackets, an import attribute, a line break or a
 * template with no hole in it reads as what it is. A dynamic import or a require whose argument
 * is not a plain string is listed as computed, and a file that makes its own require as that:
 * neither can be followed, so the scan refuses both where it refuses a stand-in.
 */
function importsOf(source: string): FoundImport[] {
  const file = ts.createSourceFile('scanned.ts', source, ts.ScriptTarget.Latest, true);
  const found: FoundImport[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)) {
      const clause = node.importClause;
      const kind = clause === undefined ? 'side-effect' : clause.isTypeOnly ? 'type' : 'static';
      found.push({ specifier: node.moduleSpecifier.text, kind });
      const named = clause?.namedBindings;
      if (
        named !== undefined &&
        ts.isNamedImports(named) &&
        named.elements.some((e) => (e.propertyName ?? e.name).text === 'createRequire')
      )
        found.push({ specifier: node.moduleSpecifier.text, kind: 'own-require' });
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier !== undefined &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      found.push({
        specifier: node.moduleSpecifier.text,
        kind: node.isTypeOnly ? 'type' : 'static',
      });
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference)
    ) {
      const named = node.moduleReference.expression;
      found.push(
        ts.isStringLiteralLike(named)
          ? { specifier: named.text, kind: node.isTypeOnly ? 'type' : 'require' }
          : { specifier: NOT_A_PLAIN_STRING, kind: 'computed' },
      );
    } else if (ts.isImportTypeNode(node)) {
      // `typeof import('x')` and `import('x').T` name a type and are erased when built.
      const named = node.argument;
      if (ts.isLiteralTypeNode(named) && ts.isStringLiteralLike(named.literal))
        found.push({ specifier: named.literal.text, kind: 'type' });
    } else if (ts.isCallExpression(node)) {
      const onDemand = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      const byRequire = ts.isIdentifier(node.expression) && node.expression.text === 'require';
      if (onDemand || byRequire) {
        const named = node.arguments[0];
        found.push(
          named !== undefined && ts.isStringLiteralLike(named)
            ? { specifier: named.text, kind: onDemand ? 'dynamic' : 'require' }
            : { specifier: NOT_A_PLAIN_STRING, kind: 'computed' },
        );
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/** The mock entry point of the adapter package, by its package name or by a path into the package. */
const isMockEntry = (specifier: string): boolean =>
  /(?:^|\/)adapters\/(?:src\/|dist\/)?mocks(?:\.js|\.ts)?$/.test(specifier);
/**
 * Anything inside the adapter package but its main entry: the mock entry point under any
 * spelling, and a path to one file of the package (one stand-in's own class file, say).
 */
const isInsideAdapters = (specifier: string): boolean =>
  /^@pb\/adapters\/./.test(specifier) || /(?:^|\/)adapters\/(?:src|dist)\//.test(specifier);
const isDoor = (specifier: string): boolean =>
  /(?:^|\/)factories\.mock(?:\.js|\.ts)?$/.test(specifier);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return sourceFiles(path);
      return name.endsWith('.ts') ? [relative(SRC, path)] : [];
    });
}
const isTest = (file: string): boolean =>
  file.startsWith('test/') || /\.test\.[cm]?[jt]s$/.test(file);
const read = (file: string): string => readFileSync(join(SRC, file), 'utf8');
/** Where a relative specifier of a file points, from the source root; null for a package. */
const targetOf = (file: string, specifier: string): string | null =>
  specifier.startsWith('.') ? posix.normalize(posix.join(dirname(file), specifier)) : null;

/**
 * What the scan refuses in one shipped file that is not the door: anything of the adapter package
 * but its main entry, a module named at run time or loaded by a require the file made itself, and
 * a test file (the tests import the stand-ins, so a shipped file that imported one would bring
 * them along). The door is refused only what cannot be read.
 */
function refusedIn(file: string, source: string): string[] {
  const refused: string[] = [];
  for (const found of importsOf(source)) {
    const target = targetOf(file, found.specifier);
    if (found.kind === 'computed' || found.kind === 'own-require')
      refused.push(`${found.kind}: ${found.specifier}`);
    else if (file !== DOOR && isInsideAdapters(found.specifier))
      refused.push(`inside the adapter package: ${found.specifier}`);
    else if (target !== null && isTest(target)) refused.push(`a test file: ${found.specifier}`);
  }
  return refused;
}

describe('the source scan: one door to the stand-ins (D5)', () => {
  const files = sourceFiles(SRC);
  const shipped = files.filter((file) => !isTest(file));

  it('reads every form an import can take', () => {
    const sample = [
      "import { A } from '@pb/adapters/mocks';",
      "import type { B } from '@pb/adapters/mocks';",
      'import {',
      '  C,',
      '  D,',
      "} from '@pb/adapters/mocks';",
      "export { E } from '@pb/adapters/mocks';",
      "import '@pb/adapters/mocks';",
      "const f = await import('@pb/adapters/mocks');",
      "const g = require('@pb/adapters/mocks');",
      "import { H } from '../../../packages/adapters/src/mocks.js';",
      "import { I } from '@pb/adapters';",
      "import type { J } from './connections/factories.mock.js';",
      "const k = await import('./connections/factories.mock.js');",
      "export * from '@pb/adapters/mocks';",
      "const l = await import(/* a comment */ '@pb/adapters/mocks');",
      "const m = await import('@pb/adapters/mocks', { with: { type: 'json' } });",
      'const n = await import(`@pb/adapters/mocks`);',
      "import o = require('@pb/adapters/mocks');",
      "type P = typeof import('./connections/factories.mock.js');",
    ].join('\n');
    const found = importsOf(sample);
    expect(found.filter((i) => isMockEntry(i.specifier)).map((i) => i.kind)).toEqual([
      'static',
      'type',
      'static',
      'static',
      'side-effect',
      'dynamic',
      'require',
      'static',
      'static',
      'dynamic',
      'dynamic',
      'dynamic',
      'require',
    ]);
    expect(found.filter((i) => isDoor(i.specifier)).map((i) => i.kind)).toEqual([
      'type',
      'dynamic',
      'type',
    ]);
    expect(isMockEntry('@pb/adapters')).toBe(false);
    expect(isMockEntry('./mocks.js')).toBe(false);
    expect(isInsideAdapters('@pb/adapters')).toBe(false);
    expect(isInsideAdapters('@pb/adapters/mocks')).toBe(true);
  });

  it('does not take a method that is named import, or a word in a comment, for an import', () => {
    const sample = [
      "// import { A } from '@pb/adapters/mocks';",
      'const text = "import { B } from \'@pb/adapters/mocks\'";',
      'class Intake {',
      '  import(file: string): string {',
      '    return this.service.import(file);',
      '  }',
      '}',
    ].join('\n');
    expect(importsOf(sample)).toEqual([]);
  });

  it('refuses each way round the door that a pattern would have missed', () => {
    // One line each, as a shipped file that is not the door would hold it.
    const ways: Record<string, string> = {
      'a name put together at run time': "await import('@pb/adapters/' + 'mocks');",
      'a template with a hole in it': 'await import(`@pb/adapters/${entry}`);',
      'a name held in a variable': 'await import(entry);',
      'a require of a name held in a variable': 'require(entry);',
      'a require the file makes itself':
        "import { createRequire } from 'node:module';\ncreateRequire(import.meta.url)('@pb/adapters/mocks');",
      'the mock entry point spelt as a file': "import { A } from '@pb/adapters/mocks/index.js';",
      "one stand-in's own class file":
        "import { A } from '../../../packages/adapters/src/identity/mock.js';",
      'the built file of one stand-in':
        "import { A } from '../../../packages/adapters/dist/ai/mock.js';",
      'a type from inside the package': "import type { A } from '@pb/adapters/mocks';",
      'a test file, which imports the stand-ins':
        "import { startHarness } from './test/harness.js';",
      'a test beside the file': "import { helper } from './composition.test.js';",
    };
    for (const [way, source] of Object.entries(ways))
      expect(refusedIn('composition.ts', source), way).not.toEqual([]);
    expect(refusedIn('auth/auth.controller.ts', "import { x } from '../test/harness.js';")).toEqual(
      ['a test file: ../test/harness.js'],
    );
    // What a shipped file may hold: the main entry, the door for a type, the door on demand.
    const allowed = [
      "import { assertProductionSafe } from '@pb/adapters';",
      "import type { MockUser } from './connections/factories.mock.js';",
      "const door = await import('./connections/factories.mock.js');",
      "import { createLogger } from './common/logging.js';",
    ].join('\n');
    expect(refusedIn('composition.ts', allowed)).toEqual([]);
    // The door itself may import the mock entry point, and nothing that cannot be read.
    expect(refusedIn(DOOR, "import { A } from '@pb/adapters/mocks';")).toEqual([]);
    expect(refusedIn(DOOR, 'await import(entry);')).not.toEqual([]);
  });

  it('finds the door, and the door is where the mock entry point is imported', () => {
    expect(shipped).toContain(DOOR);
    expect(shipped.length).toBeGreaterThan(50);
    expect(importsOf(read(DOOR)).some((i) => isMockEntry(i.specifier))).toBe(true);
    // From the adapter package the door takes its main entry and its mock entry point by name,
    // and no path to a file inside it.
    expect(
      importsOf(read(DOOR))
        .map((i) => i.specifier)
        .filter((specifier) => specifier.includes('adapters'))
        .filter((specifier) => specifier !== '@pb/adapters' && specifier !== '@pb/adapters/mocks'),
    ).toEqual([]);
  });

  it('no other file of the API imports the mock entry point, not even for a type', () => {
    const offenders = shipped
      .filter((file) => file !== DOOR)
      .filter((file) => importsOf(read(file)).some((i) => isMockEntry(i.specifier)));
    expect(offenders).toEqual([]);
  });

  it('no shipped file reaches round the door: no file inside the adapter package, no name worked out at run time, no test file', () => {
    const offenders = shipped.flatMap((file) =>
      refusedIn(file, read(file)).map((why) => `${file}: ${why}`),
    );
    expect(offenders).toEqual([]);
  });

  it('nothing loads the door but composition, and only on demand', () => {
    const loads = shipped.flatMap((file) =>
      importsOf(read(file))
        .filter((i) => isDoor(i.specifier) && i.kind !== 'type')
        .map((i) => `${file}: ${i.kind}`),
    );
    expect(loads).toEqual(['composition.ts: dynamic']);
  });
});

describe('the default set, built through the door', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(async () => {
    await h.close();
  });

  it('holds these names and kinds, pinned, one for each slot of the registry contract', () => {
    const { clock: _clock, ...slots } = h.runtime.adapters;
    expect(
      Object.fromEntries(
        Object.entries(slots).map(([slot, adapter]) => [
          slot,
          `${adapter.info.name} (${adapter.info.kind})`,
        ]),
      ),
    ).toEqual({
      identity: 'identity.mock (mock)',
      documents: 'documents.local_folder (mock)',
      mail: 'mail.fixtures (mock)',
      accounting: 'accounting.local_folder (mock)',
      weeklyDrop: 'drop.local_folder.weekly (mock)',
      opsDrop: 'drop.local_folder.ops_drop (mock)',
      lookThrough: 'lookthrough.local_folder (mock)',
      ai: 'ai.mock (mock)',
      benchmarks: 'benchmarks.synthetic (mock)',
    });
    expect(Object.keys(slots).sort()).toEqual([...ADAPTER_SLOTS].sort());
  });

  it('is of the kind the registry says of each default, slot by slot', () => {
    // The registry is what a start is checked against from slice S5, before anything is built;
    // a stand-in that the file called real would pass that check. So the kind an adapter says of
    // itself and the kind the registry says of it are compared here, where both can be seen.
    const registry = connectionsConfig.parse(
      JSON.parse(
        readFileSync(new URL('../../../../config/connections.json', import.meta.url), 'utf8'),
      ),
    );
    const compared: string[] = [];
    for (const entry of registry.connections) {
      if (entry.slot === null) continue;
      const chosen = entry.implementations.find((impl) => impl.id === entry.default);
      expect(chosen?.built, entry.key).toBe(true);
      expect(h.runtime.adapters[entry.slot].info.kind, entry.key).toBe(chosen?.kind);
      compared.push(entry.slot);
    }
    expect(compared.sort()).toEqual(['documents', 'identity']);
  });

  it('keeps the unwrapped set for a test that reaches into a stand-in', () => {
    expect(Object.keys(h.runtime.raw).sort()).toEqual(Object.keys(h.runtime.adapters).sort());
    // The stand-in model records its calls; a wrapped adapter would not show them.
    expect(Array.isArray((h.runtime.raw.ai as { calls?: unknown }).calls)).toBe(true);
  });

  it('creates the stand-in folders and loads the truth sidecars, as before', () => {
    const { PB_DOCUMENT_ROOT, PB_ACCOUNTING_ROOT, PB_DROP_ROOT } = h.runtime.config;
    for (const dir of [
      PB_DOCUMENT_ROOT,
      PB_ACCOUNTING_ROOT,
      join(PB_DROP_ROOT, 'weekly', 'in'),
      join(PB_DROP_ROOT, 'ops-drop', 'in'),
      join(PB_DROP_ROOT, 'lookthrough'),
    ])
      expect(existsSync(dir), dir).toBe(true);
    const hashes = new Set(h.documents.documents.map((doc) => doc.truth.contentHash));
    expect(hashes.size).toBeGreaterThan(0);
    expect([...h.runtime.truths.keys()].sort()).toEqual([...hashes].sort());
  });

  it('GET /api/v1/auth/mock-users answers every made-up person, in order, with four fields and no more', async () => {
    const res = await h.http().get('/api/v1/auth/mock-users').expect(200);
    const expected = {
      users: h.dataset.users.map((u) => ({
        id: u.id,
        externalId: u.externalId,
        displayName: u.displayName,
        roles: u.roles,
      })),
    };
    expect(res.body).toEqual(expected);
    expect(expected.users.length).toBeGreaterThan(5);
    expect(mockUserList.parse(res.body)).toEqual(expected);
    // The people the controller answers are the ones the door handed to composition.
    expect(h.runtime.mockUsers.map((u) => u.externalId)).toEqual(
      h.dataset.users.map((u) => u.externalId),
    );
  });
});

describe('the made-up people, outside the default run', () => {
  const VIEWER = {
    id: '10000000-0000-4000-8000-000000000001',
    externalId: 'viewer.one',
    displayName: 'Viewer One',
    roles: ['viewer'],
    clientIds: [],
  } as const;
  const ADMIN = {
    id: '10000000-0000-4000-8000-000000000002',
    externalId: 'admin.one',
    displayName: 'Admin One',
    roles: ['platform_admin'],
    clientIds: [],
  } as const;

  /** An API over an empty test database, with the made-up people and the overrides a case gives. */
  async function answerOf(
    overrides: RuntimeOverrides,
  ): Promise<{ status: number; body: unknown; mockUsers: readonly { externalId: string }[] }> {
    const scratch = mkdtempSync(join(tmpdir(), 'pb-stand-ins-'));
    onTestFinished(() => rmSync(scratch, { recursive: true, force: true }));
    const db = await createTestDb();
    const runtime = await buildRuntime(
      loadConfig({
        NODE_ENV: 'test',
        PB_LOG_LEVEL: 'silent',
        PB_CONFIG_DIR: new URL('../../../../config/', import.meta.url).pathname,
        PB_DOCUMENT_ROOT: join(scratch, 'documents'),
        PB_ACCOUNTING_ROOT: join(scratch, 'accounting'),
        PB_DROP_ROOT: join(scratch, 'drops'),
      }),
      { db, logger: createLogger('silent'), ...overrides },
    );
    const app = await createApp(runtime);
    try {
      const res = await request(app.getHttpServer() as Parameters<typeof request>[0]).get(
        '/api/v1/auth/mock-users',
      );
      return { status: res.status, body: res.body as unknown, mockUsers: runtime.mockUsers };
    } finally {
      await app.close();
      await db.close();
    }
  }

  it('lists a person once when the users given name them twice, as the stand-in sign-in holds them', async () => {
    const answer = await answerOf({
      mockUsers: [VIEWER, ADMIN, { ...VIEWER, displayName: 'Viewer One, later' }],
    });
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({
      users: [
        {
          id: VIEWER.id,
          externalId: 'viewer.one',
          displayName: 'Viewer One, later',
          roles: ['viewer'],
        },
        {
          id: ADMIN.id,
          externalId: 'admin.one',
          displayName: 'Admin One',
          roles: ['platform_admin'],
        },
      ],
    });
  });

  it('answers an empty list when there are no made-up people', async () => {
    const answer = await answerOf({ mockUsers: [] });
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({ users: [] });
  });

  it('lists the people of a stand-in sign-in a caller gives, not those of the door, as before the move', async () => {
    const answer = await answerOf({
      mockUsers: [VIEWER],
      adapters: { identity: new MockIdentityProvider([ADMIN]) },
    });
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({
      users: [
        {
          id: ADMIN.id,
          externalId: 'admin.one',
          displayName: 'Admin One',
          roles: ['platform_admin'],
        },
      ],
    });
    expect(answer.mockUsers.map((u) => u.externalId)).toEqual(['admin.one']);
  });

  it('answers 404 when the sign-in in use is not the stand-in, and holds no made-up people then', async () => {
    const real: IdentityProvider = {
      info: { name: 'identity.test_real', kind: 'real', killSwitch: 'adapter.identity' },
      authenticate: () => Promise.resolve(null),
      healthCheck: () => Promise.resolve({ ok: true }),
    };
    const answer = await answerOf({ mockUsers: [VIEWER], adapters: { identity: real } });
    expect(answer.status).toBe(404);
    expect(problemDetails.parse(answer.body).type).toMatch(/not-found$/);
    expect(answer.mockUsers).toEqual([]);
  });
});

describe('production, where every stand-in is refused', () => {
  it('names each stand-in of the default set and creates no folder', async () => {
    const scratch = mkdtempSync(join(tmpdir(), 'pb-production-'));
    onTestFinished(() => rmSync(scratch, { recursive: true, force: true }));
    const config = loadConfig({
      NODE_ENV: 'production',
      PB_MOCK_IDENTITY: 'false',
      PB_LOG_LEVEL: 'silent',
      PB_DOCUMENT_ROOT: join(scratch, 'documents'),
      PB_ACCOUNTING_ROOT: join(scratch, 'accounting'),
      PB_DROP_ROOT: join(scratch, 'drops'),
    });
    const refusal = await buildRuntime(config, { mockUsers: [] }).then(
      () => null,
      (error: unknown) => error,
    );
    expect(refusal).toBeInstanceOf(ProductionGuardError);
    expect((refusal as ProductionGuardError).offenders).toEqual([
      'identity.mock',
      'documents.local_folder',
      'mail.fixtures',
      'accounting.local_folder',
      'drop.local_folder.weekly',
      'drop.local_folder.ops_drop',
      'lookthrough.local_folder',
      'ai.mock',
      'benchmarks.synthetic',
    ]);
    expect(readdirSync(scratch)).toEqual([]);
  });
});

describe('when a caller gives every slot', () => {
  /** Adapters that exist only in this test: enough to stand in a slot, never called. */
  const everySlotReal = (): Omit<AdapterSet, 'clock'> =>
    Object.fromEntries(
      ADAPTER_SLOTS.map((slot) => [
        slot,
        {
          info: { name: `${slot}.test_real`, kind: 'real', killSwitch: 'adapter.test' },
          healthCheck: () => Promise.resolve({ ok: true }),
        },
      ]),
    ) as unknown as Omit<AdapterSet, 'clock'>;

  it('does for a stand-in the caller gave what that stand-in needs, and creates no folder', async () => {
    const scratch = mkdtempSync(join(tmpdir(), 'pb-given-stand-ins-'));
    onTestFinished(() => rmSync(scratch, { recursive: true, force: true }));
    const identity = new MockIdentityProvider([
      {
        id: '10000000-0000-4000-8000-000000000003',
        externalId: 'given.one',
        displayName: 'Given One',
        roles: ['viewer'],
      },
    ]);
    const ai = new MockAiClient();
    const db = await createTestDb();
    try {
      const runtime = await buildRuntime(
        loadConfig({
          NODE_ENV: 'test',
          PB_LOG_LEVEL: 'silent',
          PB_CONFIG_DIR: new URL('../../../../config/', import.meta.url).pathname,
          PB_DOCUMENT_ROOT: join(scratch, 'documents'),
          PB_ACCOUNTING_ROOT: join(scratch, 'accounting'),
          PB_DROP_ROOT: join(scratch, 'drops'),
        }),
        {
          db,
          logger: createLogger('silent'),
          adapters: { ...everySlotReal(), identity, ai },
          mockUsers: [],
        },
      );
      // The people are the given sign-in's own, and the prototype models are on the given client.
      expect(runtime.mockUsers.map((u) => u.externalId)).toEqual(['given.one']);
      // Four: the classifier, the two extractors and the interaction summarizer.
      expect(await ai.healthCheck()).toEqual({ ok: true, detail: '4 fixtures' });
      // The nine stand-ins of the door were not built: none of its folders exists.
      expect(readdirSync(scratch)).toEqual([]);
    } finally {
      await db.close();
    }
  });

  it('builds the set from what was given when none is a stand-in: no stand-in folder, no truth, no made-up person', async () => {
    const scratch = mkdtempSync(join(tmpdir(), 'pb-given-'));
    onTestFinished(() => rmSync(scratch, { recursive: true, force: true }));
    const given = everySlotReal();
    const db = await createTestDb();
    try {
      const runtime = await buildRuntime(
        loadConfig({
          NODE_ENV: 'test',
          PB_LOG_LEVEL: 'silent',
          PB_CONFIG_DIR: new URL('../../../../config/', import.meta.url).pathname,
          PB_DOCUMENT_ROOT: join(scratch, 'documents'),
          PB_ACCOUNTING_ROOT: join(scratch, 'accounting'),
          PB_DROP_ROOT: join(scratch, 'drops'),
        }),
        { db, logger: createLogger('silent'), adapters: given, mockUsers: [] },
      );
      for (const slot of ADAPTER_SLOTS) {
        // The document store is wrapped in its connection's guard whatever fills the slot
        // (slice S8, decision 0028 D6); the guard holds the given adapter, and Runtime.raw is it.
        if (slot === 'documents') expect(unguarded(runtime.adapters[slot]), slot).toBe(given[slot]);
        else expect(runtime.adapters[slot], slot).toBe(given[slot]);
        expect(runtime.raw[slot], slot).toBe(given[slot]);
      }
      expect(runtime.truths.size).toBe(0);
      expect(runtime.mockUsers).toEqual([]);
      // The door creates the stand-in folders outside production; none exists, so it was not opened.
      expect(readdirSync(scratch)).toEqual([]);
    } finally {
      await db.close();
    }
  });
});
