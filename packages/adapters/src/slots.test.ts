import { describe, expect, expectTypeOf, it } from 'vitest';
import { absentAdapter, absentDocumentStore } from './absent.js';
import { FixedClock } from './clock.js';
import { LocalFolderDocumentStore, MockIdentityProvider } from './mocks.js';
import { adaptersOf, assertProductionSafe } from './registry.js';
import type { AdapterSet } from './registry.js';
import { AdapterError } from './resilience.js';
import { DOCUMENT_STORE_METHODS, IDENTITY_METHODS } from './slots.js';
import type { MethodNames, SlotMethods } from './slots.js';
import type { DocumentStore, IdentityProvider } from './types.js';

describe("the slots' lists of methods (decision 0028, D6)", () => {
  it('hold exactly the methods of their interfaces, no more and no fewer', () => {
    expectTypeOf<keyof typeof IDENTITY_METHODS>().toEqualTypeOf<MethodNames<IdentityProvider>>();
    expectTypeOf<keyof typeof DOCUMENT_STORE_METHODS>().toEqualTypeOf<MethodNames<DocumentStore>>();
    expect(DOCUMENT_STORE_METHODS).toEqual({ list: 'read', read: 'read', put: 'write' });
    expect(IDENTITY_METHODS).toEqual({ authenticate: 'read' });
  });

  it('do not compile when a method is forgotten or one is named that the interface lacks', () => {
    // @ts-expect-error `put` is forgotten.
    const forgotten: SlotMethods<DocumentStore> = { list: 'read', read: 'read' };
    const extra: SlotMethods<DocumentStore> = {
      list: 'read',
      read: 'read',
      put: 'write',
      // @ts-expect-error `remove` is not a method of the document store.
      remove: 'write',
    };
    // @ts-expect-error a method is a read or a write, nothing else.
    const unmarked: SlotMethods<DocumentStore> = { list: 'read', read: 'read', put: 'maybe' };
    expect([forgotten, extra, unmarked]).toHaveLength(3);
  });
});

describe('nothing connected (decision 0028, D3)', () => {
  it('fails every method of the document store with not_connected, and reaches nothing', async () => {
    const store = absentDocumentStore();
    expect(store.info).toEqual({
      name: 'documents.none',
      kind: 'absent',
      killSwitch: 'adapter.documents',
    });
    const calls: Record<keyof typeof DOCUMENT_STORE_METHODS, () => Promise<unknown>> = {
      list: () => store.list('inbox'),
      read: () => store.read('any'),
      put: () => store.put('inbox', 'a.pdf', new Uint8Array([1])),
    };
    for (const [method, call] of Object.entries(calls)) {
      const failure = await call().then(
        () => null,
        (error: unknown) => error,
      );
      expect(failure, method).toBeInstanceOf(AdapterError);
      expect((failure as AdapterError).code, method).toBe('not_connected');
      expect((failure as AdapterError).adapter, method).toBe('documents.none');
    }
  });

  it('builds one method for each name of the list, and only those', () => {
    const adapter = absentAdapter<DocumentStore>(DOCUMENT_STORE_METHODS, {
      name: 'documents.none',
      killSwitch: 'adapter.documents',
    });
    expect(Object.keys(adapter).sort()).toEqual(['healthCheck', 'info', 'list', 'put', 'read']);
  });

  it('says in its check that it was skipped, with nothing that names a place', async () => {
    expect(await absentDocumentStore().healthCheck()).toEqual({
      ok: false,
      detail: 'skipped, not connected',
    });
  });

  it('is allowed by the production guard, where the stand-in is refused', () => {
    const set = {
      clock: new FixedClock('2026-01-01T00:00:00Z'),
      identity: {
        info: realInfo('identity.test'),
        healthCheck: () => Promise.resolve({ ok: true }),
      },
      documents: absentDocumentStore(),
    } as unknown as AdapterSet;
    expect(() => assertProductionSafe(set, { NODE_ENV: 'production' })).not.toThrow();
    const withStandIn = { ...set, documents: new LocalFolderDocumentStore('.') } as AdapterSet;
    expect(() => assertProductionSafe(withStandIn, { NODE_ENV: 'production' })).toThrow(
      /documents\.local_folder/,
    );
  });
});

describe('the adapters of a set are worked out from the set', () => {
  it('lists every adapter in the order the set holds them, and never the clock', () => {
    const identity = new MockIdentityProvider([]);
    const documents = absentDocumentStore();
    const set = { clock: new FixedClock('2026-01-01T00:00:00Z'), identity, documents };
    expect(adaptersOf(set as unknown as AdapterSet)).toEqual([identity, documents]);
  });
});

function realInfo(name: string): { name: string; kind: 'real'; killSwitch: string } {
  return { name, kind: 'real', killSwitch: 'adapter.identity' };
}
