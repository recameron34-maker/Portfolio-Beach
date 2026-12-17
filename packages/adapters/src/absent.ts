import { AdapterError } from './resilience.js';
import { DOCUMENT_STORE_METHODS } from './slots.js';
import type { SlotMethods } from './slots.js';
import type { Adapter, AdapterInfo, DocumentStore, HealthStatus } from './types.js';

/*
 * Nothing connected (decision 0028, D3). An absent adapter holds no data and answers nothing:
 * every method of its slot fails with `not_connected`, and its check says it was skipped. It is
 * not a stand-in, so the production guard allows it, and a missing connection leaves a value
 * missing rather than borrowing a made-up one (CLAUDE.md rules 10 and 13). Each absent adapter
 * is built from its slot's list (slots.ts) by one helper, so no method can be forgotten.
 */

/** What an absent adapter's check answers: not passed, and why in words with no path or address. */
const NOT_CONNECTED: HealthStatus = { ok: false, detail: 'skipped, not connected' };

/**
 * An adapter of a slot with nothing connected: `info` names it, kind `absent`, and every method
 * in the slot's list answers a rejected promise with `not_connected`. The list is the slot's
 * own, checked against its interface, so the result is the interface and nothing more.
 */
export function absentAdapter<T extends Adapter>(
  methods: SlotMethods<T>,
  info: { name: string; killSwitch: string },
): T {
  const adapterInfo: AdapterInfo = { name: info.name, kind: 'absent', killSwitch: info.killSwitch };
  const adapter: Record<string, unknown> = {
    info: adapterInfo,
    healthCheck: () => Promise.resolve({ ...NOT_CONNECTED }),
  };
  for (const method of Object.keys(methods))
    adapter[method] = () =>
      Promise.reject(
        new AdapterError(`${info.name}: nothing is connected`, 'not_connected', info.name),
      );
  // The object holds `info`, `healthCheck` and exactly the methods of the slot's list, which the
  // type SlotMethods<T> holds to T's own methods; TypeScript cannot see that through the loop.
  return adapter as unknown as T;
}

/** The document store with nothing connected: `documents.none`. */
export function absentDocumentStore(): DocumentStore {
  return absentAdapter<DocumentStore>(DOCUMENT_STORE_METHODS, {
    name: 'documents.none',
    killSwitch: 'adapter.documents',
  });
}
