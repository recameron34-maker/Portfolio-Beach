/*
 * The modules of Node that Nest takes one name from: async_hooks, http, module, os, perf_hooks
 * and tls. All but the first and the clock are for a server, or for a package loaded by name.
 */

/** A page follows no request through its steps, so a step is run as it is. */
export class AsyncResource {
  constructor(readonly type: string) {}

  runInAsyncScope<Given extends unknown[], Answer>(
    run: (...given: Given) => Answer,
    self?: unknown,
    ...given: Given
  ): Answer {
    return run.apply(self, given);
  }
}

export const performance = globalThis.performance;

/** The words Nest's own filter has for a status; the API's filter has its own. */
export const STATUS_CODES: Readonly<Record<number, string>> = {};

export const platform = (): string => 'browser';

export class Server {}

export const createRequire =
  (_from: string | URL) =>
  (name: string): never => {
    throw new Error(`${name} is not part of this build.`);
  };
