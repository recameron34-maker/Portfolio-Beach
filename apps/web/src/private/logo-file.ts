import { z } from 'zod';
import { browserInflateRaw } from '../lib/inflate.js';
import { RefusedError } from './server.js';

/*
 * A file of logos (decision 0044): a ZIP whose first file is the list of who it knows, followed by
 * the pictures, each as it is. So a page reads the list alone, and later only the pictures it shows.
 */

export const LOGO_FORMAT = 'portfolio-beach-logos-1';
const LIST_NAME = 'logos.json';

/** Somebody the file knows. */
export interface LogoEntry {
  /** As the file writes it. */
  name: string;
  /** Which of the pieces is its picture; null for a manager whose logo the file does not have. */
  picture: number | null;
  /** The other names it goes by. */
  others: string[];
  /** The managers that list the company, by their place in the list of managers. */
  by: number[];
}
export interface LogoIndex {
  /** The day the file was made. */
  made: string;
  /** The pictures, each by the name its piece of the file has in the private store. */
  pieces: string[];
  managers: LogoEntry[];
  companies: LogoEntry[];
}

const count = z.number().int().nonnegative();
const list = z.object({
  format: z.literal(LOGO_FORMAT),
  made: z.iso.date(),
  /** Where each picture begins after the end of the list, its length, and 1 for a dark ground. */
  pictures: z.array(z.tuple([count, count.positive(), z.union([z.literal(0), z.literal(1)])])),
  /** The name, its picture or -1, its other names. */
  managers: z.array(z.tuple([z.string().min(1), z.number().int().min(-1), z.array(z.string())])),
  /** The name, its picture, the managers that list it. */
  companies: z.array(z.tuple([z.string().min(1), count, z.array(count)])),
});

const notOne = (): RefusedError =>
  new RefusedError('This is not a file of logos. Use the file as you were given it.');

/** What stands before a file in a ZIP. */
const HEAD = 30;
const LARGEST_LIST = 8_000_000;

export type ReadPiece = (from: number, length: number) => Promise<Uint8Array>;

/** Who a file knows, read without its pictures. `sha` is the file's own, `bytes` how long it is. */
export async function readLogoIndex(
  { sha, bytes }: { sha: string; bytes: number },
  read: ReadPiece,
): Promise<LogoIndex> {
  if (bytes < HEAD + LIST_NAME.length) throw notOne();
  const first = await read(0, HEAD + LIST_NAME.length);
  const head = new DataView(first.buffer, first.byteOffset, first.length);
  const method = head.getUint16(8, true);
  const length = head.getUint32(18, true);
  const plain = head.getUint32(22, true);
  const from = first.length + head.getUint16(28, true);
  const end = from + length;
  if (
    head.getUint32(0, true) !== 0x04034b50 ||
    new TextDecoder().decode(first.subarray(HEAD)) !== LIST_NAME ||
    (method !== 0 && method !== 8) ||
    length === 0 ||
    Math.max(length, plain) > LARGEST_LIST ||
    end > bytes
  )
    throw notOne();
  const listed = await read(from, length);
  let said: z.infer<typeof list>;
  try {
    const words = method === 0 ? listed : await browserInflateRaw(listed, plain);
    said = list.parse(JSON.parse(new TextDecoder().decode(words)));
  } catch {
    throw notOne();
  }
  const { made, pictures, managers, companies } = said;
  const has = (picture: number): boolean => picture < pictures.length;
  if (
    !pictures.every(([at, size]) => end + at + size <= bytes) ||
    !managers.every(([, picture]) => has(picture)) ||
    !companies.every(([, picture, by]) => has(picture) && by.every((at) => at < managers.length))
  )
    throw notOne();
  return {
    made,
    pieces: pictures.map(
      ([at, size, isDark]) =>
        `${sha}.${String(end + at)}.${String(size)}.${isDark === 1 ? 'd' : 'l'}`,
    ),
    managers: managers.map(([name, picture, others]) => ({
      name,
      picture: picture === -1 ? null : picture,
      others,
      by: [],
    })),
    companies: companies.map(([name, picture, by]) => ({ name, picture, others: [], by })),
  };
}

/** What a picture is by its first bytes: the kinds the private store takes, and no other. */
export function pictureType(bytes: Uint8Array): string | null {
  const reads = (words: string, at = 0): boolean =>
    [...words].every((letter, index) => bytes[at + index] === letter.charCodeAt(0));
  if (reads('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (reads('\xff\xd8\xff')) return 'image/jpeg';
  return reads('RIFF') && reads('WEBP', 8) ? 'image/webp' : null;
}

/** Looks at a file before it is sent: that it is one of logos, whole, with nothing but pictures in it. */
export async function checkLogoFile(
  bytes: Uint8Array,
): Promise<{ managers: number; companies: number }> {
  const read: ReadPiece = (from, length) => Promise.resolve(bytes.subarray(from, from + length));
  const { pieces, managers, companies } = await readLogoIndex(
    { sha: '', bytes: bytes.length },
    read,
  );
  const isPicture = (piece: string): boolean => {
    const [, from, length] = piece.split('.').map(Number);
    return pictureType(bytes.subarray(from, (from ?? 0) + (length ?? 0))) !== null;
  };
  if (!pieces.every(isPicture)) throw notOne();
  return {
    managers: managers.filter(({ picture }) => picture !== null).length,
    companies: new Set(companies.map(({ name }) => name)).size,
  };
}
