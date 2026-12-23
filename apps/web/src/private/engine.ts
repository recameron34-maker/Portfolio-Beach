import { EngineClient } from '@pb/engine/client';
import type { EngineStart } from '@pb/engine/protocol';
import { z } from 'zod';
import { SignedOutError, UnreachableError } from './server.js';

export type {
  EngineRequest,
  EngineResponse,
  EngineStart,
  Seat,
  SeatRole,
  Team,
} from '@pb/engine/protocol';

/**
 * The engine as the page sees it (decision 0041, D1): the whole API and its database in a web
 * worker, spoken to through these calls. Tests provide a small one.
 */
export interface Engine extends Pick<
  EngineClient,
  'request' | 'book' | 'reopen' | 'team' | 'stop'
> {
  start(input: EngineStart): Promise<unknown>;
}

const manifest = z.object({ worker: z.string().min(1) });

/** Where the worker's program is: scripts/build-private.mjs names it by its content. */
async function findProgram(): Promise<URL> {
  const address = new URL('engine/manifest.json', document.baseURI);
  try {
    const answer = await fetch(address, { cache: 'no-store' });
    if (answer.status === 401) throw new SignedOutError();
    if (!answer.ok) throw new Error(`The site answered ${String(answer.status)}.`);
    return new URL(manifest.parse(await answer.json()).worker, address);
  } catch (error) {
    if (error instanceof SignedOutError) throw error;
    throw new UnreachableError(
      'The portal could not be loaded. Check your connection, then try again.',
    );
  }
}

/** The program these pages were built with: a later release may already be on the site. */
let program: URL | undefined;

export async function createEngine(): Promise<Engine> {
  program ??= await findProgram();
  return new EngineClient(new Worker(program, { type: 'module' }));
}
