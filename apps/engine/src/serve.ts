import { BookRefusal } from './book-file.js';
import type { Engine } from './engine.js';
import type {
  EngineAnswers,
  EngineAsk,
  EngineProblem,
  EngineStart,
  EngineWord,
} from './protocol.js';

/** The worker's side of the conversation: the worker itself, or one end of a channel in a test. */
export interface EnginePort {
  onmessage: ((event: MessageEvent<EngineAsk>) => void) | null;
  postMessage(word: EngineWord, transfer: Transferable[]): void;
}

/** Starts the engine; calls `opening` once its own files are there and the book is next. */
export type StartEngine = (input: EngineStart, opening: () => void) => Promise<Engine>;

const problemOf = (error: unknown): EngineProblem => ({
  message: error instanceof Error ? error.message : String(error),
  ...(error instanceof BookRefusal ? { reason: error.reason } : {}),
});

/** Answers the page: the other end of EngineClient (client.ts). */
export function serveEngine(port: EnginePort, start: StartEngine): void {
  let engine: Promise<Engine> | null = null;
  const started = (): Promise<Engine> =>
    engine ?? Promise.reject(new Error('The portal has not been started in this page.'));

  const answerTo = async (ask: EngineAsk): Promise<EngineAnswers[keyof EngineAnswers]> => {
    switch (ask.ask) {
      case 'start': {
        if (engine !== null) throw new Error('The portal is started in this page already.');
        const starting = start(ask.input, () => port.postMessage({ step: 'opening' }, []));
        engine = starting;
        // A book that is refused is no end: the page may start again with an earlier version.
        starting.catch(() => (engine = null));
        return { migration: (await starting).migration };
      }
      case 'request': {
        const { status, headers, body } = await (await started()).request(ask.input);
        // Its own copy, because the memory that is handed over is gone for whoever else looks at it.
        return { status, headers, body: new Uint8Array(body) };
      }
      case 'book':
        return (await started()).book();
      case 'reopen':
        await (await started()).reopen(ask.book, ask.team);
        return null;
      case 'team':
        await (await started()).team(ask.team);
        return null;
    }
  };

  port.onmessage = ({ data: ask }) => {
    answerTo(ask)
      .then((answer) => {
        const bytes =
          answer instanceof Uint8Array ? answer : answer && 'body' in answer && answer.body;
        port.postMessage({ id: ask.id, answer }, bytes ? [bytes.buffer] : []);
      })
      // Also for an answer that could not be handed over: the page waits for one or the other.
      .catch((error: unknown) => port.postMessage({ id: ask.id, problem: problemOf(error) }, []));
  };
}
