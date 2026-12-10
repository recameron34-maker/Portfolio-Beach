import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbHandle } from '@pb/db';
import { createTestDb } from '@pb/db/testing';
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
