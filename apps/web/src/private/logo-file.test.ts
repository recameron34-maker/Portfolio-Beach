import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { checkLogoFile, readLogoIndex } from './logo-file.js';
import { POINT, logoFile } from './test-logos.js';

const SHA = 'a'.repeat(64);
/** Reads a file as the private store gives it out: by pieces, and never past its end. */
function opened(file: Uint8Array): { asked: number; index: ReturnType<typeof readLogoIndex> } {
  const seen = { asked: 0 };
  const index = readLogoIndex({ sha: SHA, bytes: file.length }, (from, length) => {
    if (from + length > file.length) return Promise.reject(new Error('past the end'));
    seen.asked += length;
    return Promise.resolve(file.slice(from, from + length));
  });
  return Object.assign(seen, { index });
}

describe('a file of logos', () => {
  it('says who it knows, and names each picture by where it lies in the file', async () => {
    for (const file of [logoFile(), logoFile({ packed: (list) => deflateRawSync(list) })]) {
      const { index } = opened(file);
      const { pieces, ...read } = await index;
      expect(read).toEqual({
        made: '2026-12-24',
        managers: [{ name: 'Harborlight Partners', picture: 0, others: [], by: [] }],
        companies: [{ name: 'Dunegrass Software', picture: 1, others: [], by: [0] }],
      });
      expect(pieces.map((piece) => piece.split('.').at(-1))).toEqual(['l', 'd']);
      for (const piece of pieces) {
        const [sha, from, length] = piece.split('.');
        expect(sha).toBe(SHA);
        const bytes = file.slice(Number(from), Number(from) + Number(length));
        expect(bytes).toEqual(POINT);
      }
    }
  });

  it('is read without its pictures', async () => {
    const large = new Uint8Array(500_000);
    const file = logoFile({ pictures: [large, large] });
    const read = opened(file);
    await read.index;
    expect(read.asked).toBeLessThan(2_000);
  });

  it('knows a manager whose logo it does not have', async () => {
    const { index } = opened(logoFile({ managers: [['Marram Partners', -1, ['Marram LP']]] }));
    expect((await index).managers).toEqual([
      { name: 'Marram Partners', picture: null, others: ['Marram LP'], by: [] },
    ]);
  });

  it.each([
    ['another file', new TextEncoder().encode('Company,Value\nDunegrass Software,5\n'.repeat(4))],
    ['an empty one', new Uint8Array()],
    ['a ZIP of something else', logoFile({ list: { format: 'something else' } })],
    ['a list that leads past its end', logoFile({ list: { pictures: [[0, 900_000, 0]] } })],
    ['a list that names a picture it has not', logoFile({ companies: [['Dunegrass', 7, []]] })],
    ['something in it that is no picture', logoFile({ pictures: [POINT, new Uint8Array(40)] })],
  ])('is not taken when it is %s', async (_what, file) => {
    await expect(checkLogoFile(file)).rejects.toThrow('This is not a file of logos.');
  });

  it('is counted before it is sent', async () => {
    expect(await checkLogoFile(logoFile())).toEqual({ managers: 1, companies: 1 });
  });
});
