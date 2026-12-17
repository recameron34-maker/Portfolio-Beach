import { DOCUMENT_STORE_METHODS, guard } from '@pb/adapters';
import type { AdapterErrorCode, AdapterSet, Clock, KillSwitchReader } from '@pb/adapters';
import type { AdapterSlot, ConnectionEntry, ConnectionsConfig } from '@pb/contracts';
import type { Selection } from './selection.js';

/*
 * The guard on each connection the registry composes (decision 0028, D6; specification section
 * 4.6): its switch, timeout, retries and breaker from the registry, on every call. Slice S8
 * guards the document store; sign-in is guarded in slice S10 (in the same slice that stops the
 * page from closing it), and the other seven slots in slice S21. Whatever fills the slot is
 * wrapped, an adapter a test gives included; the unwrapped set stays on Runtime.raw.
 */

/** The registry entry that fills a slot, with the switch the guard reads. */
function entryOf(
  registry: ConnectionsConfig,
  selection: Selection,
  slot: AdapterSlot,
): ConnectionEntry & { killSwitch: string } {
  const key = selection.slots[slot].key;
  const entry = registry.connections.find((e) => e.key === key);
  // The registry contract gives every entry with a slot a switch, and selection names the entry
  // of each slot it composes, so either missing is a programming error.
  if (entry === undefined || entry.killSwitch === null)
    throw new Error(`no connection with a switch fills the slot ${slot}`);
  return { ...entry, killSwitch: entry.killSwitch };
}

/** The set the application uses: `raw` with each guarded slot wrapped in its connection's guard. */
export function guardConnections(
  raw: AdapterSet,
  registry: ConnectionsConfig,
  selection: Selection,
  reader: KillSwitchReader,
  clock: Clock,
  /** Told of each refusal, by the connection's key, for the counted connection.call_refused. */
  onRefused?: (connection: string, code: AdapterErrorCode) => void,
): AdapterSet {
  const documents = entryOf(registry, selection, 'documents');
  return {
    ...raw,
    documents: guard(raw.documents, {
      switchKey: documents.killSwitch,
      reader,
      resilience: documents.resilience ?? registry.settings.defaultResilience,
      methods: DOCUMENT_STORE_METHODS,
      connection: documents.name,
      clock,
      ...(onRefused === undefined
        ? {}
        : { onRefused: (code: AdapterErrorCode) => onRefused(documents.key, code) }),
    }),
  };
}
