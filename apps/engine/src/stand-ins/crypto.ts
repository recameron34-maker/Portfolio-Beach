/*
 * Node's crypto, with what the API and Nest use of it: a hash, ids and random bytes. Nothing is
 * sealed here: bank details are not kept in this portal (decision 0041, D11).
 */
import { sha256 } from '@noble/hashes/sha2.js';
import { PageBuffer } from './buffer.js';
import type { TextEncoding } from './buffer.js';
import { refuse } from './refuse.js';

export interface Hash {
  update(data: string | Uint8Array, encoding?: TextEncoding): Hash;
  digest(): PageBuffer;
  digest(encoding: 'hex' | 'base64' | 'base64url'): string;
}

/** The browser's own hashes answer later, and the API asks for one on the spot. */
export function createHash(name: string): Hash {
  if (name !== 'sha256') throw new Error(`Only sha256 is available inside the page, not ${name}.`);
  const hash = sha256.create();
  function digest(): PageBuffer;
  function digest(encoding: 'hex' | 'base64' | 'base64url'): string;
  function digest(encoding?: 'hex' | 'base64' | 'base64url'): PageBuffer | string {
    const bytes = PageBuffer.from(hash.digest());
    return encoding === undefined ? bytes : bytes.toString(encoding);
  }
  const made: Hash = {
    update(data, encoding) {
      hash.update(typeof data === 'string' ? PageBuffer.from(data, encoding) : data);
      return made;
    },
    digest,
  };
  return made;
}

export const randomUUID = (): string => globalThis.crypto.randomUUID();

export const randomBytes = (length: number): PageBuffer =>
  globalThis.crypto.getRandomValues(new PageBuffer(length));

/** Reads both to the end whatever it finds, so the time taken says nothing of where they differ. */
export function timingSafeEqual(first: Uint8Array, second: Uint8Array): boolean {
  if (first.length !== second.length)
    throw new RangeError('Only bytes of the same length can be compared.');
  let difference = 0;
  for (let i = 0; i < first.length; i += 1) difference |= (first[i] ?? 0) ^ (second[i] ?? 0);
  return difference === 0;
}

export const createCipheriv = refuse('Sealing with a key');
export const createDecipheriv = refuse('Opening what was sealed with a key');
export const createHmac = refuse('Signing with a key');
