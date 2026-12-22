/*
 * Node's zlib, with what the readers of workbooks, documents and PDFs use of it. What Node
 * refuses is refused here: data that is cut short, that does not match its checksum, or that
 * grows past the limit the caller gave.
 */
import { Inflate, Unzlib } from 'fflate';
import { PageBuffer } from './buffer.js';

export interface InflateOptions {
  maxOutputLength: number;
}

/**
 * Data goes in by pieces this large. Deflate grows by about a thousand times at the most, so
 * what a piece can give before the limit is looked at again is bounded too.
 */
const PIECE_BYTES = 8 * 1024;

function inflated(
  Kind: typeof Inflate | typeof Unzlib,
  data: Uint8Array,
  { maxOutputLength }: InflateOptions,
): PageBuffer {
  if (data.length === 0) throw new Error('There is nothing to inflate.');
  const parts: Uint8Array[] = [];
  let length = 0;
  const stream = new Kind((part) => {
    length += part.length;
    if (length > maxOutputLength)
      throw Object.assign(new RangeError(`This inflates past ${maxOutputLength} bytes.`), {
        code: 'ERR_BUFFER_TOO_LARGE',
      });
    parts.push(part);
  });
  for (let at = 0; at < data.length; at += PIECE_BYTES)
    stream.push(data.subarray(at, at + PIECE_BYTES), at + PIECE_BYTES >= data.length);
  return PageBuffer.concat(parts);
}

/** The checksum of RFC 1950, whose two halves are sums taken modulo 65521. */
function adler32(bytes: Uint8Array): number[] {
  let [a, b] = [1, 0];
  // As many bytes as can be added before a sum has to be brought back under the modulus.
  for (let at = 0; at < bytes.length; at += 2048) {
    for (const byte of bytes.subarray(at, at + 2048)) {
      a += byte;
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  return [b >> 8, b & 255, a >> 8, a & 255];
}

/**
 * With the header and the checksum of RFC 1950, which fflate does not check. The checksum is
 * looked for from the end: bytes after it are left alone, as Node leaves them.
 */
export function inflateSync(data: Uint8Array, options: InflateOptions): PageBuffer {
  const bytes = inflated(Unzlib, data, options);
  const sum = adler32(bytes);
  for (let at = data.length - sum.length; at >= 0; at -= 1)
    if (sum.every((byte, i) => data[at + i] === byte)) return bytes;
  throw new Error('The data does not match its checksum.');
}

export function inflateRaw(
  data: Uint8Array,
  options: InflateOptions,
  done: (error: Error | null, bytes: PageBuffer) => void,
): void {
  let [error, bytes]: [Error | null, PageBuffer] = [null, new PageBuffer(0)];
  try {
    bytes = inflated(Inflate, data, options);
  } catch (cause) {
    error = cause as Error;
  }
  queueMicrotask(() => {
    done(error, bytes);
  });
}
