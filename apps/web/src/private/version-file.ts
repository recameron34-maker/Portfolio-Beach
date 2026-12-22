import { downloadBytes } from '../lib/download.js';
import { RefusedError } from './server.js';
import type { PrivateServer } from './server.js';
import { dayOf } from './words.js';

/** What a copy of the book ends in, for the browser's file picker. */
export const BOOK_FILE = '.pbbook';

export const bookFileName = (at: number, version: number, unsaved = 0): string =>
  `portfolio-beach-${dayOf(at)}-version-${String(version)}${unsaved > 0 ? '-with-unsaved-changes' : ''}${BOOK_FILE}`;

/** Hands a saved version to the browser as a file. */
export async function downloadVersion(server: PrivateServer, version: number): Promise<void> {
  const opened = await server.open(version);
  if (opened === null) throw new RefusedError('This version is no longer kept.');
  downloadBytes(bookFileName(opened.book.at, version), opened.bytes, 'application/octet-stream');
}
