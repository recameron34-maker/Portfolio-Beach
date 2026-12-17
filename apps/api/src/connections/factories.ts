import { absentDocumentStore } from '@pb/adapters';
import type { AdapterSet } from '@pb/adapters';
import type { AdapterSlot } from '@pb/contracts';

/*
 * What this build can put in each slot of the adapter set (decision 0028, D2, D3, D5). The
 * registry (config/connections.json) says which implementations a connection has and which one
 * an installation uses; this file says which of them the build can make, and how. Stand-ins are
 * made behind the one door (factories.mock.ts) and are only named here, so that a start in
 * production can name every stand-in it refuses before the door is ever loaded (D5). Real
 * implementations join this file as they are built: `mounted_folder` in slice S17, `entra` in
 * S15. Until slice S20 the registry composes sign-in and the document store only, and the other
 * seven slots are always their stand-ins.
 */

/** A stand-in: its implementation's name in the registry and the name its adapter reports. */
export interface StandInName {
  readonly id: string;
  readonly name: string;
}

/**
 * The stand-in of each slot. The name is the one the stand-in reports in `info.name`; a test
 * builds the default set and holds the two equal (test/connections-start.test.ts), so they cannot drift.
 */
export const STAND_INS: Readonly<Record<AdapterSlot, StandInName>> = {
  identity: { id: 'mock_picker', name: 'identity.mock' },
  documents: { id: 'stand_in', name: 'documents.local_folder' },
  mail: { id: 'stand_in', name: 'mail.fixtures' },
  accounting: { id: 'stand_in', name: 'accounting.local_folder' },
  weeklyDrop: { id: 'stand_in', name: 'drop.local_folder.weekly' },
  opsDrop: { id: 'stand_in', name: 'drop.local_folder.ops_drop' },
  lookThrough: { id: 'stand_in', name: 'lookthrough.local_folder' },
  ai: { id: 'stand_in', name: 'ai.mock' },
  benchmarks: { id: 'stand_in', name: 'benchmarks.synthetic' },
};

/** Makes one adapter of a slot. It reads nothing but what it is given, and touches no folder. */
export type Factory<S extends AdapterSlot> = () => AdapterSet[S];

/** The implementations other than stand-ins this build can make, by slot and by name. */
export const FACTORIES: { readonly [S in AdapterSlot]?: Readonly<Record<string, Factory<S>>> } = {
  documents: { none: absentDocumentStore },
};

/** The factory of an implementation that is not a stand-in, or undefined when this build has none. */
export function factoryOf<S extends AdapterSlot>(
  slot: S,
  implementation: string,
): Factory<S> | undefined {
  const forSlot = FACTORIES[slot];
  return forSlot !== undefined && Object.hasOwn(forSlot, implementation)
    ? forSlot[implementation]
    : undefined;
}
