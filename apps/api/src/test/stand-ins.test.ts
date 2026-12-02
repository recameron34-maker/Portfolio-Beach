import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { ProductionGuardError } from '@pb/adapters';
import type { AdapterSet, IdentityProvider } from '@pb/adapters';
import { ADAPTER_SLOTS, mockUserList, problemDetails } from '@pb/contracts';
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

type ImportKind = 'static' | 'type' | 'side-effect' | 'dynamic' | 'require';

/** Every module a source text imports, with how: a value, a type only, for its effect, on demand, or by require. */
function importsOf(source: string): { specifier: string; kind: ImportKind }[] {
  const found: { specifier: string; kind: ImportKind }[] = [];
  for (const m of source.matchAll(
    /^\s*(?:import|export)\s+(type\s+)?[^;'"]*?\bfrom\s*['"]([^'"]+)['"]/gm,
  ))
    found.push({ specifier: m[2]!, kind: m[1] === undefined ? 'static' : 'type' });
  for (const m of source.matchAll(/^\s*import\s*['"]([^'"]+)['"]/gm))
    found.push({ specifier: m[1]!, kind: 'side-effect' });
  for (const m of source.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g))
    found.push({ specifier: m[1]!, kind: 'dynamic' });
  for (const m of source.matchAll(/\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g))
    found.push({ specifier: m[1]!, kind: 'require' });
  return found;
}

/** The mock entry point of the adapter package, by its package name or by a path into the package. */
const isMockEntry = (specifier: string): boolean =>
  /(?:^|\/)adapters\/(?:src\/|dist\/)?mocks(?:\.js|\.ts)?$/.test(specifier);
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
const isTest = (file: string): boolean => file.startsWith('test/') || file.endsWith('.test.ts');
const read = (file: string): string => readFileSync(join(SRC, file), 'utf8');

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
    ].join('\n');
    const found = importsOf(sample);
    expect(found.filter((i) => isMockEntry(i.specifier)).map((i) => i.kind)).toEqual([
      'static',
      'type',
      'static',
      'static',
      'static',
      'side-effect',
      'dynamic',
      'require',
    ]);
    expect(found.filter((i) => isDoor(i.specifier)).map((i) => i.kind)).toEqual([
      'type',
      'dynamic',
    ]);
    expect(isMockEntry('@pb/adapters')).toBe(false);
    expect(isMockEntry('./mocks.js')).toBe(false);
  });

  it('finds the door, and the door is where the mock entry point is imported', () => {
    expect(shipped).toContain(DOOR);
    expect(shipped.length).toBeGreaterThan(50);
    expect(importsOf(read(DOOR)).some((i) => isMockEntry(i.specifier))).toBe(true);
  });

  it('no other file of the API imports the mock entry point, not even for a type', () => {
    const offenders = shipped
      .filter((file) => file !== DOOR)
      .filter((file) => importsOf(read(file)).some((i) => isMockEntry(i.specifier)));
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

describe('when a caller gives every slot, no stand-in is in use', () => {
  it('builds the set from what was given: no stand-in folder, no truth, no made-up person', async () => {
    const scratch = mkdtempSync(join(tmpdir(), 'pb-given-'));
    // Adapters that exist only in this test: enough to stand in a slot, never called.
    const given = Object.fromEntries(
      ADAPTER_SLOTS.map((slot) => [
        slot,
        {
          info: { name: `${slot}.test_real`, kind: 'real', killSwitch: 'adapter.test' },
          healthCheck: () => Promise.resolve({ ok: true }),
        },
      ]),
    ) as unknown as Omit<AdapterSet, 'clock'>;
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
        expect(runtime.adapters[slot], slot).toBe(given[slot]);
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
