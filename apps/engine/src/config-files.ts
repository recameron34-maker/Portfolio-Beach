import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/*
 * The configuration the private portal runs on: the repository's own files, except those that
 * name a made-up vehicle or client, which apps/engine/config has without them. The build puts
 * them in the worker (scripts/build.mjs) and the tests in a folder; the worker has no files.
 */

const REPOSITORY = join(import.meta.dirname, '../../../config');
const OWN = join(import.meta.dirname, '../config');

/** Only the files of the folder itself: config/local is a person's own and is never read. */
const jsonIn = (folder: string): Record<string, string> =>
  Object.fromEntries(
    readdirSync(folder)
      .filter((name) => name.endsWith('.json'))
      .sort()
      .map((name) => [name, readFileSync(join(folder, name), 'utf8')]),
  );

/** Each file by its name, with its text as it is. */
export function configFiles(): Record<string, string> {
  return { ...jsonIn(REPOSITORY), ...jsonIn(OWN) };
}
