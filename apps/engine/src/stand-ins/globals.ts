/** What Node has in every file without an import. The build puts them where they are used. */
import { PageBuffer } from './buffer.js';
import { refuse } from './refuse.js';

export const Buffer = PageBuffer;

/** No version in it: that is how PGlite tells a browser from Node. */
export const process = {
  env: {} as Readonly<Record<string, string | undefined>>,
  pid: 0,
  exit: refuse('Ending the program'),
  abort: refuse('Ending the program'),
};

export const setImmediate = (run: () => void): unknown => setTimeout(run, 0);
