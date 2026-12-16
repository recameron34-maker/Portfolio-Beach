import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pino from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Principal } from '@pb/adapters';
import { loadSyntheticDataset } from '@pb/db';
import type { DbHandle, SyntheticDataset } from '@pb/db';
import { createTestDb } from '@pb/db/testing';
import { generateDataset } from '@pb/synthetic';
import { loadClientReports, loadDefinitions, loadReportTemplates } from '../composition.js';
import { DbService } from '../db/db.service.js';
import { VehiclesService } from '../vehicles/vehicles.service.js';
import { startOverConfig } from './config-copy.js';

/*
 * config/client_reports.json at start (docs/04 M14, decision 0031 D24; S25 decision 7; rule 9):
 * which files a client's package becomes, read against its contract and against the templates
 * of config/report_templates.json by the one parser the static preview's build runs too. A spec
 * the templates cannot give stops the API before anything is served, naming the code and its
 * place, and a client by its place in the file, never by its name.
 */

interface Shipped {
  default: Record<string, string[]>;
  clients: Record<string, Record<string, string[]>>;
}
const CLIENT = 'Client Gamma Insurance';
const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

describe('the client report specs at start', () => {
  let db: DbHandle;
  beforeAll(async () => {
    db = await createTestDb();
  });
  afterAll(async () => {
    await db.close();
  });

  /** Starts the API over the shipped config with its client report specs changed. */
  const startWith = (change: (spec: Shipped) => void): Promise<unknown> =>
    startOverConfig(db, (dir) => {
      const path = join(dir, 'client_reports.json');
      const spec = JSON.parse(readFileSync(path, 'utf8')) as Shipped;
      change(spec);
      writeFileSync(path, JSON.stringify(spec));
    });

  it('starts with the shipped file', async () => {
    expect(await startWith(() => undefined)).toBeNull();
  });

  it('a spec naming a template that does not exist stops the API at start', async () => {
    const typo = await startWith((spec) => {
      spec.default.gross![2] = 'client_summary_dek';
    });
    expect(messageOf(typo)).toBe(
      'config file is not valid (client_reports.json): default.gross.2: "client_summary_dek" names no template of a package',
    );
    // A template no version of which serves the basis it is listed under, for a client.
    const net = await startWith((spec) => {
      spec.clients[CLIENT]!.net = ['client_summary_deck'];
    });
    expect(messageOf(net)).toBe(
      'config file is not valid (client_reports.json): clients.0.net.0: no version of "client_summary_deck" serves a net package',
    );
    expect(messageOf(net)).not.toContain(CLIENT);
    // No file is no spec: nothing in code stands in for one.
    const missing = await startOverConfig(db, (dir) => rmSync(join(dir, 'client_reports.json')));
    expect(messageOf(missing)).toBe('config file is missing: client_reports.json');
  });
});

describe('a client report spec that names no client on record', () => {
  // The system actor that starts the API reads no client (SEC-5.2), so the names are checked
  // where a reader entitled to every client reads them all: the clients' read (GET /clients).
  const CONFIG = fileURLToPath(new URL('../../../../config/', import.meta.url));
  let db: DbHandle;
  let dataset: SyntheticDataset;
  beforeAll(async () => {
    db = await createTestDb();
    dataset = generateDataset({ profile: 'small', seed: 42 });
    await loadSyntheticDataset(db, dataset);
  });
  afterAll(async () => {
    await db.close();
  });

  const principalOf = (externalId: string): Principal => {
    const user = dataset.users.find((u) => u.externalId === externalId)!;
    return {
      userId: user.id,
      externalId: user.externalId,
      displayName: user.displayName,
      roles: [...user.roles],
      clientIds: [...user.clientIds],
    };
  };

  it('is reported once, at error level and by its place, when a reader entitled to every client reads them', async () => {
    const lines: string[] = [];
    const logger = pino({ level: 'info' }, { write: (line: string) => void lines.push(line) });
    const shipped = loadClientReports(CONFIG, loadReportTemplates(CONFIG));
    // A typo in the client's name: the client it was meant for would get the default files.
    const typo = { ...shipped, clients: { 'Client Gama Insurance': shipped.clients[CLIENT]! } };
    const service = new VehiclesService(new DbService(db), loadDefinitions(CONFIG), typo, logger);
    // Investor relations read only their own clients, so their read proves nothing of the others.
    const own = await service.clients(principalOf('ir.one'), 'req-spec-0', dataset.asOf);
    expect(own.items.length).toBeGreaterThan(0);
    expect(lines).toEqual([]);
    const ops = principalOf('ops.one');
    const first = await service.clients(ops, 'req-spec-1', dataset.asOf);
    await service.clients(ops, 'req-spec-2', dataset.asOf);
    expect(first.items.map((c) => c.name)).toContain(CLIENT);
    expect(lines.map((line) => JSON.parse(line) as Record<string, unknown>)).toEqual([
      expect.objectContaining({ level: 50, file: 'client_reports.json', path: 'clients.0' }),
    ]);
    expect(lines.join('\n')).not.toContain('Gama');
    // The shipped file names only clients on record: nothing is said.
    const quiet: string[] = [];
    const sound = new VehiclesService(
      new DbService(db),
      loadDefinitions(CONFIG),
      shipped,
      pino({ level: 'info' }, { write: (line: string) => void quiet.push(line) }),
    );
    await sound.clients(ops, 'req-spec-3', dataset.asOf);
    expect(quiet).toEqual([]);
  });
});
