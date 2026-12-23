import type {
  BookRefusalReason,
  EngineAnswers,
  EngineAsk,
  EngineProblem,
  EngineRequest,
  EngineResponse,
  EngineStart,
  EngineStarted,
  EngineStep,
  EngineWord,
  Team,
} from './protocol.js';

/** What went wrong in the worker, in its own words; `reason` says why a book was refused. */
export class EngineError extends Error {
  override readonly name = 'EngineError';
  readonly reason: BookRefusalReason | undefined;
  constructor({ message, reason }: EngineProblem) {
    super(message);
    this.reason = reason;
  }
}

interface Waiting {
  /** A method, so that one that takes a certain answer can be kept here. */
  resolve(answer: unknown): void;
  reject: (error: Error) => void;
}

/** An ask without its number, for each of the asks on its own. */
type Unnumbered<Ask> = Ask extends EngineAsk ? Omit<Ask, 'id'> : never;

/**
 * The engine as the page has it: the API, its database and the book are in the worker, and
 * everything the page wants of them it asks here (decision 0041, D1).
 */
export class EngineClient {
  readonly #worker: Worker;
  readonly #onStep: (step: EngineStep) => void;
  readonly #waiting = new Map<number, Waiting>();
  #asked = 0;
  /** Why nothing can be asked any more. */
  #ended: Error | null = null;

  constructor(worker: Worker, onStep: (step: EngineStep) => void = () => undefined) {
    this.#worker = worker;
    this.#onStep = onStep;
    worker.addEventListener('message', ({ data }: MessageEvent<EngineWord>) => this.#hear(data));
    // A program that failed once cannot be trusted with the book again, so it ends here.
    worker.addEventListener('error', ({ message }) =>
      this.#end(`The portal stopped working in this page: ${message || 'it could not be loaded'}.`),
    );
    worker.addEventListener('messageerror', () =>
      this.#end('The portal stopped working in this page: an answer could not be read.'),
    );
  }

  /** May be asked again after a book was refused, with another version of it. */
  async start(input: EngineStart): Promise<EngineStarted> {
    const from = performance.now();
    this.#onStep('starting');
    const { migration } = await this.#ask<'start'>({ ask: 'start', input });
    this.#onStep('ready');
    return { milliseconds: Math.round(performance.now() - from), migration };
  }

  request(input: EngineRequest): Promise<EngineResponse> {
    return this.#ask<'request'>({ ask: 'request', input });
  }

  /**
   * The whole book, compressed: everything that was asked before it is in it. The same book gives
   * the same bytes in the same browser.
   */
  book(): Promise<Uint8Array> {
    return this.#ask<'book'>({ ask: 'book' });
  }

  /**
   * Opens another version in place of the current one; the seat stays, and the team is put on
   * record in it. When it is refused, the current one is still open.
   */
  async reopen(book: Uint8Array | null, team: Team | null = null): Promise<void> {
    await this.#ask<'reopen'>({ ask: 'reopen', book, team });
  }

  /** Puts the team as it is now on record in the open book. That alone is no change to save. */
  async team(team: Team): Promise<void> {
    await this.#ask<'team'>({ ask: 'team', team });
  }

  /** Ends the worker at once. What was not asked for with `book` is gone. */
  stop(): void {
    this.#end('The portal was stopped in this page.');
  }

  #ask<Kind extends keyof EngineAnswers>(
    ask: Unnumbered<Extract<EngineAsk, { ask: Kind }>>,
  ): Promise<EngineAnswers[Kind]> {
    if (this.#ended !== null) return Promise.reject(this.#ended);
    this.#asked += 1;
    const id = this.#asked;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject });
      this.#worker.postMessage({ id, ...ask });
    });
  }

  #hear(word: EngineWord): void {
    if ('step' in word) return this.#onStep(word.step);
    const waiting = this.#waiting.get(word.id);
    this.#waiting.delete(word.id);
    if ('answer' in word) waiting?.resolve(word.answer);
    else waiting?.reject(new EngineError(word.problem));
  }

  #end(why: string): void {
    if (this.#ended !== null) return;
    this.#ended = new EngineError({ message: `${why} Reload the page to go on.` });
    this.#worker.terminate();
    for (const { reject } of this.#waiting.values()) reject(this.#ended);
    this.#waiting.clear();
  }
}
