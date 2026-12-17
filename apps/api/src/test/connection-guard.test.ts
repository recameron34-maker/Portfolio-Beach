import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { absentDocumentStore, unguarded } from '@pb/adapters';
import type { DocumentStore } from '@pb/adapters';
import { latestQuarterEndOnOrBefore } from '@pb/calc';
import {
  CONNECTION_ROUTES,
  documentPage,
  extractionBatch,
  extractionRunPage,
  problemDetails,
} from '@pb/contracts';
import type { ConnectionRoute } from '@pb/contracts';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * The guard on the document store (decision 0028, D6; specification section 4.5, slice S8):
 * every route of CONNECTION_ROUTES answers 409 kill-switch while the connection is switched off,
 * 409 not-connected while nothing is connected, and 503 connection-unavailable with Retry-After
 * while the other system is not answering, and the store is not reached while it is off. In the
 * ordinary run the guard changes nothing: the inbox is indexed and a batch is extracted.
 */

const PROBLEM = 'https://portfolio-beach.example/problems/';
const QF = 'doc_type.quarterly_financials';
const SWITCHED_OFF = 'The Document store connection is switched off.';
const NOTHING_CONNECTED = 'The Document store connection has nothing connected.';
const NOT_ANSWERING = 'The Document store connection is not answering. Try again shortly.';

describe('the guard on the document store (decision 0028, D6)', () => {
  let h: Harness;
  let documentId: string;
  let runId: string;

  beforeAll(async () => {
    h = await startHarness({ enableFlags: ['ai.extraction'] });
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await h.close();
  });

  const raw = (): DocumentStore => h.runtime.raw.documents;
  const setSwitch = (enabled: boolean) =>
    h
      .http()
      .patch('/api/v1/flags/adapter.documents')
      .set('authorization', h.as('platform_admin'))
      .send({ enabled, reason: 'connection guard test' })
      .expect(200);
  /** Calls a route of the table as operations, with the ids this run made filled in. */
  const call = (route: ConnectionRoute) => {
    const path = route.path.replace('{id}', route.path.includes('/runs/') ? runId : documentId);
    const req = route.method === 'POST' ? h.http().post(path) : h.http().get(path);
    return req.set('authorization', h.as('operations')).set('x-request-id', 'req-guard');
  };

  it('composes the store guarded, and keeps the unwrapped store on Runtime.raw', () => {
    expect(unguarded(h.runtime.adapters.documents)).toBe(raw());
    expect(unguarded(raw())).toBeUndefined();
    expect(h.runtime.adapters.documents.info).toEqual(raw().info);
  });

  it('indexes the inbox and extracts a batch through the guard as before', async () => {
    await h
      .http()
      .post('/api/v1/documents/index')
      .set('authorization', h.as('operations'))
      .expect(200);
    const docs = documentPage.parse(
      (
        await h
          .http()
          .get('/api/v1/documents?limit=200')
          .set('authorization', h.as('operations'))
          .expect(200)
      ).body,
    ).items;
    expect(docs.length).toBeGreaterThan(0);
    const batch = extractionBatch.parse(
      (
        await h
          .http()
          .post('/api/v1/extraction/batches')
          .set('authorization', h.as('operations'))
          .send({ periodEnd: latestQuarterEndOnOrBefore(h.dataset.asOf), docType: QF })
          .expect(201)
      ).body,
    );
    expect(batch.state).toBe('succeeded');
    const runs = extractionRunPage.parse(
      (
        await h
          .http()
          .get(`/api/v1/extraction/runs?limit=200&batchId=${batch.id}`)
          .set('authorization', h.as('operations'))
          .expect(200)
      ).body,
    ).items;
    expect(runs.length).toBeGreaterThan(0);
    runId = runs[0]!.id;
    documentId = runs[0]!.documentId;
    for (const route of CONNECTION_ROUTES) await call(route).expect(200);
  });

  it('answers 409 kill-switch on every route of the table while the switch is off, and never reaches the store', async () => {
    const list = vi.spyOn(raw(), 'list');
    const read = vi.spyOn(raw(), 'read');
    await setSwitch(false);
    try {
      for (const route of CONNECTION_ROUTES) {
        const res = await call(route).expect(409);
        const problem = problemDetails.parse(res.body);
        expect(problem.type, route.path).toBe(`${PROBLEM}kill-switch`);
        expect(problem.detail, route.path).toBe(SWITCHED_OFF);
      }
      expect(list).not.toHaveBeenCalled();
      expect(read).not.toHaveBeenCalled();
    } finally {
      await setSwitch(true);
      list.mockRestore();
      read.mockRestore();
    }
    for (const route of CONNECTION_ROUTES) await call(route).expect(200);
  });

  it('answers 409 not-connected on every route of the table while nothing is connected', async () => {
    const absent = absentDocumentStore();
    const list = vi.spyOn(raw(), 'list').mockImplementation((p) => absent.list(p));
    const read = vi.spyOn(raw(), 'read').mockImplementation((id) => absent.read(id));
    try {
      for (const route of CONNECTION_ROUTES) {
        const res = await call(route).expect(409);
        const problem = problemDetails.parse(res.body);
        expect(problem.type, route.path).toBe(`${PROBLEM}not-connected`);
        expect(problem.detail, route.path).toBe(NOTHING_CONNECTED);
      }
    } finally {
      list.mockRestore();
      read.mockRestore();
    }
  });

  it('answers 503 with Retry-After on every route of the table while the store is not answering', async () => {
    const unreachable = (): Promise<never> =>
      Promise.reject(Object.assign(new Error('connection reset'), { code: 'ECONNRESET' }));
    const list = vi.spyOn(raw(), 'list').mockImplementation(unreachable);
    const read = vi.spyOn(raw(), 'read').mockImplementation(unreachable);
    try {
      for (const [i, route] of CONNECTION_ROUTES.entries()) {
        const res = await call(route).expect(503);
        const problem = problemDetails.parse(res.body);
        expect(problem.type, route.path).toBe(`${PROBLEM}connection-unavailable`);
        expect(problem.detail, route.path).toBe(NOT_ANSWERING);
        expect(res.headers['retry-after'], route.path).toBe('30');
        // The first route (the index) lists the inbox: a read, so it was asked three times (two
        // retries, as the registry says). By then the breaker counts three of its five failures;
        // the later routes open it, and an open breaker answers the same without asking.
        if (i === 0) expect(list).toHaveBeenCalledTimes(3);
      }
      expect(list.mock.calls.length + read.mock.calls.length).toBeLessThanOrEqual(
        3 * CONNECTION_ROUTES.length,
      );
    } finally {
      list.mockRestore();
      read.mockRestore();
    }
  });
});
