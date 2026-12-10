import { describe, expect, it } from 'vitest';
import { clientReports, clientReportsOffRecord } from '@pb/contracts';
import clientReportsJson from '../../../config/client_reports.json' with { type: 'json' };
import { generateDataset } from './generate.js';
import { PROFILES } from './profiles.js';

/*
 * config/client_reports.json against the clients the prototype is seeded with (decision 0031
 * D24, S25 decision 7): a client is keyed by its name as the record holds it, and a key that
 * names no client would give the client it was meant for the default files with nothing said.
 * Every key must be a client the generator makes, in every profile, so a typo fails here.
 */

const spec = clientReports.parse(clientReportsJson);

describe('config/client_reports.json keys clients the seeded record holds', () => {
  it.each(Object.keys(PROFILES))('every client it names is one the %s profile makes', (profile) => {
    const dataset = generateDataset({ profile, seed: 42 });
    expect(Object.keys(spec.clients).length).toBeGreaterThan(0);
    expect(clientReportsOffRecord(spec, new Set(dataset.clients.map((c) => c.name)))).toEqual([]);
  });
});
