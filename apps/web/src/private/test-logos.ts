import { LOGO_FORMAT } from './logo-file.js';

/** A made-up picture of one point (PNG). */
export const POINT = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  ),
  (letter) => letter.charCodeAt(0),
);

const text = (words: string): Uint8Array => new TextEncoder().encode(words);
const joined = (parts: readonly Uint8Array[]): Uint8Array => {
  const all = new Uint8Array(parts.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
};
/** What a ZIP writes before a file in it, as far as it is read. */
function before(name: string, size: number, method = 0, plain = size): Uint8Array {
  const head = new DataView(new ArrayBuffer(30));
  head.setUint32(0, 0x04034b50, true);
  head.setUint16(8, method, true);
  head.setUint32(18, size, true);
  head.setUint32(22, plain, true);
  head.setUint16(26, name.length, true);
  return joined([new Uint8Array(head.buffer), text(name)]);
}

/** A file of logos as the packer writes it: the list, then each picture as it is. */
export function logoFile({
  pictures = [POINT, POINT],
  managers = [['Harborlight Partners', 0, []]],
  companies = [['Dunegrass Software', 1, [0]]],
  list = {},
  packed,
}: {
  pictures?: Uint8Array[];
  managers?: [string, number, string[]][];
  companies?: [string, number, number[]][];
  /** Said over what the list would say. */
  list?: Record<string, unknown>;
  /** The list as it lies in the file when it is packed; it holds what is given here. */
  packed?: (list: Uint8Array) => Uint8Array;
} = {}): Uint8Array {
  const parts: Uint8Array[] = [];
  let at = 0;
  const lies = pictures.map((picture, index) => {
    const head = before(`p/${String(index)}.png`, picture.length);
    parts.push(head, picture);
    const from = at + head.length;
    at = from + picture.length;
    return [from, picture.length, index % 2];
  });
  const said = { format: LOGO_FORMAT, made: '2026-12-24', pictures: lies, managers, companies };
  const plain = text(JSON.stringify({ ...said, ...list }));
  const listed = packed === undefined ? plain : packed(plain);
  const head = before('logos.json', listed.length, packed === undefined ? 0 : 8, plain.length);
  return joined([head, listed, ...parts]);
}
