import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { ProductionGuardError, StartRefusedError } from '@pb/adapters';
import type { AdapterError } from '@pb/adapters';
import {
  ADAPTER_SLOTS,
  clearanceFor,
  connectionSettingName,
  connectionsConfig,
  dataClearance,
} from '@pb/contracts';
import type { ConnectionsConfig } from '@pb/contracts';
import { createTestDb } from '@pb/db/testing';
import { createLogger } from '../common/logging.js';
import { buildRuntime } from '../composition.js';
import type { Runtime } from '../composition.js';
import { configSchema, loadConfig } from '../config.js';
import { STAND_INS } from '../connections/factories.js';
import { openStandIns } from '../connections/factories.mock.js';
import { selectConnections } from '../connections/selection.js';
import type { SelectionInput } from '../connections/selection.js';
import { startOverConfig } from './config-copy.js';
import { startHarness } from './harness.js';

/*
 * Composition through the registry (decision 0028, slice S5; specification section 4.6): which
 * implementation fills sign-in and the document store comes from config/connections.json and the
 * installation's settings, and every reason to refuse a start is found before anything is built,
 * each named in words. The refusals are walked on the pure selection, then the order and the
 * errors through a real start.
 */

const CONFIG_DIR = new URL('../../../../config/', import.meta.url).pathname;
const readJson = (name: string): unknown =>
  JSON.parse(readFileSync(join(CONFIG_DIR, name), 'utf8')) as unknown;
const committed = (): ConnectionsConfig => connectionsConfig.parse(readJson('connections.json'));

/** The committed registry with one implementation of the document store marked built, as a test-only change. */
function withBuilt(registry: ConnectionsConfig, key: string, id: string): ConnectionsConfig {
  const copy = structuredClone(registry);
  for (const entry of copy.connections) {
    if (entry.key !== key) continue;
    entry.implementations = entry.implementations.map((impl) => {
      if (impl.id !== id || impl.built) return impl;
      const { notBuiltReason: _reason, ...rest } = impl;
      return {
        ...rest,
        built: true as const,
        settings: rest.settings ?? [],
        auth: 'none' as const,
      };
    });
  }
  return copy;
}

function select(change: Partial<SelectionInput> = {}): ReturnType<typeof selectConnections> {
  return selectConnections({
    registry: committed(),
    nodeEnv: 'test',
    mockIdentity: 'true',
    chosen: {},
    env: {},
    // The top-level record of the committed clearance file: synthetic only, every gate closed.
    clearance: clearanceFor(dataClearance.parse(readJson('data_clearance.json')), undefined),
    prototypeFieldKey: true,
    given: {},
    ...change,
  });
}

describe('the selection settings (D2)', () => {
  it('are exactly one per connection of the registry, named by connectionSettingName', () => {
    const inSchema = Object.keys(configSchema.shape).filter((name) =>
      name.startsWith('PB_CONNECTION_'),
    );
    expect(inSchema.sort()).toEqual(
      committed()
        .connections.map((entry) => connectionSettingName(entry.key))
        .sort(),
    );
  });

  it('read an empty value as unset, the same as an unknown selection setting left empty', () => {
    const config = loadConfig({ PB_CONNECTION_DOCUMENTS: '', PB_INSTALLATION: '' });
    expect(config.PB_CONNECTION_DOCUMENTS).toBeUndefined();
    expect(config.PB_INSTALLATION).toBeUndefined();
    expect(loadConfig({ PB_CONNECTION_DOCUMENTS: 'none' }).PB_CONNECTION_DOCUMENTS).toBe('none');
  });

  it('refuse a value not shaped as a name in words, beside every other offender, and never echo it', async () => {
    const { refusal } = await startWith({
      PB_CONNECTION_DOCUMENTS: 'Mounted Folder',
      PB_CONNECTION_SIGN_IN: '../etc',
      PB_INSTALLATION: 'Example Fund',
      PB_CONNECTION_TEAMS: 'none',
    });
    expect(refusal).toBeInstanceOf(StartRefusedError);
    const offenders = (refusal as StartRefusedError).offenders;
    expect(offenders).toEqual([
      'PB_CONNECTION_TEAMS names no connection: no connection has that key.',
      'PB_INSTALLATION is not shaped as the name of an installation (lower-case letters, digits and hyphens), so which installation this is cannot be read.',
      'Sign-in: PB_CONNECTION_SIGN_IN is not shaped as the name of an implementation (lower-case letters, digits and underscores).',
      'Document store: PB_CONNECTION_DOCUMENTS is not shaped as the name of an implementation (lower-case letters, digits and underscores).',
    ]);
    expect(offenders.join(' ')).not.toMatch(/Mounted|etc|Example/);
  });
});

describe('with nothing set', () => {
  it('chooses the registry default for each connection, and a stand-in for every slot', () => {
    const selection = select();
    expect(selection.selected).toEqual({ sign_in: 'mock_picker', documents: 'stand_in' });
    expect(selection.refusals).toEqual([]);
    expect(selection.production).toEqual([]);
    for (const slot of ADAPTER_SLOTS) expect(selection.slots[slot].kind, slot).toBe('mock');
    expect(selection.slots.documents.key).toBe('documents');
    expect(selection.slots.mail.key).toBeNull();
  });

  it('names each stand-in as its adapter names itself, so production can refuse before the door opens', () => {
    const scratch = mkdtempSync(join(tmpdir(), 'pb-stand-in-names-'));
    onTestFinished(() => rmSync(scratch, { recursive: true, force: true }));
    const config = loadConfig({
      NODE_ENV: 'production',
      PB_DOCUMENT_ROOT: join(scratch, 'documents'),
      PB_ACCOUNTING_ROOT: join(scratch, 'accounting'),
      PB_DROP_ROOT: join(scratch, 'drops'),
      PB_MAIL_ROOT: join(scratch, 'mail'),
    });
    const { adapters } = openStandIns(config, ADAPTER_SLOTS, []);
    for (const slot of ADAPTER_SLOTS)
      expect(adapters[slot]?.info.name, slot).toBe(STAND_INS[slot].name);
    // Opened in production, the door creates nothing.
    expect(readdirSync(scratch)).toEqual([]);
  });
});

describe('the S5 refusals, each naming its offender in words', () => {
  it('a setting that names an implementation the connection does not have', () => {
    const { refusals } = select({ chosen: { PB_CONNECTION_DOCUMENTS: 'drop_box' } });
    expect(refusals).toEqual([
      'Document store: PB_CONNECTION_DOCUMENTS names drop_box, which is not one of its implementations.',
    ]);
  });

  it('a setting that names an implementation that is not built, with no fallback to the default', () => {
    const selection = select({ chosen: { PB_CONNECTION_DOCUMENTS: 'mounted_folder' } });
    expect(selection.refusals).toEqual([
      'Document store: PB_CONNECTION_DOCUMENTS names mounted_folder, which is not built yet.',
    ]);
    expect(selection.selected).not.toHaveProperty('documents');
  });

  it('a selection setting that names no connection at all', () => {
    const { refusals } = select({ env: { PB_CONNECTION_DOCUMENT: 'none' } });
    expect(refusals).toEqual([
      'PB_CONNECTION_DOCUMENT names no connection: no connection has that key.',
    ]);
  });

  it('sign-in set to nothing connected', () => {
    const { refusals } = select({ chosen: { PB_CONNECTION_SIGN_IN: 'none' } });
    expect(refusals).toEqual([
      'Sign-in cannot be nothing connected: PB_CONNECTION_SIGN_IN names none, and nobody could sign in.',
    ]);
  });

  it('the flag saying no stand-in sign-in while the stand-in is selected', () => {
    const { refusals } = select({ mockIdentity: 'false' });
    expect(refusals).toEqual([
      'Sign-in is the stand-in list of made-up people while PB_MOCK_IDENTITY is false: the two locks disagree.',
    ]);
  });

  it('the flag saying stand-in sign-in while a real sign-in is selected', () => {
    const registry = withBuilt(committed(), 'sign_in', 'entra');
    const { refusals } = select({
      registry,
      chosen: { PB_CONNECTION_SIGN_IN: 'entra' },
      env: {
        PB_ENTRA_TENANT_ID: 'x',
        PB_ENTRA_AUDIENCE: 'x',
        PB_ENTRA_SCOPE: 'x',
        PB_ENTRA_SPA_CLIENT_ID: 'x',
      },
    });
    expect(refusals).toContain(
      'Sign-in is real while PB_MOCK_IDENTITY is true: the two locks disagree, so neither is trusted.',
    );
  });

  it('a selected implementation that lacks a setting it needs, named with its words and never a value', () => {
    const registry = withBuilt(committed(), 'documents', 'mounted_folder');
    const chosen = { PB_CONNECTION_DOCUMENTS: 'mounted_folder' };
    const missing = select({ registry, chosen }).refusals;
    expect(missing).toContain(
      'Document store (Mounted file share) needs PB_DOCUMENT_ROOT (Folder of the file share), which is not set.',
    );
    const given = select({ registry, chosen, env: { PB_DOCUMENT_ROOT: '/mnt/somewhere' } });
    expect(given.refusals.join(' ')).not.toContain('needs PB_DOCUMENT_ROOT');
    expect(given.refusals.join(' ')).not.toContain('/mnt/somewhere');
  });

  it('an implementation the registry marks built and this build cannot make', () => {
    const registry = withBuilt(committed(), 'documents', 'mounted_folder');
    const { refusals } = select({
      registry,
      chosen: { PB_CONNECTION_DOCUMENTS: 'mounted_folder' },
      env: { PB_DOCUMENT_ROOT: '/mnt/somewhere' },
    });
    expect(refusals).toContain(
      'Document store (Mounted file share) is marked built, and this build has nothing that makes it.',
    );
  });

  it('lists every offender, in the order of the table, not only the first', () => {
    const { refusals } = select({
      mockIdentity: 'false',
      chosen: { PB_CONNECTION_DOCUMENTS: 'drop_box' },
      env: { PB_CONNECTION_TEAMS: 'none' },
    });
    expect(refusals).toEqual([
      'PB_CONNECTION_TEAMS names no connection: no connection has that key.',
      'Document store: PB_CONNECTION_DOCUMENTS names drop_box, which is not one of its implementations.',
      'Sign-in is the stand-in list of made-up people while PB_MOCK_IDENTITY is false: the two locks disagree.',
    ]);
  });

  it('in production lists each stand-in apart, by its adapter name, and never the absent store', () => {
    const selection = select({
      nodeEnv: 'production',
      mockIdentity: 'false',
      chosen: { PB_CONNECTION_DOCUMENTS: 'none' },
    });
    expect(selection.production).toEqual(
      ADAPTER_SLOTS.filter((slot) => slot !== 'documents').map((slot) => STAND_INS[slot].name),
    );
    const flagged = select({ nodeEnv: 'production' }).production;
    expect(flagged.at(-1)).toBe('mock identity flag');
  });
});

/** Starts the API over scratch folders with the settings given: the runtime, or what stopped it. */
async function startWith(
  settings: Record<string, string>,
  withDb = false,
): Promise<{ runtime: Runtime | null; refusal: unknown; scratch: string }> {
  const scratch = mkdtempSync(join(tmpdir(), 'pb-connections-start-'));
  onTestFinished(() => rmSync(scratch, { recursive: true, force: true }));
  const env = {
    NODE_ENV: 'test',
    PB_LOG_LEVEL: 'silent',
    PB_CONFIG_DIR: CONFIG_DIR,
    PB_DOCUMENT_ROOT: join(scratch, 'documents'),
    PB_ACCOUNTING_ROOT: join(scratch, 'accounting'),
    PB_DROP_ROOT: join(scratch, 'drops'),
    PB_MAIL_ROOT: join(scratch, 'mail'),
    ...settings,
  };
  const db = withDb ? await createTestDb() : undefined;
  if (db !== undefined) onTestFinished(() => db.close());
  try {
    const runtime = await buildRuntime(loadConfig(env), {
      ...(db === undefined ? {} : { db }),
      logger: createLogger('silent'),
      mockUsers: [],
      env,
    });
    return { runtime, refusal: null, scratch };
  } catch (refusal) {
    return { runtime: null, refusal, scratch };
  }
}

describe('a start through the registry', () => {
  it('refuses in production first, as the existing guard error, even when another setting is wrong', async () => {
    const { refusal, scratch } = await startWith({
      NODE_ENV: 'production',
      PB_MOCK_IDENTITY: 'false',
      PB_CONNECTION_DOCUMENTS: 'drop_box',
    });
    expect(refusal).toBeInstanceOf(ProductionGuardError);
    expect(readdirSync(scratch)).toEqual([]);
  });

  it('refuses anywhere else as one StartRefusedError, before any stand-in folder is made', async () => {
    const { refusal, scratch } = await startWith({
      PB_CONNECTION_DOCUMENTS: 'mounted_folder',
      PB_CONNECTION_SIGN_IN: 'none',
    });
    expect(refusal).toBeInstanceOf(StartRefusedError);
    expect((refusal as StartRefusedError).offenders).toEqual([
      'Document store: PB_CONNECTION_DOCUMENTS names mounted_folder, which is not built yet.',
      'Sign-in cannot be nothing connected: PB_CONNECTION_SIGN_IN names none, and nobody could sign in.',
    ]);
    expect(readdirSync(scratch)).toEqual([]);
  });

  it('refuses a start with no registry, or a broken one, naming the file', async () => {
    const db = await createTestDb();
    onTestFinished(() => db.close());
    const missing = await startOverConfig(db, (dir) => rmSync(join(dir, 'connections.json')));
    expect(String(missing)).toContain('config file is missing: connections.json');
    const broken = await startOverConfig(db, (dir) => {
      const file = join(dir, 'connections.json');
      const registry = JSON.parse(readFileSync(file, 'utf8')) as { settings: object };
      registry.settings = { ...registry.settings, unknown: 1 };
      writeFileSync(file, JSON.stringify(registry));
    });
    expect(String(broken)).toContain('config file is not valid (connections.json)');
  });

  it('with nothing set, records the defaults it chose', async () => {
    const { runtime } = await startWith({}, true);
    expect(runtime?.selected).toEqual({ sign_in: 'mock_picker', documents: 'stand_in' });
    expect(runtime?.connections.connections.map((e) => e.key)).toContain('documents');
  });

  it('with the document store set to nothing connected, starts with the absent store and makes no document folder', async () => {
    const { runtime, scratch } = await startWith({ PB_CONNECTION_DOCUMENTS: 'none' }, true);
    expect(runtime).not.toBeNull();
    const documents = runtime!.adapters.documents;
    expect(documents.info).toEqual({
      name: 'documents.none',
      kind: 'absent',
      killSwitch: 'adapter.documents',
    });
    const failure = await documents.list('inbox').then(
      () => null,
      (error: unknown) => error,
    );
    expect((failure as AdapterError).code).toBe('not_connected');
    // Every other slot is the stand-in it was; the document store's folder was never made.
    expect(runtime!.adapters.identity.info.name).toBe('identity.mock');
    expect(runtime!.adapters.accounting.info.name).toBe('accounting.local_folder');
    expect(readdirSync(scratch).sort()).toEqual(['accounting', 'drops']);
    expect(runtime!.selected.documents).toBe('none');
  });
});

describe('a harness start', () => {
  it('reads the settings it is given as the whole environment, so the selection and its checks see one source', async () => {
    // A selection setting that names no connection, given the way a test gives any setting: the
    // start reads it from the same settings as the selection, and refuses it in words.
    const refusal = await startHarness({ settings: { PB_CONNECTION_TEAMS: 'none' } }).then(
      async (h) => {
        await h.close();
        return null;
      },
      (error: unknown) => error,
    );
    expect(refusal).toBeInstanceOf(StartRefusedError);
    expect((refusal as StartRefusedError).offenders).toEqual([
      'PB_CONNECTION_TEAMS names no connection: no connection has that key.',
    ]);
  });
});
