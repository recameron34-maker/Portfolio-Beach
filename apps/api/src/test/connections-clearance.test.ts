import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { StartRefusedError } from '@pb/adapters';
import { clearanceFor, connectionsConfig, dataClearance } from '@pb/contracts';
import type { ClearanceRecord, ConnectionsConfig } from '@pb/contracts';
import { DEV_FIELD_KEY } from '@pb/db';
import { createTestDb } from '@pb/db/testing';
import { createLogger } from '../common/logging.js';
import { isPrototypeFieldKey } from '../common/fieldCipher.js';
import { buildRuntime } from '../composition.js';
import { loadConfig } from '../config.js';
import { selectConnections } from '../connections/selection.js';
import type { SelectionInput } from '../connections/selection.js';
import { startOverConfig } from './config-copy.js';

/*
 * The data clearance gates at start (decision 0028, D24; slice S6). The real implementations
 * here exist only in this test: the committed registry marks nothing real as built, so each case
 * marks one built in a copy. Every installation, approver and date is made up.
 */

const CONFIG_DIR = new URL('../../../../config/', import.meta.url).pathname;
const readJson = (name: string): unknown =>
  JSON.parse(readFileSync(join(CONFIG_DIR, name), 'utf8')) as unknown;
const committed = (): ConnectionsConfig => connectionsConfig.parse(readJson('connections.json'));

/** A copy of the committed registry with the named implementations marked built. */
function withBuilt(...marks: [key: string, id: string][]): ConnectionsConfig {
  const copy = structuredClone(committed());
  for (const entry of copy.connections)
    entry.implementations = entry.implementations.map((impl) => {
      if (impl.built || !marks.some(([key, id]) => key === entry.key && id === impl.id))
        return impl;
      const { notBuiltReason: _reason, ...rest } = impl;
      return {
        ...rest,
        built: true as const,
        settings: rest.settings ?? [],
        auth: 'none' as const,
      };
    });
  return copy;
}

type Gate = 'G0' | 'G1' | 'G2' | 'G3' | 'G4';
const GATE_KEY: Record<Gate, string> = {
  G0: 'G0_transferAndToolingApproved',
  G1: 'G1_employerSchemaMetadata',
  G2: 'G2_internalReferenceData',
  G3: 'G3_realDocumentsAndFinancials',
  G4: 'G4_clientLpAndEmailData',
};

/** The record of a made-up installation, `example-pilot`, with the gates given open and an approval for each. */
function pilot(open: Gate[], syntheticOnly: boolean): ClearanceRecord {
  const record: Record<string, unknown> = {
    syntheticOnly,
    G0_transferAndToolingApproved: false,
    G1_employerSchemaMetadata: false,
    G2_internalReferenceData: false,
    G3_realDocumentsAndFinancials: false,
    G4_clientLpAndEmailData: false,
    G5_productionGoLive: false,
    approvals: open.map((gate) => ({
      gate,
      approvedBy: 'Example Approver',
      approvedOn: '2026-01-15',
    })),
  };
  for (const gate of open) record[GATE_KEY[gate]] = true;
  const file = dataClearance.parse({
    ...(readJson('data_clearance.json') as object),
    installations: { 'example-pilot': record },
  });
  return clearanceFor(file, 'example-pilot');
}

const topLevel = (): ClearanceRecord =>
  clearanceFor(dataClearance.parse(readJson('data_clearance.json')), undefined);

const ENTRA_SETTINGS = {
  PB_ENTRA_TENANT_ID: 'x',
  PB_ENTRA_AUDIENCE: 'x',
  PB_ENTRA_SCOPE: 'x',
  PB_ENTRA_SPA_CLIENT_ID: 'x',
};
const REAL_SIGN_IN = { mockIdentity: 'false', chosen: { PB_CONNECTION_SIGN_IN: 'entra' } };

function refusalsOf(change: Partial<SelectionInput>): string[] {
  return selectConnections({
    registry: withBuilt(['documents', 'mounted_folder'], ['sign_in', 'entra']),
    nodeEnv: 'test',
    mockIdentity: 'true',
    chosen: {},
    env: { ...ENTRA_SETTINGS, PB_DOCUMENT_ROOT: '/mnt/example' },
    clearance: topLevel(),
    prototypeFieldKey: false,
    given: {},
    ...change,
  }).refusals;
}

/** What only the test's own real implementations cause: this build has nothing that makes them. */
const NO_FACTORY = {
  documents:
    'Document store (Mounted file share) is marked built, and this build has nothing that makes it.',
  signIn:
    'Sign-in (Microsoft work accounts) is marked built, and this build has nothing that makes it.',
};

describe('the clearance file, read at start', () => {
  it('parses as committed, names no installation and opens no gate', () => {
    const record = topLevel();
    expect(record).toEqual({
      installation: null,
      syntheticOnly: true,
      gates: { G0: false, G1: false, G2: false, G3: false, G4: false },
      goLive: false,
      approvals: [],
    });
  });

  it('gives an installation the file does not name the top-level record', async () => {
    const scratch = mkdtempSync(join(tmpdir(), 'pb-clearance-'));
    onTestFinished(() => rmSync(scratch, { recursive: true, force: true }));
    const db = await createTestDb();
    onTestFinished(() => db.close());
    const runtime = await buildRuntime(
      loadConfig({
        NODE_ENV: 'test',
        PB_LOG_LEVEL: 'silent',
        PB_CONFIG_DIR: CONFIG_DIR,
        PB_INSTALLATION: 'example-unnamed',
        PB_DOCUMENT_ROOT: join(scratch, 'documents'),
        PB_ACCOUNTING_ROOT: join(scratch, 'accounting'),
        PB_DROP_ROOT: join(scratch, 'drops'),
        PB_MAIL_ROOT: join(scratch, 'mail'),
      }),
      { db, logger: createLogger('silent'), mockUsers: [], env: {} },
    );
    expect(runtime.clearance).toEqual(topLevel());
  });

  it('refuses a start with no clearance file, or one that opens a gate with no approval, naming the file', async () => {
    const db = await createTestDb();
    onTestFinished(() => db.close());
    const missing = await startOverConfig(db, (dir) => rmSync(join(dir, 'data_clearance.json')));
    expect(String(missing)).toContain('config file is missing: data_clearance.json');
    const unapproved = await startOverConfig(db, (dir) => {
      const file = join(dir, 'data_clearance.json');
      const content = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
      content.installations = {
        'example-pilot': { ...pilotRecordWithout(), G3_realDocumentsAndFinancials: true },
      };
      writeFileSync(file, JSON.stringify(content));
    });
    expect(String(unapproved)).toContain('config file is not valid (data_clearance.json)');
    expect(String(unapproved)).toContain(
      'example-pilot: gate G3 is open with no approval on record',
    );
  });

  it("takes an installation name only in the file's own shape, refusing any other in words without echoing it", async () => {
    expect(loadConfig({ PB_INSTALLATION: 'example-pilot' }).PB_INSTALLATION).toBe('example-pilot');
    const db = await createTestDb();
    onTestFinished(() => db.close());
    const refusal = await startOverConfig(db, () => undefined, createLogger('silent'), {
      PB_INSTALLATION: '../other',
    });
    expect(refusal).toBeInstanceOf(StartRefusedError);
    expect((refusal as StartRefusedError).offenders).toEqual([
      'PB_INSTALLATION is not shaped as the name of an installation (lower-case letters, digits and hyphens), so which installation this is cannot be read.',
    ]);
    expect(String(refusal)).not.toContain('other');
  });
});

describe('the S6 refusals, each naming the connection and the gate in words', () => {
  it('a real implementation while G0 is closed', () => {
    expect(refusalsOf({ chosen: { PB_CONNECTION_DOCUMENTS: 'mounted_folder' } })).toEqual([
      NO_FACTORY.documents,
      'Document store (Mounted file share) is real, and gate G0 (the approval of the stack and its tools by IT and information security) is closed for this installation, which the clearance file does not name.',
      'Document store (Mounted file share) is real while sign-in is the stand-in list of made-up people: real data needs real sign-in.',
    ]);
  });

  it('G0 closed refuses every real implementation, sign-in too, even where the installation is synthetic only', () => {
    expect(
      refusalsOf({
        ...REAL_SIGN_IN,
        chosen: { ...REAL_SIGN_IN.chosen, PB_CONNECTION_DOCUMENTS: 'mounted_folder' },
        clearance: pilot(['G3'], true),
      }),
    ).toEqual([
      NO_FACTORY.signIn,
      NO_FACTORY.documents,
      'Sign-in (Microsoft work accounts) is real, and gate G0 (the approval of the stack and its tools by IT and information security) is closed for the installation example-pilot.',
      'Document store (Mounted file share) is real, and gate G0 (the approval of the stack and its tools by IT and information security) is closed for the installation example-pilot.',
    ]);
  });

  it('a real implementation whose own gate is closed, where the installation is not synthetic only', () => {
    expect(
      refusalsOf({
        ...REAL_SIGN_IN,
        chosen: { ...REAL_SIGN_IN.chosen, PB_CONNECTION_DOCUMENTS: 'mounted_folder' },
        clearance: pilot(['G0'], false),
      }),
    ).toEqual([
      NO_FACTORY.signIn,
      NO_FACTORY.documents,
      'Document store (Mounted file share) needs gate G3 (real documents and financials), which is closed for the installation example-pilot, and the installation is not marked synthetic only.',
    ]);
  });

  it('allows that same installation when it is marked synthetic only, and when the gate is open', () => {
    const chosen = { ...REAL_SIGN_IN.chosen, PB_CONNECTION_DOCUMENTS: 'mounted_folder' };
    for (const clearance of [pilot(['G0'], true), pilot(['G0', 'G3'], false)])
      expect(refusalsOf({ ...REAL_SIGN_IN, chosen, clearance })).toEqual([
        NO_FACTORY.signIn,
        NO_FACTORY.documents,
      ]);
  });

  it('a real data connection behind the stand-in sign-in, whatever the gates say', () => {
    expect(
      refusalsOf({
        chosen: { PB_CONNECTION_DOCUMENTS: 'mounted_folder' },
        clearance: pilot(['G0', 'G3'], false),
      }),
    ).toEqual([
      NO_FACTORY.documents,
      'Document store (Mounted file share) is real while sign-in is the stand-in list of made-up people: real data needs real sign-in.',
    ]);
  });

  it("a real implementation with the prototype's field key, anywhere but in tests", () => {
    const change = {
      ...REAL_SIGN_IN,
      clearance: pilot(['G0'], true),
      prototypeFieldKey: true,
    };
    const line =
      "Sign-in (Microsoft work accounts) is real while the key that protects bank details is the prototype's published key: PB_FIELD_KEY_HEX must hold the installation's own.";
    expect(refusalsOf({ ...change, nodeEnv: 'development' })).toEqual([NO_FACTORY.signIn, line]);
    expect(refusalsOf({ ...change, nodeEnv: 'test' })).toEqual([NO_FACTORY.signIn]);
    expect(refusalsOf({ ...change, nodeEnv: 'development', prototypeFieldKey: false })).toEqual([
      NO_FACTORY.signIn,
    ]);
  });

  it('leaves a run with nothing real alone, with every gate closed and the prototype key', () => {
    expect(
      refusalsOf({ nodeEnv: 'development', prototypeFieldKey: true, registry: committed() }),
    ).toEqual([]);
    expect(refusalsOf({ chosen: { PB_CONNECTION_DOCUMENTS: 'none' } })).toEqual([]);
  });

  it('is raised by a start, after the S5 refusals, as one StartRefusedError', async () => {
    const db = await createTestDb();
    onTestFinished(() => db.close());
    const refusal = await startOverConfig(
      db,
      (dir) =>
        writeFileSync(
          join(dir, 'connections.json'),
          JSON.stringify(withBuilt(['documents', 'mounted_folder'])),
        ),
      createLogger('silent'),
      { PB_CONNECTION_DOCUMENTS: 'mounted_folder', PB_DOCUMENT_ROOT: '/mnt/example' },
    );
    expect(refusal).toBeInstanceOf(StartRefusedError);
    expect((refusal as StartRefusedError).offenders).toEqual([
      NO_FACTORY.documents,
      'Document store (Mounted file share) is real, and gate G0 (the approval of the stack and its tools by IT and information security) is closed for this installation, which the clearance file does not name.',
      'Document store (Mounted file share) is real while sign-in is the stand-in list of made-up people: real data needs real sign-in.',
    ]);
  });
});

describe("the prototype's field key", () => {
  it('is the key in use when none is set, or when the published one is set', () => {
    expect(isPrototypeFieldKey({})).toBe(true);
    expect(isPrototypeFieldKey({ PB_FIELD_KEY_HEX: '' })).toBe(true);
    expect(
      isPrototypeFieldKey({ PB_FIELD_KEY_HEX: Buffer.from(DEV_FIELD_KEY).toString('hex') }),
    ).toBe(true);
    expect(isPrototypeFieldKey({ PB_FIELD_KEY_HEX: 'ab'.repeat(32) })).toBe(false);
    // A malformed key is not the prototype's: the cipher refuses it on its own terms.
    expect(isPrototypeFieldKey({ PB_FIELD_KEY_HEX: 'not-hex' })).toBe(false);
  });
});

/** A made-up installation's record with every gate closed and no approval. */
function pilotRecordWithout(): Record<string, unknown> {
  return {
    syntheticOnly: true,
    G0_transferAndToolingApproved: false,
    G1_employerSchemaMetadata: false,
    G2_internalReferenceData: false,
    G3_realDocumentsAndFinancials: false,
    G4_clientLpAndEmailData: false,
    G5_productionGoLive: false,
    approvals: [],
  };
}
