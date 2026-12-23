import type { Harness } from './harness.js';

/*
 * What a step asks of the database, statement by statement (decision 0041, D30). A cost that grows
 * with the rows of a book shows here as a number, on a busy machine as on a quiet one.
 */

interface Asks {
  query: (text: string, ...rest: unknown[]) => Promise<unknown>;
}
interface Client {
  transaction: (run: (tx: Asks) => Promise<unknown>) => Promise<unknown>;
}

/** Every statement of the transactions a step runs, in the order they were asked. */
export async function askedBy(h: Harness, step: () => Promise<unknown>): Promise<string[]> {
  const { $client: client } = h.runtime.db.db as unknown as { $client: Client };
  const asked: string[] = [];
  const begin = client.transaction.bind(client);
  client.transaction = (run) =>
    begin((tx) =>
      run(
        new Proxy(tx, {
          get: (of, key: keyof Asks) =>
            key === 'query'
              ? (text: string, ...rest: unknown[]) => {
                  asked.push(text);
                  return of.query(text, ...rest);
                }
              : Reflect.get(of, key),
        }),
      ),
    );
  try {
    await step();
  } finally {
    client.transaction = begin;
  }
  return asked;
}
