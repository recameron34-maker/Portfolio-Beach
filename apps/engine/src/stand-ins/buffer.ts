/*
 * Node's Buffer, with what the code in the worker uses of it. It reads text as forgivingly as
 * Node does, leaving out what is no digit, so a damaged cursor or file is refused by the same
 * check of the API in both.
 */

export type TextEncoding = 'utf8' | 'hex' | 'base64' | 'base64url';

const ENCODER = new TextEncoder();
// Node keeps a byte order mark as the character it is.
const DECODER = new TextDecoder('utf-8', { ignoreBOM: true });

/** Without its own ways to make one: a Buffer has others under the same names. */
const ByteArray: new (
  given: number | ArrayBuffer | ArrayLike<number>,
  offset?: number,
  length?: number,
) => Uint8Array<ArrayBuffer> = Uint8Array;

class Bytes extends ByteArray {
  override toString(encoding: TextEncoding = 'utf8'): string {
    if (encoding === 'utf8') return DECODER.decode(this);
    if (encoding === 'hex')
      return Array.from(this, (byte) => byte.toString(16).padStart(2, '0')).join('');
    let binary = '';
    for (const byte of this) binary += String.fromCharCode(byte);
    const text = btoa(binary);
    return encoding === 'base64'
      ? text
      : text.replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  }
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
  const binary = atob(digits.length % 4 === 1 ? digits.slice(0, -1) : digits);
  const bytes = new Bytes(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function fromText(text: string, encoding: TextEncoding): Bytes {
  switch (encoding) {
    case 'hex':
      return fromHex(text);
    case 'base64':
    case 'base64url':
      return fromBase64(text);
    case 'utf8':
      return new Bytes(ENCODER.encode(text));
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
