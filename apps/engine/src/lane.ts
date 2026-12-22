/**
 * Who may work on the book at the same time. Requests may, as on a server: the database keeps
 * their transactions apart. Writing the book out and opening another one may not: each waits
 * for everything asked before it, and everything asked after it waits for it.
 */
export class Lane {
  /** Settles when the last thing that had the lane alone is done; it never rejects. */
  #alone: Promise<unknown> = Promise.resolve();
  readonly #together = new Set<Promise<unknown>>();

  together<T>(run: () => Promise<T>): Promise<T> {
    const result = this.#alone.then(run);
    const done = settled(result);
    this.#together.add(done);
    void done.then(() => this.#together.delete(done));
    return result;
  }

  alone<T>(run: () => Promise<T>): Promise<T> {
    const result = Promise.all([this.#alone, ...this.#together]).then(run);
    this.#alone = settled(result);
    return result;
  }
}

const settled = (work: Promise<unknown>): Promise<void> =>
  work.then(
    () => undefined,
    () => undefined,
  );
