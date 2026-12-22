/*
 * Node's Buffer, with what the code in the worker uses of it. It reads text as forgivingly as
 * Node does, leaving out what is no digit, so a damaged cursor or file is refused by the same
 * check of the API in both.
 *
 * The API is compiled against Node's own types, so no compiler tells when it asks for more than
 * there is here. What would be answered otherwise than by Node is therefore refused aloud.
 */
import { refuse } from './refuse.js';

export type TextEncoding = 'utf8' | 'latin1' | 'hex' | 'base64' | 'base64url';

const ENCODER = new TextEncoder();
// Node keeps a byte order mark as the character it is.
const DECODER = new TextDecoder('utf-8', { ignoreBOM: true });

const unknown = (encoding: never): never => refuse(`The text encoding ${String(encoding)}`)();
/** Node takes a text in these places too; an array of bytes would read it as a number and go on. */
const oneByte = (given: number): number =>
  typeof given === 'number' ? given : refuse('Anything but one byte here')();

/** Without its own ways to make one: a Buffer has others under the same names. */
const ByteArray: new (
  given: number | ArrayBuffer | ArrayLike<number>,
  offset?: number,
  length?: number,
) => Uint8Array<ArrayBuffer> = Uint8Array;

class Bytes extends ByteArray {
  override toString(encoding: TextEncoding = 'utf8'): string {
    switch (encoding) {
      case 'utf8':
        return DECODER.decode(this);
      case 'latin1':
        return this.#characters();
      case 'hex':
        return Array.from(this, (byte) => byte.toString(16).padStart(2, '0')).join('');
      case 'base64':
        return btoa(this.#characters());
      case 'base64url':
        return btoa(this.#characters())
          .replaceAll('+', '-')
          .replaceAll('/', '_')
          .replaceAll('=', '');
      default:
        return unknown(encoding);
    }
  }

  /** One character for each byte. */
  #characters(): string {
    let characters = '';
    for (const byte of this) characters += String.fromCharCode(byte);
    return characters;
  }

  /** Where a byte, a text or other bytes begin. */
  override indexOf(
    looked: number | string | Uint8Array,
    from: number | TextEncoding = 0,
    encoding: TextEncoding = 'utf8',
  ): number {
    if (typeof from === 'string') return this.indexOf(looked, 0, from);
    if (typeof looked === 'number') return super.indexOf(looked, from);
    const bytes = typeof looked === 'string' ? fromText(looked, encoding) : looked;
    const start = from < 0 ? Math.max(0, this.length + from) : Math.min(from, this.length);
    const [first] = bytes;
    if (first === undefined) return start;
    for (let at = super.indexOf(first, start); at >= 0; at = super.indexOf(first, at + 1))
      if (bytes.every((byte, i) => this[at + i] === byte)) return at;
    return -1;
  }

  override includes(...looked: Parameters<Bytes['indexOf']>): boolean {
    return this.indexOf(...looked) >= 0;
  }

  /** A view, as in Node: an array of bytes would give a copy. */
  override slice(start?: number, end?: number): Uint8Array<ArrayBuffer> {
    return this.subarray(start, end);
  }

  override lastIndexOf(looked: number, from = this.length - 1): number {
    return super.lastIndexOf(oneByte(looked), from);
  }

  override fill(value: number, start?: number, end?: number): this {
    return super.fill(oneByte(value), start, end);
  }
}

/** A byte for each character, without what a character has beyond one. */
function fromLatin1(text: string): Bytes {
  const bytes = new Bytes(text.length);
  for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i);
  return bytes;
}

/** Pairs of digits up to the first that is none. */
function fromHex(text: string): Bytes {
  const pairs = /^(?:[0-9a-f]{2})*/i.exec(text)?.[0] ?? '';
  const bytes = new Bytes(pairs.length / 2);
  for (let i = 0; i < bytes.length; i += 1)
    bytes[i] = Number.parseInt(pairs.slice(2 * i, 2 * i + 2), 16);
  return bytes;
}

/** Digits of either alphabet up to the first "=", without a last one that makes no byte. */
function fromBase64(text: string): Bytes {
  const [given = ''] = text.split('=', 1);
  const digits = given
    .replaceAll('-', '+')
    .replaceAll('_', '/')
    .replace(/[^A-Za-z0-9+/]+/g, '');
  return fromLatin1(atob(digits.length % 4 === 1 ? digits.slice(0, -1) : digits));
}

function fromText(text: string, encoding: TextEncoding): Bytes {
  switch (encoding) {
    case 'hex':
      return fromHex(text);
    case 'base64':
    case 'base64url':
      return fromBase64(text);
    case 'latin1':
      return fromLatin1(text);
    case 'utf8':
      return new Bytes(ENCODER.encode(text));
    default:
      return unknown(encoding);
  }
}

function from(text: string, encoding?: TextEncoding): Bytes;
/** A view of the memory, not a copy. */
function from(memory: ArrayBuffer, offset?: number, length?: number): Bytes;
/** A copy. */
function from(bytes: ArrayLike<number>): Bytes;
function from(
  given: string | ArrayBuffer | ArrayLike<number>,
  second?: TextEncoding | number,
  length?: number,
): Bytes {
  if (typeof given === 'string') return fromText(given, (second as TextEncoding) ?? 'utf8');
  if (given instanceof ArrayBuffer) return new Bytes(given, second as number | undefined, length);
  return new Bytes(given);
}

function concat(parts: readonly Uint8Array[]): Bytes {
  const whole = new Bytes(parts.reduce((length, part) => length + part.length, 0));
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}

export type PageBuffer = Bytes;
export const PageBuffer = Object.assign(Bytes, {
  from,
  concat,
  byteLength: (text: string, _encoding?: 'utf8'): number => ENCODER.encode(text).length,
});
