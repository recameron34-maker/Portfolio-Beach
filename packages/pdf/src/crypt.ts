/**
 * Opening a locked file (ISO 32000-1 section 7.6, and ISO 32000-2 for its 256-bit form). An
 * administrator often locks a statement against changes. Such a file opens in every viewer
 * without a password, and so it does here: its key is worked out from the empty password and from
 * what the file itself holds, and the file proves the key right before anything is read with it.
 * A file that needs a password stays shut: only the empty one is ever tried.
 *
 * The permission flags (/P: print, copy, change) lock nothing. They say what a viewer offers the
 * person who opened the file, and take part here as an ingredient of the key alone: the reader
 * shows the words of the page to that person and never changes the file.
 *
 * SHA-2 and AES are the platform's (Web Crypto, in Node as in a browser). MD5 and RC4, which it
 * does not have because nothing new should be locked with them, are written out below.
 */
import { concatBytes } from './bytes.js';
import { PdfError } from './errors.js';
import { isDict, isName, isNumber, isString } from './objects.js';
import type { PdfDict, PdfObject } from './objects.js';

/** What was locked, as it was before; an object's number and generation are part of its key. */
export interface Unlocked {
  string: (bytes: Uint8Array, num: number, gen: number) => Promise<Uint8Array>;
  stream: (bytes: Uint8Array, num: number, gen: number) => Promise<Uint8Array>;
}

/** What the empty password is filled up with (algorithm 2, step a). */
const PADDING = Uint8Array.from([
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
  0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
]);
/** What goes behind an object's number when its key is for AES ("sAlT", algorithm 1). */
const AES_SALT = Uint8Array.from([0x73, 0x41, 0x6c, 0x54]);
const BLOCK = 16;

type Cipher = (bytes: Uint8Array, num: number, gen: number) => Promise<Uint8Array>;
type Get = (dictionary: PdfDict, key: string) => Promise<PdfObject>;

const unknownLock = (): PdfError =>
  new PdfError('The document is locked in a way the reader does not know', 'encrypted');

/**
 * Opens the lock of a file (its encryption dictionary) with the empty password. `id` is the first
 * identifier of the trailer; `get` reads an entry of a dictionary.
 */
export async function unlock(lock: PdfDict, id: Uint8Array, get: Get): Promise<Unlocked> {
  const version = await get(lock, 'V');
  if (!isName(await get(lock, 'Filter'), 'Standard') || !isNumber(version)) throw unknownLock();
  if (version === 1 || version === 2) {
    const key = await shortKey(lock, id, get, version === 1 ? 40 : null);
    const cipher = perObject(key, false);
    return { string: cipher, stream: cipher };
  }
  if (version !== 4 && version !== 5) throw unknownLock();
  const key = version === 4 ? await shortKey(lock, id, get, null) : await longKey(lock, get);
  const filters = await get(lock, 'CF');
  /** The cipher of a crypt filter: strings and streams each name their own. */
  const cipherOf = async (entry: string): Promise<Cipher> => {
    const filter = await get(lock, entry);
    if (filter === null || isName(filter, 'Identity')) return (bytes) => Promise.resolve(bytes);
    if (!isName(filter) || !isDict(filters)) throw unknownLock();
    const how = await get(filters, filter.name);
    const method = isDict(how) ? await get(how, 'CFM') : null;
    if (isName(method, 'V2') && version === 4) return perObject(key, false);
    if (isName(method, 'AESV2') && version === 4) return perObject(key, true);
    if (isName(method, 'AESV3') && version === 5) return (bytes) => openAes(key, bytes);
    throw unknownLock();
  };
  return { string: await cipherOf('StrF'), stream: await cipherOf('StmF') };
}

/** Each object has its own key, made of the file's and of the object's number (algorithm 1). */
function perObject(key: Uint8Array, isAes: boolean): Cipher {
  return (bytes, num, gen) => {
    const place = Uint8Array.from([num, num >>> 8, num >>> 16, gen, gen >>> 8]);
    const own = md5(concatBytes([key, place, ...(isAes ? [AES_SALT] : [])])).subarray(
      0,
      Math.min(key.length + 5, 16),
    );
    return isAes ? openAes(own, bytes) : Promise.resolve(rc4(own, bytes));
  };
}

async function bytesOf(lock: PdfDict, get: Get, key: string, length: number): Promise<Uint8Array> {
  const value = await get(lock, key);
  if (!isString(value) || value.bytes.length < length) throw unknownLock();
  return value.bytes.subarray(0, length);
}

/** The key of a lock of 40 to 128 bits (algorithm 2), proved right by /U (algorithm 6). */
async function shortKey(
  lock: PdfDict,
  id: Uint8Array,
  get: Get,
  bits: number | null,
): Promise<Uint8Array> {
  const revision = await get(lock, 'R');
  const permissions = await get(lock, 'P');
  if (!isNumber(revision) || revision < 2 || revision > 4 || !isNumber(permissions))
    throw unknownLock();
  const stated = bits ?? (await get(lock, 'Length')) ?? (revision === 4 ? 128 : 40);
  if (!isNumber(stated)) throw unknownLock();
  // In bits, as the standard has it, or in bytes, as some programs write it.
  const length = revision === 2 ? 5 : stated < 40 ? stated : stated / 8;
  if (!Number.isInteger(length) || length < 5 || length > 16) throw unknownLock();
  const owner = await bytesOf(lock, get, 'O', 32);
  const user = await bytesOf(lock, get, 'U', 32);
  const allowed = permissions >>> 0;
  let key = md5(
    concatBytes([
      PADDING,
      owner,
      Uint8Array.from([allowed, allowed >>> 8, allowed >>> 16, allowed >>> 24]),
      id,
      ...(revision === 4 && (await get(lock, 'EncryptMetadata')) === false
        ? [Uint8Array.from([255, 255, 255, 255])]
        : []),
    ]),
  );
  if (revision > 2) for (let n = 0; n < 50; n += 1) key = md5(key.subarray(0, length));
  key = key.subarray(0, length);
  let proof = rc4(key, revision === 2 ? PADDING : md5(concatBytes([PADDING, id])));
  if (revision > 2)
    for (let n = 1; n < 20; n += 1)
      proof = rc4(
        key.map((byte) => byte ^ n),
        proof,
      );
  if (!isSame(proof, user.subarray(0, proof.length))) throw needsPassword();
  return key;
}

/** The key of a 256-bit lock (algorithm 2.A): kept in /UE, under a digest of the password. */
async function longKey(lock: PdfDict, get: Get): Promise<Uint8Array> {
  const revision = await get(lock, 'R');
  if (revision !== 5 && revision !== 6) throw unknownLock();
  const user = await bytesOf(lock, get, 'U', 48);
  const kept = await bytesOf(lock, get, 'UE', 32);
  const digest = revision === 5 ? sha256 : hardened;
  if (!isSame(await digest(user.subarray(32, 40)), user.subarray(0, 32))) throw needsPassword();
  return decryptBlocks(await digest(user.subarray(40, 48)), new Uint8Array(BLOCK), kept);
}

const needsPassword = (): PdfError =>
  new PdfError('The document opens only with a password', 'encrypted');

const isSame = (one: Uint8Array, other: Uint8Array): boolean =>
  one.length === other.length && one.every((byte, at) => byte === other[at]);

const digestOf = async (name: string, bytes: Uint8Array): Promise<Uint8Array> =>
  new Uint8Array(await crypto.subtle.digest(name, Uint8Array.from(bytes)));
const sha256 = (bytes: Uint8Array): Promise<Uint8Array> => digestOf('SHA-256', bytes);

/** The digest of revision 6 (algorithm 2.B), slow on purpose, over the empty password and a salt. */
async function hardened(salt: Uint8Array): Promise<Uint8Array> {
  let key = await sha256(salt);
  for (let round = 0, last = 0; round < 64 || last > round - 32; round += 1) {
    const block = concatBytes(Array.from({ length: 64 }, () => key));
    const sealed = await encryptBlocks(key.subarray(0, 16), key.subarray(16, 32), block);
    // The first 16 bytes as one number, by what is left of it after threes: 256 leaves 1.
    const left = sealed.subarray(0, BLOCK).reduce((sum, byte) => sum + byte, 0) % 3;
    key = await digestOf(['SHA-256', 'SHA-384', 'SHA-512'][left] ?? '', sealed);
    last = sealed[sealed.length - 1] ?? 0;
  }
  return key.subarray(0, 32);
}

/** Bytes locked with AES: the block they are chained from comes first, the filling last. */
async function openAes(key: Uint8Array, bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes.length < 2 * BLOCK) return new Uint8Array(0);
  const open = await decryptBlocks(key, bytes.subarray(0, BLOCK), bytes.subarray(BLOCK));
  const filling = open[open.length - 1] ?? 0;
  const isFilled =
    filling >= 1 &&
    filling <= BLOCK &&
    open.subarray(open.length - filling).every((byte) => byte === filling);
  return isFilled ? open.subarray(0, open.length - filling) : open;
}

const aesKey = (key: Uint8Array): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', Uint8Array.from(key), 'AES-CBC', false, ['encrypt', 'decrypt']);

/** AES in chained blocks. The platform puts a block of filling behind whole blocks: it goes. */
async function encryptBlocks(
  key: Uint8Array,
  iv: Uint8Array,
  bytes: Uint8Array,
): Promise<Uint8Array> {
  const how = { name: 'AES-CBC', iv: Uint8Array.from(iv) };
  const sealed = await crypto.subtle.encrypt(how, await aesKey(key), Uint8Array.from(bytes));
  return new Uint8Array(sealed, 0, bytes.length);
}

/**
 * The other way, over whole blocks. The platform refuses blocks that do not end in filling, and
 * these may not: a block of nothing else, chained to their last, is put behind them.
 */
async function decryptBlocks(
  key: Uint8Array,
  iv: Uint8Array,
  bytes: Uint8Array,
): Promise<Uint8Array> {
  const whole = bytes.subarray(0, bytes.length - (bytes.length % BLOCK));
  const own = await aesKey(key);
  const filling = await crypto.subtle.encrypt(
    { name: 'AES-CBC', iv: Uint8Array.from(whole.subarray(whole.length - BLOCK)) },
    own,
    new Uint8Array(0),
  );
  const sealed = new Uint8Array(whole.length + BLOCK);
  sealed.set(whole);
  sealed.set(new Uint8Array(filling), whole.length);
  const how = { name: 'AES-CBC', iv: Uint8Array.from(iv) };
  return new Uint8Array(await crypto.subtle.decrypt(how, own, sealed));
}

/** RC4: the same call locks and unlocks. */
export function rc4(key: Uint8Array, bytes: Uint8Array): Uint8Array {
  const state = Uint8Array.from({ length: 256 }, (_, at) => at);
  const swap = (i: number, j: number): void => {
    const held = state[i] ?? 0;
    state[i] = state[j] ?? 0;
    state[j] = held;
  };
  for (let i = 0, j = 0; i < 256; i += 1) {
    j = (j + (state[i] ?? 0) + (key[i % key.length] ?? 0)) & 255;
    swap(i, j);
  }
  const out = new Uint8Array(bytes.length);
  for (let at = 0, i = 0, j = 0; at < bytes.length; at += 1) {
    i = (i + 1) & 255;
    j = (j + (state[i] ?? 0)) & 255;
    swap(i, j);
    out[at] = (bytes[at] ?? 0) ^ (state[((state[i] ?? 0) + (state[j] ?? 0)) & 255] ?? 0);
  }
  return out;
}

const MD5_TURNS = [
  [7, 12, 17, 22],
  [5, 9, 14, 20],
  [4, 11, 16, 23],
  [6, 10, 15, 21],
];
/** The 64 constants of MD5: the first 32 bits behind the point of the sines of 1 to 64. */
const MD5_SINES = Uint32Array.from({ length: 64 }, (_, at) =>
  Math.floor(Math.abs(Math.sin(at + 1)) * 2 ** 32),
);

/** MD5 (RFC 1321). */
export function md5(bytes: Uint8Array): Uint8Array {
  const padded = new Uint8Array((((bytes.length + 8) >> 6) << 6) + 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, (bytes.length << 3) >>> 0, true);
  view.setUint32(padded.length - 4, Math.floor(bytes.length / 2 ** 29), true);
  let [a, b, c, d] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let block = 0; block < padded.length; block += 64) {
    const [a0, b0, c0, d0] = [a, b, c, d];
    for (let step = 0; step < 64; step += 1) {
      const round = step >> 4;
      const [mix, word] =
        round === 0
          ? [(b & c) | (~b & d), step]
          : round === 1
            ? [(d & b) | (~d & c), (5 * step + 1) & 15]
            : round === 2
              ? [b ^ c ^ d, (3 * step + 5) & 15]
              : [c ^ (b | ~d), (7 * step) & 15];
      const sum = (a + mix + (MD5_SINES[step] ?? 0) + view.getUint32(block + 4 * word, true)) | 0;
      const turn = MD5_TURNS[round]?.[step & 3] ?? 0;
      [a, d, c, b] = [d, c, b, (b + ((sum << turn) | (sum >>> (32 - turn)))) | 0];
    }
    [a, b, c, d] = [(a + a0) | 0, (b + b0) | 0, (c + c0) | 0, (d + d0) | 0];
  }
  const out = new Uint8Array(16);
  const written = new DataView(out.buffer);
  [a, b, c, d].forEach((part, at) => {
    written.setInt32(4 * at, part, true);
  });
  return out;
}
