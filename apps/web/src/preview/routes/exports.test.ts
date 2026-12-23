import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import definitions from '../../../../../config/definitions.json';
import { auditEvidence, everything, exportRecord } from '@pb/contracts';
import { everythingFixture } from '../../test/fixtures-everything.js';
import { createPreviewFetch } from '../shim.js';
import { AS_OF, FixtureBuilder, USERS, buildWorld, problemOf, send } from '../test-fixtures.js';
import { everythingPath } from './exports.js';

/** What the demo settles before a page hands a file over, by the API's own settings. */

const { fixtures } = buildWorld();
const NOW = '2025-06-30T12:00:00.000Z';
const asked: string[] = [];
const files: typeof fetch = (input) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  asked.push(url);
  return Promise.resolve(
    url === everythingPath('ops.one')
      ? new Response(JSON.stringify(everythingFixture()), { status: 200 })
      : new Response('', { status: 404 }),
  );
};
let f: typeof fetch;

beforeEach(() => {
  asked.length = 0;
  f = createPreviewFetch(fixtures, files, { env: { now: () => NOW } });
  window.__pbPreviewMisses = [];
});

describe('a file that is taken away in the demo', () => {
  it('says who takes it and when, to someone who reads the list', async () => {
    const taken = await send(f, 'ops.one', 'POST', '/api/v1/exports', {
      list: 'wires',
      filters: { counterparty: 'example' },
      rows: 4,
    });
    expect(taken.status).toBe(201);
    expect(exportRecord.parse(taken.json)).toEqual({
      at: NOW,
      by: USERS.ops.displayName,
      currency: definitions.book.currency,
      classification: definitions.exports.classification,
    });
    const refused = await send(f, 'viewer.one', 'POST', '/api/v1/exports', {
      list: 'wires',
      rows: 4,
    });
    expect(refused.status).toBe(403);
  });

  it('asks what a large one is for', async () => {
    const large = { list: 'positions', rows: definitions.exports.reasonAboveRows + 1 };
    const refused = await send(f, 'ops.one', 'POST', '/api/v1/exports', large);
    expect(problemOf(refused).code).toBe('reason-needed');
    const taken = await send(f, 'ops.one', 'POST', '/api/v1/exports', {
      ...large,
      reason: 'The yearly review',
    });
    expect(taken.status).toBe(201);
  });

  it('hands over the data file of the reader, of the one day it was recorded for', async () => {
    const path = '/api/v1/exports/everything';
    const taken = await send(f, 'ops.one', 'POST', path, {});
    expect(taken.status).toBe(201);
    const file = everything.parse(taken.json);
    expect(file.sheets).toEqual(everythingFixture().sheets);
    expect(file.made).toMatchObject({ at: NOW, by: USERS.ops.displayName });
    expect(asked).toEqual([everythingPath('ops.one')]);
    expect((await send(f, 'ops.one', 'POST', path, { asOf: AS_OF })).status).toBe(201);
    const other = await send(f, 'ops.one', 'POST', path, { asOf: '2024-12-31' });
    expect(problemOf(other)).toMatchObject({ code: 'not-recorded' });
    expect((await send(f, 'viewer.one', 'POST', path, {})).status).toBe(503);
  });

  it('gives the trail as evidence with the hash of its lines', async () => {
    const recorded = new FixtureBuilder(Object.values(USERS))
      .add('audit.one', '/api/v1/auth/me', {})
      .add(USERS.ops.externalId, '/api/v1/auth/me', {
        userId: USERS.ops.userId,
        externalId: USERS.ops.externalId,
        displayName: USERS.ops.displayName,
        roles: USERS.ops.roles,
        clientIds: [],
        mockIdentity: true,
      })
      .add(USERS.ops.externalId, '/api/v1/audit/events?limit=100', {
        items: [],
        nextCursor: null,
        previousCursor: null,
      })
      .build();
    f = createPreviewFetch(recorded, files);
    const taken = await send(f, 'ops.one', 'POST', '/api/v1/audit/evidence', { filters: {} });
    expect(taken.status).toBe(201);
    const { events, sha256 } = auditEvidence.parse(taken.json);
    expect(events).toEqual([]);
    expect(sha256).toBe(createHash('sha256').update('').digest('hex'));
  });
});
