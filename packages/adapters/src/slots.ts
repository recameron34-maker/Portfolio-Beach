import type { Adapter, DocumentStore, IdentityProvider } from './types.js';

/*
 * The methods of each slot's interface, by name, each marked as a read or a write (decision
 * 0028, D6). One list per slot: the absent implementation of a slot is built from its list
 * (absent.ts), and the guard of slice S8 runs each listed method through the slot's kill switch,
 * retrying reads and never writes. `info` and `healthCheck` belong to every adapter and are not
 * listed. The type `SlotMethods` makes a list hold exactly its interface's methods: a list that
 * forgets one, or names one the interface does not have, does not compile (slots.test.ts).
 *
 * Slice S5 writes the lists of the two slots the registry composes (sign-in and the document
 * store); slice S20 writes the other seven when the registry composes them.
 */

/** Whether a call reads from the other system or changes something there. */
export type MethodKind = 'read' | 'write';

/** The names of a slot interface's own methods: everything but what every adapter has. */
export type MethodNames<T extends Adapter> = Exclude<keyof T, keyof Adapter>;

/** A slot's list: every one of its methods, each marked read or write, and nothing else. */
export type SlotMethods<T extends Adapter> = Readonly<Record<MethodNames<T>, MethodKind>>;

/**
 * Sign-in. `authenticate` only reads a credential the caller already holds. Sign-in is never
 * absent (a slot of the registry that cannot be `none`), so this list serves the guard alone.
 */
export const IDENTITY_METHODS = {
  authenticate: 'read',
} as const satisfies SlotMethods<IdentityProvider>;

/** The document store: listing and reading are reads; putting a file is a write. */
export const DOCUMENT_STORE_METHODS = {
  list: 'read',
  read: 'read',
  put: 'write',
} as const satisfies SlotMethods<DocumentStore>;
