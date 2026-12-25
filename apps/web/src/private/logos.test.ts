import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readLogoIndex } from './logo-file.js';
import { LogoShelf, PictureShelf } from './logos.js';
import { POINT, logoFile } from './test-logos.js';
import type { Logos } from './server.js';

const SHA = 'a'.repeat(64);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1]);
const file = logoFile({
  pictures: [POINT, JPEG, POINT, new Uint8Array(4)],
  managers: [['Harborlight Partners', 0, []]],
  companies: [
    ['Dunegrass Software', 1, [0]],
    ['Kelp', 2, []],
    ['Lantern Bay Foods', 3, []],
  ],
});
const cut = (piece: string): Uint8Array => {
  const [, from, length] = piece.split('.').map(Number);
  return file.slice(from, (from ?? 0) + (length ?? 0));
};
const index = await readLogoIndex({ sha: SHA, bytes: file.length }, (from, length) =>
  Promise.resolve(file.slice(from, from + length)),
);
const nothingSaid: Logos['picks'] = [];

let made: Blob[] = [];
beforeEach(() => {
  made = [];
  // jsdom makes no addresses of its own for pictures.
  URL.createObjectURL = (blob: Blob) => `blob:${String(made.push(blob))}`;
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the logos of the private portal', () => {
  const opened = (picks = nothingSaid, sponsors = new Map<string, Set<string>>()) => {
    const pieces = vi.fn((names: readonly string[]) => Promise.resolve(names.map(cut)));
    const pictures = new PictureShelf({ pieces });
    const shelf = new LogoShelf({ index, picks, sponsors, pictures });
    return { pieces, pictures, shelf };
  };

  it('fetches what a page wants in one go, once, and tells the page', async () => {
    const { pieces, shelf } = opened();
    const heard = vi.fn();
    shelf.subscribe(heard);
    shelf.want('company', 'Dunegrass Software, Inc.');
    shelf.want('company', 'Dunegrass Software');
    shelf.want('sponsor', 'Harborlight');
    shelf.want('company', 'Nobody Knows This');
    expect(shelf.picture('company', 'Dunegrass Software')).toBeNull();
    await vi.waitFor(() => {
      expect(heard).toHaveBeenCalled();
    });
    expect(pieces.mock.calls).toEqual([[[index.pieces[1], index.pieces[0]]]]);
    expect(shelf.picture('company', 'Dunegrass Software')).toEqual({
      src: 'blob:1',
      isForDark: true,
    });
    expect(shelf.picture('sponsor', 'Harborlight')).toEqual({ src: 'blob:2', isForDark: false });
    expect(made.map(({ type }) => type)).toEqual(['image/jpeg', 'image/png']);
    // The same picture is the same thing to the page, and is not fetched again.
    expect(shelf.picture('sponsor', 'Harborlight')).toBe(
      shelf.picture('sponsor', 'Harborlight Partners'),
    );
    shelf.want('sponsor', 'Harborlight Partners');
    await Promise.resolve();
    expect(pieces).toHaveBeenCalledTimes(1);
  });

  it('shows no logo that is only likely, until its sponsor on record or a person makes it sure', async () => {
    const kelp = index.pieces[2] ?? '';
    const wants = async (shelf: LogoShelf): Promise<unknown> => {
      shelf.want('company', 'Kelp');
      await new Promise((resolve) => setTimeout(resolve, 5));
      return shelf.picture('company', 'Kelp');
    };
    expect(await wants(opened().shelf)).toBeNull();
    const said = { at: 1, by: 'Kim', record: 'company:kelp' };
    expect(await wants(opened([{ ...said, picture: kelp }]).shelf)).toMatchObject({
      isForDark: false,
    });
  });

  it('shows none where a person said so, however sure the name is', async () => {
    const { pieces, shelf } = opened([
      { record: 'company:dunegrasssoftware', picture: null, at: 1, by: 'Kim' },
    ]);
    shelf.want('company', 'Dunegrass Software');
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(pieces).not.toHaveBeenCalled();
  });

  it('shows nothing that is no picture, and does not ask for it again', async () => {
    const { pieces, shelf } = opened();
    for (let round = 0; round < 2; round += 1) {
      shelf.want('company', 'Lantern Bay Foods');
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(shelf.picture('company', 'Lantern Bay Foods')).toBeNull();
    expect(pieces).toHaveBeenCalledTimes(1);
  });

  it('asks again later for what did not arrive', async () => {
    const { pieces, shelf } = opened();
    pieces.mockRejectedValueOnce(new Error('no connection'));
    shelf.want('sponsor', 'Harborlight');
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(shelf.picture('sponsor', 'Harborlight')).toBeNull();
    shelf.want('sponsor', 'Harborlight');
    await vi.waitFor(() => {
      expect(shelf.picture('sponsor', 'Harborlight')).not.toBeNull();
    });
  });

  it('asks for many pictures in parts, none larger than one answer may be', async () => {
    const pieces = vi.fn((names: readonly string[]) => Promise.resolve(names.map(() => POINT)));
    const pictures = new PictureShelf({ pieces });
    const large = Array.from({ length: 5 }, (_, at) => `${SHA}.${String(at)}.3000000.l`);
    pictures.want(large);
    await vi.waitFor(() => {
      expect(pictures.get(large[4] ?? '')).not.toBeNull();
    });
    expect(pieces.mock.calls.map(([names]) => names.length)).toEqual([2, 2, 1]);
  });
});
