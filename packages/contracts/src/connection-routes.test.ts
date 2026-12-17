import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CONNECTION_ROUTES } from './connection-routes.js';
import { connectionsConfig } from './connections.js';
import { ROUTES } from './routes.js';

/** The table of routes that call through a connection (slice S8): each is a route, of a connection with a switch. */
describe('CONNECTION_ROUTES', () => {
  const registry = connectionsConfig.parse(
    JSON.parse(
      readFileSync(new URL('../../../config/connections.json', import.meta.url), 'utf8'),
    ) as unknown,
  );

  it('names only routes of the route table, each once', () => {
    const keys = CONNECTION_ROUTES.map((r) => `${r.method} ${r.path}`);
    expect(new Set(keys).size).toBe(keys.length);
    const known = new Set(ROUTES.map((r) => `${r.method} ${r.path}`));
    for (const key of keys) expect(known.has(key), key).toBe(true);
  });

  it('names only connections of the registry that fill a slot and have a switch', () => {
    for (const route of CONNECTION_ROUTES) {
      const entry = registry.connections.find((e) => e.key === route.connection);
      expect(entry?.slot, route.path).not.toBeNull();
      expect(entry?.killSwitch, route.path).not.toBeNull();
    }
  });

  it('lists the routes of the document store', () => {
    expect(CONNECTION_ROUTES.map((r) => `${r.connection}: ${r.method} ${r.path}`)).toEqual([
      'documents: POST /api/v1/documents/index',
      'documents: GET /api/v1/documents/{id}/pages',
      'documents: GET /api/v1/extraction/runs/{id}',
    ]);
  });
});
