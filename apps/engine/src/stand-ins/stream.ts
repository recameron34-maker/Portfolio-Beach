/*
 * Node's streams, with the one the API uses: Nest puts a file's bytes into a Readable, whole and
 * at once, and the page adapter reads them out of it.
 */
import { refuse } from './refuse.js';

export class Stream {}

export class Readable extends Stream {
  readonly #chunks: Uint8Array[] = [];
  readonly #listeners: ((error: Error) => void)[] = [];
  #complete = false;
  readableEnded = false;
  errored: Error | null = null;

  /** Bytes to give, or null once there are no more. */
  push(chunk: Uint8Array | null): boolean {
    if (chunk === null) this.#complete = true;
    else this.#chunks.push(chunk);
    return true;
  }

  /** An error is all there is to listen for. */
  on(event: string, listener: (error: Error) => void): this {
    if (event === 'error') this.#listeners.push(listener);
    return this;
  }

  destroy(error?: Error): this {
    this.#chunks.length = 0;
    if (error !== undefined && this.errored === null) {
      this.errored = error;
      queueMicrotask(() => {
        for (const listener of this.#listeners) listener(error);
      });
    }
    return this;
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<Uint8Array, void> {
    for (let chunk = this.#chunks.shift(); chunk !== undefined; chunk = this.#chunks.shift())
      yield await Promise.resolve(chunk);
    if (this.errored !== null) throw this.errored;
    if (!this.#complete) throw new Error('This file was sent before all of it was there.');
    this.readableEnded = true;
  }
}

/** Nest's stream of events extends it, and the API sends none. */
export class Transform extends Stream {
  constructor() {
    super();
    refuse('A stream of events')();
  }
}

export const finished = refuse('Waiting for a stream');
