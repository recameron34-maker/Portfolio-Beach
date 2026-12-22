import type { Engine, SeatRole } from './engine.js';
import { RefusedError } from './server.js';
import type { PortalState, PrivateServer, SavedBook } from './server.js';

/** The newest version came whole from the store, and the portal could not start on it. */
export class NotOpenedError extends Error {
  constructor(
    readonly state: PortalState,
    readonly book: SavedBook,
    cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : '', { cause });
    this.name = 'NotOpenedError';
  }
}

export interface RescueParts {
  server: PrivateServer;
  makeEngine: () => Promise<Engine>;
  state: PortalState;
  /** The version that did not open. */
  book: SavedBook;
  /** Why it did not, in words. */
  why: string;
}

/**
 * What can still be done when the newest version does not open and there is no portal to ask: the
 * versions before it are in the store, and the owner may go back to one (decision 0041, D3).
 */
export class Rescue {
  constructor(private readonly parts: RescueParts) {}

  get server(): PrivateServer {
    return this.parts.server;
  }
  get book(): SavedBook {
    return this.parts.book;
  }
  get why(): string {
    return this.parts.why;
  }
  get role(): SeatRole {
    return this.parts.state.seat.role;
  }

  /**
   * Makes an earlier version the newest one, but only once it has opened here: when it does not
   * either, the fault is not in the newest version, and going back would help nobody. What someone
   * else saved in the meantime stays the newest, and is what the portal opens next.
   */
  async goBack(version: number): Promise<void> {
    const { server, makeEngine, state, book } = this.parts;
    const opened = await server.open(version);
    if (opened === null) throw new RefusedError('This version is no longer kept.');
    const engine = await makeEngine();
    try {
      await engine.start({
        seat: state.seat,
        organization: state.organization ?? '',
        book: opened.bytes,
        filesUrl: server.filesUrl,
      });
    } catch {
      throw new RefusedError(
        `Version ${String(version)} does not open here either, so nothing was changed. The fault is then more likely in the portal or in this browser than in your records: try another browser or computer.`,
      );
    } finally {
      engine.stop();
    }
    await server.restore(version, book.version);
  }
}
