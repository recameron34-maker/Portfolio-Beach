import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { browserInflateRaw } from './inflate.js';

/** The browser inflater for a workbook's entries: raw deflate over the platform's DecompressionStream. */
const text = new TextEncoder().encode('BT /F1 12 Tf 72 720 Td (hello) Tj ET '.repeat(40));

describe('browserInflateRaw for @pb/xlsx', () => {
  it('inflates a raw deflate entry up to the size the archive declares', async () => {
    const deflated = new Uint8Array(deflateRawSync(text));
    expect([...(await browserInflateRaw(deflated, text.length))]).toEqual([...text]);
    await expect(browserInflateRaw(deflated, 10)).rejects.toThrow(
      'The entry inflates past the size the archive declares',
    );
  });
});
