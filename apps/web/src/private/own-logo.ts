import { asLogo } from './logo-picture.js';
import type { PrivateServer } from './server.js';

/** Keeps a picture of somebody's own in the store, and names it as the pieces of files are named. */
export async function ownLogo(server: Pick<PrivateServer, 'keep'>, file: File): Promise<string> {
  const { bytes, isForDark } = await asLogo(file);
  const sha = await server.keep(bytes);
  return `${sha}.0.${String(bytes.length)}.${isForDark ? 'd' : 'l'}`;
}
