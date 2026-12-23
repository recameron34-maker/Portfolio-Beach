/*
 * PGlite keeps the files of its database in memory, each in one piece. A file that outgrows its
 * place gets a larger one, and what it held is moved there.
 */

/** Nothing Postgres writes at once is as large as this, so what is, is a file on the move. */
const A_FILE = 512 * 1024;

/** How many bytes of files were moved to a larger place while this was done. */
export async function bytesMoved(work: () => Promise<unknown>): Promise<number> {
  const arrays = Object.getPrototypeOf(Uint8Array.prototype) as Uint8Array;
  const set = Object.getOwnPropertyDescriptor(arrays, 'set')!;
  let moved = 0;
  // It keeps the sum alone: to keep what was moved would keep every place a file ever had.
  Object.defineProperty(arrays, 'set', {
    ...set,
    value(this: Uint8Array, source: ArrayLike<number>, at?: number): void {
      if (source.length >= A_FILE) moved += source.length;
      (set.value as Uint8Array['set']).call(this, source, at);
    },
  });
  try {
    await work();
  } finally {
    Object.defineProperty(arrays, 'set', set);
  }
  return moved;
}
