import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { encodeUtf8 } from './bytes.js';
import { md5, rc4 } from './crypt.js';

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');

describe('md5', () => {
  it('gives the digests of RFC 1321', () => {
    expect(hex(md5(encodeUtf8('')))).toBe('d41d8cd98f00b204e9800998ecf8427e');
    expect(hex(md5(encodeUtf8('abc')))).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(
      hex(md5(encodeUtf8('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'))),
    ).toBe('d174ab98d277d9f5a5611c2c9f419d9f');
  });

  it('agrees with another program at every length around a block and past it', () => {
    for (let length = 0; length <= 200; length += 1) {
      const bytes = Uint8Array.from({ length }, (_, at) => (at * 37 + length) % 256);
      expect(hex(md5(bytes))).toBe(createHash('md5').update(bytes).digest('hex'));
    }
  });
});

describe('rc4', () => {
  it('gives the streams everyone knows, and itself undoes what it did', () => {
    const key = encodeUtf8('Key');
    const locked = rc4(key, encodeUtf8('Plaintext'));
    expect(hex(locked)).toBe('bbf316e8d940af0ad3');
    expect(rc4(key, locked)).toEqual(encodeUtf8('Plaintext'));
    expect(hex(rc4(encodeUtf8('Secret'), encodeUtf8('Attack at dawn')))).toBe(
      '45a01f645fc35b383552544b9bf5',
    );
  });
});
