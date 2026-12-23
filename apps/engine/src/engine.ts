import { randomBytes } from 'node:crypto';
import { SystemClock, inUtc } from '@pb/adapters';
import type { Clock } from '@pb/adapters';
import { createLogger } from '@pb/api/dist/common/logging.js';
import type { Logger } from '@pb/api/dist/common/logging.js';
import { buildRuntime } from '@pb/api/dist/composition.js';
import { loadConfig } from '@pb/api/dist/config.js';
import { knowsTimeZone, loadMigrations } from '@pb/db';
import type { DbHandle } from '@pb/db';
import { openBook, packBook, readBook } from './book-file.js';
import type { OpenBookOptions } from './book-file.js';
import { connectionsOf, filesAt } from './connections.js';
import type { FilePort } from './connections.js';
import { asSaid, letGo, whileRunning } from './database.js';
import { Lane } from './lane.js';
import { loadMadeUp } from './made-up.js';
import { privateModule, ROUTES_OFF } from './off-here.js';
import { createPageApp } from './page-app.js';
import type { PageApp } from './page-app.js';
import { lookAtTables } from './planner.js';
import type { EngineRequest, EngineResponse, EngineStart, Seat, Team } from './protocol.js';
import { checkedSeat, seatIdentity, takeSeat } from './seats.js';

/** What the engine is put together from where it runs: the worker of a page, or a test. */
export interface EngineParts extends OpenBookOptions {
  /** The folder the configuration is read from; in the worker it is in memory. */
  configDir: string;
  files?: FilePort;
  logger?: Logger;
  clock?: Clock;
}

interface OpenedBook {
  db: DbHandle;
  app: PageApp;
}
type OpenAnother = (book: Uint8Array | null, team: Team | null) => Promise<OpenedBook>;

/**
 * The API over a book, for one seat of the private area (decision 0041, D1). It runs under
 * production's rules: every connection is real or says it is absent, and nothing is a stand-in
 * (rule 13).
 */
export class Engine {
  readonly #lane = new Lane();
  readonly #open: OpenAnother;
  readonly #seat: Seat;
  readonly #logger: Logger;
  #opened: OpenedBook;

  private constructor(
    opened: OpenedBook,
    open: OpenAnother,
    seat: Seat,
    logger: Logger,
    /** The last migration of this version: every book that is open is at it. */
    readonly migration: string,
  ) {
    this.#seat = seat;
    this.#opened = opened;
    this.#open = open;
    this.#logger = logger;
  }

  static async start(input: EngineStart, parts: EngineParts): Promise<Engine> {
    const seat = checkedSeat(input.seat);
    const migrations = parts.migrations ?? loadMigrations();
    const logger = parts.logger ?? createLogger('warn');
    const files = parts.files ?? filesAt(input.filesUrl, seat.id);
    const open = async (
      book: Uint8Array | null,
      team: Team | null,
      prepare?: (db: DbHandle) => Promise<void>,
    ): Promise<OpenedBook> => {
      const db = await openBook(book, { ...parts, migrations });
      try {
        return await whileRunning(db, async () => {
          await prepare?.(db);
          await takeSeat(db, seat, team);
          await lookAtTables(db);
          return { db, app: await appOver(db, seat, { ...parts, files, logger }) };
        });
      } catch (error) {
        await letGo(db);
        throw error;
      }
    };
    const { dataset } = input;
    const opened = await open(
      input.book,
      input.team ?? null,
      dataset === undefined ? undefined : (db) => loadMadeUp(db, dataset),
    );
    return new Engine(opened, open, seat, logger, migrations.at(-1)?.id ?? '');
  }

  /** Rejects only when there is no answer: the database stopped, and with it this engine's book. */
  request(input: EngineRequest): Promise<EngineResponse> {
    return this.#lane.together(() => {
      const { app, db } = this.#opened;
      return whileRunning(db, async () => {
        const answer = await app.handle(input);
        // What a request wrote stands whether or not the database then looks at its tables.
        if (input.method !== 'GET')
          await lookAtTables(db).catch((error: unknown) => {
            this.#logger.warn({ err: error }, 'the tables were not looked at after a write');
          });
        return answer;
      });
    });
  }

  /**
   * The whole book as a file. It waits for the requests before it: one that is half done has
   * its key stored and no answer yet, and would be refused for ever if it were saved like that.
   */
  async book(): Promise<Uint8Array> {
    try {
      return await packBook(await this.#lane.alone(() => readBook(this.#opened.db)));
    } catch (error) {
      throw asSaid(error);
    }
  }

  /** Opens another book in place of this one, with the team in it. One that is refused changes nothing. */
  reopen(book: Uint8Array | null, team: Team | null = null): Promise<void> {
    return this.#lane.alone(async () => {
      const before = this.#opened;
      this.#opened = await this.#open(book, team);
      await this.#close(before);
    });
  }

  /** Somebody joined the team, left it or has another name: the open book has them as they are now. */
  team(team: Team): Promise<void> {
    return this.#lane.alone(() => {
      const { db } = this.#opened;
      return whileRunning(db, () => takeSeat(db, this.#seat, team));
    });
  }

  /** Ends the engine once everything asked of it is answered. */
  close(): Promise<void> {
    return this.#lane.alone(() => this.#close(this.#opened));
  }

  /** The book is left behind either way; one that does not close is said to the log, not to the person. */
  async #close({ app, db }: OpenedBook): Promise<void> {
    try {
      await app.close();
      await db.close();
    } catch (error) {
      this.#logger.warn({ err: error }, 'the book before this one did not close');
    }
  }
}

async function appOver(
  db: DbHandle,
  seat: Seat,
  { configDir, clock: here = new SystemClock(), files, logger }: EngineParts & { files: FilePort },
): Promise<PageApp> {
  // A browser can know a place that the database it brings does not. The days are then those of
  // UTC, as they were before the portal knew where it is, and nobody is kept out of their book.
  const clock = (await knowsTimeZone(db, here.zone)) ? here : inUtc(here);
  const config = loadConfig({
    NODE_ENV: 'production',
    PB_MOCK_IDENTITY: 'false',
    PB_CONFIG_DIR: configDir,
  });
  const runtime = await buildRuntime(config, {
    db,
    clock,
    adapters: connectionsOf({ identity: seatIdentity(db, seat), files, clock }),
    ...(logger === undefined ? {} : { logger }),
    // Production does not start without a key for bank details. This one is made for that and
    // forgotten: nothing here is sealed with it (off-here.ts).
    env: { PB_FIELD_KEY_HEX: randomBytes(32).toString('hex') },
  });
  return createPageApp(runtime, { module: privateModule(runtime), answeredFirst: ROUTES_OFF });
}
