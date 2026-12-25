import { RefusedError } from './server.js';

/** What the store takes for a logo (apps/site/src/private/book-shelf.ts looks at the bytes). */
export const PICTURES = 'image/png,image/jpeg,image/webp';
/** The most pixels on a side: a logo is shown small, and every page has it open at its own size. */
const MOST_PIXELS = 4000;

/**
 * Opens a picture here before it takes the place of the logo there is. The store knows one by its
 * first bytes, and a file that was cut off on its way has those too: the logo would be gone, and
 * nobody would see another.
 */
export async function openedHere(picture: File): Promise<File> {
  const seen = await createImageBitmap(picture).catch(() => null);
  if (seen === null)
    throw new RefusedError(
      `${picture.name} does not open as a picture, so nothing was changed. Use a PNG, JPEG or WebP file. If it is one, save it again where it was made.`,
    );
  const { width, height } = seen;
  seen.close();
  if (Math.max(width, height) > MOST_PIXELS)
    throw new RefusedError(
      `${picture.name} is ${width.toLocaleString('en-US')} by ${height.toLocaleString('en-US')} pixels, which is more than a page can open quickly, so nothing was changed. Save it 1,000 pixels wide, and use that.`,
    );
  return picture;
}
