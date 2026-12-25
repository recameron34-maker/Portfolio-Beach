import { API_PREFIX } from '@pb/contracts';
import type { Engine, EngineRequest, EngineResponse, Seat, Team } from './engine.js';
import { decidesOn, jsonOf, putOnTop, replaces, requestNow, withNewIds, worked } from './replay.js';
import type { Change, Ids, LostChange, Records } from './replay.js';
import { NotOpenedError } from './rescue.js';
import { RefusedError, SignedOutError, UnreachableError } from './server.js';
import type { FirmLogo, PortalState, PrivateServer, SavedBook } from './server.js';
import { noteOf, subjectOf } from './what.js';

/**
 * Between the page, the engine in this browser and the private store (decision 0041, D3): every
 * request of the page runs in the engine, and every change is saved to the store a moment later.
 *
 * Two people can work at once. A save says which version it was made from; when someone saved in
 * between, this page opens their version, puts its own unsaved changes on top in the order they
 * were made, and says which of them no longer apply. Nothing of the book is kept on the computer:
 * while the store cannot be reached, changes wait in this tab.
 */

export type Trouble =
  /**
   * The sign-in ended: the page is covered until the person signs in again. `away`: the store did
   * not answer when it was last asked whether they had.
   */
  | { kind: 'signed-out'; away?: true }
  /** Someone else signed in from this browser. */
  | { kind: 'someone-else'; name: string; away?: true }
  /**
   * What is sent does not arrive: changes wait, and saving is tried again by itself. `why` is one
   * sentence, `tries` how many tries in a row came to nothing with changes waiting. `isSave`: the
   * store answered a moment before and only the save did not get through, as behind a network
   * that stops uploads.
   */
  | { kind: 'unreachable'; why: string; tries: number; isSave: boolean }
  /** The store will not take the save; its own sentence. */
  | { kind: 'refused'; message: string }
  /** The engine stopped and could not be started again. */
  | { kind: 'stopped'; message: string };

/** Whether nothing of the book may stay readable: nobody is signed in, or somebody else is. */
export const isLocked = (
  trouble: Trouble | null,
): trouble is Extract<Trouble, { kind: 'signed-out' | 'someone-else' }> =>
  trouble?.kind === 'signed-out' || trouble?.kind === 'someone-else';

/** Another version was opened under the page. */
export interface News {
  /** Null when it is the same version, opened again because the engine had stopped. */
  book: SavedBook | null;
  /** How many unsaved changes of this page were put on top of it. */
  kept: number;
  lost: LostChange[];
}

export interface DeskView {
  seat: Seat;
  organization: string;
  logo: FirmLogo | null;
  /** The number of changes to the logos of sponsors and companies, by the store's word. */
  logos: number;
  /** The saved version this page stands on; null before the first save. */
  book: SavedBook | null;
  unsaved: number;
  saving: boolean;
  /** The save under way takes longer than most: worth a word, and no trouble yet. */
  slow: boolean;
  trouble: Trouble | null;
  news: News | null;
  /** When the sign-in ends, by this computer's clock. */
  until: number;
}

export interface DeskOptions {
  server: PrivateServer;
  /** Makes an engine that is not started yet; again when the first one stopped. */
  makeEngine: () => Promise<Engine>;
  /**
   * Another version is open, without the changes in `lost`: the page reads everything again, with
   * the ids that changed. Resolves when it shows what it read.
   */
  onNewBook: (ids: Ids, lost: readonly LostChange[]) => Promise<void> | void;
}

/** The pause after the last change before it is saved, and the longest a change waits for it. */
export const PAUSE_MS = 1_500;
export const LONGEST_WAIT_MS = 10_000;
/** How often the page asks for the sign-in and for a newer version. */
export const CHECK_MS = 45_000;
/** The waits between tries while the store cannot be reached. */
const TRIES_MS = [5_000, 10_000, 20_000, 40_000, 60_000] as const;
/** After this long a save on its way says that it takes its time. */
export const SLOW_MS = 20_000;
/** How long a person needs to see that the figures on the page are other ones. */
export const SEEN_MS = 1_000;
/** The longest a book waits for the names of the team: it opens without them as well. */
export const NAMES_WAIT_MS = 5_000;
/** An engine that stops again and again, each time within a minute, is not started a fourth time. */
const STEADY_MS = 60_000;
const MOST_STOPS = 3;

const STOPPED = 'The portal has stopped in this tab. The notice at the top says how to go on.';
const STARTS_AGAIN = 'The portal stopped in this tab and starts again by itself.';
const NOT_DONE = `${STARTS_AGAIN} This was not done: try it again in a moment.`;
/** Going back, or a copy: the store may have taken it before the engine stopped. */
const LOOK_FIRST = `${STARTS_AGAIN} Look at the saved versions before you do this again.`;
const KEEPS_STOPPING =
  'The portal keeps stopping in this tab, which may have too little memory. Close other tabs and programs, then try again.';
const NOT_SAVED_YET = 'Your last changes are not saved yet. Try again when they are.';
const NOT_SEEN_YET =
  'A newer version was opened a moment ago, so this was not done. Look at it and do it again.';

/** A file is sent there to be read and compared, again for every answer about it. Nothing is written. */
const READINGS = `${API_PREFIX}/book/readings`;
const isWrite = ({ method, path }: EngineRequest): boolean =>
  method !== 'GET' && method !== 'HEAD' && path !== READINGS;

function sameBytes(a: Uint8Array | null, b: Uint8Array): boolean {
  return a !== null && a.length === b.length && a.every((byte, index) => byte === b[index]);
}

/**
 * Who is on the team by the store's word now, for the book that was read before this was asked:
 * names from before a book could be without somebody it holds, who would then count as gone. When
 * the store does not say, the names it gave last still tell who can be named.
 */
async function teamNow(server: PrivateServer, last: Team | null): Promise<Team | null> {
  let late: ReturnType<typeof setTimeout> | undefined;
  const names = await Promise.race([
    server.names().catch(() => null),
    new Promise<null>((resolve) => {
      late = setTimeout(() => {
        resolve(null);
      }, NAMES_WAIT_MS);
    }),
  ]);
  clearTimeout(late);
  if (names !== null) return { names, current: true };
  return last === null ? null : { ...last, current: false };
}

/** Somebody else is signed in from this browser: nothing is read or saved under their name. */
class OtherSeatError extends Error {
  constructor(readonly seatName: string) {
    super(`This browser is signed in as ${seatName} now.`);
    this.name = 'OtherSeatError';
  }
}

/** The store answers questions, and a save did not get through to it. */
class SaveUnansweredError extends UnreachableError {}

interface Save {
  base: number;
  count: number;
  bytes: Uint8Array;
  note: string;
}

export class BookDesk {
  private state: DeskView;
  private readonly listeners = new Set<() => void>();
  private engine: Engine;
  /** The engine stopped, and no other one took its place yet. */
  private broken = false;
  private startedAt = Date.now();
  /** How often in a row an engine stopped soon after its start. */
  private stops = 0;
  /** A start of another engine waits for its turn. */
  private mendingSoon = false;
  private changes: Change[] = [];
  /** Changes on their way: waiting for their turn, or for the engine's answer. */
  private writing = 0;
  /** The save under way, or one whose answer never came: sent again as it was. */
  private sent: Save | null = null;
  /** The bytes of the version this page stands on, to see that a request changed nothing. */
  private standing: Uint8Array | null;
  private readonly ids: Ids = new Map();
  /** How often another version was opened under the page, and the last of them it showed. */
  private turns = 0;
  private shown = 0;
  /** Changes and copies of the book, one after another. */
  private line: Promise<unknown> = Promise.resolve();
  /** The book is not whole: resolves when it is. */
  private opening: Promise<void> | null = null;
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private waitingSince: number | null = null;
  private tries = 0;
  /** How often this person gave or took away the logo, to tell which answers are older than that. */
  private logoChanges = 0;
  private closed = false;

  private constructor(
    private readonly options: DeskOptions,
    engine: Engine,
    view: DeskView,
    standing: Uint8Array | null,
    /** Everybody on the team, as every book opened here has them on record (D50). */
    private team: Team | null,
  ) {
    this.engine = engine;
    this.state = view;
    this.standing = standing;
  }

  /** Signs in to the store, opens the newest book and starts the engine on it. */
  static async open(
    options: DeskOptions,
    onStep: (step: DeskStep) => void = () => undefined,
  ): Promise<BookDesk> {
    onStep({ step: 'signing-in' });
    const making = options.makeEngine();
    // Its failure is awaited below, after the store's answer: until then it is not "unhandled".
    making.catch(() => undefined);
    try {
      const state = await options.server.state();
      onStep({ step: 'reading', state });
      const opened = await options.server.open();
      const team = await teamNow(options.server, null);
      onStep({ step: 'starting', state });
      const engine = await making;
      const organization = state.organization ?? '';
      const starting = engine.start({
        seat: state.seat,
        team,
        organization,
        book: opened?.bytes ?? null,
        filesUrl: options.server.filesUrl,
      });
      await (opened === null
        ? starting
        : starting.catch((error: unknown) => {
            throw new NotOpenedError(state, opened.book, error);
          }));
      return new BookDesk(
        options,
        engine,
        {
          seat: state.seat,
          organization,
          logo: state.logo,
          logos: state.logos,
          book: opened?.book ?? null,
          unsaved: 0,
          saving: false,
          slow: false,
          trouble: null,
          news: null,
          until: Date.now() + state.remaining,
        },
        opened?.bytes ?? null,
        team,
      );
    } catch (error) {
      // Nobody uses this engine: left alone it would keep its memory for as long as the tab is open.
      void making.then(
        (engine) => {
          engine.stop();
        },
        () => undefined,
      );
      throw error;
    }
  }

  get view(): DeskView {
    return this.state;
  }
  get server(): PrivateServer {
    return this.options.server;
  }
  /** Changes that would be lost if this page closed now. */
  get waiting(): number {
    return this.closed || !this.maySave ? 0 : this.changes.length + this.writing;
  }
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private patch(change: Partial<DeskView>): void {
    this.state = { ...this.state, unsaved: this.changes.length, ...change };
    for (const listener of this.listeners) listener();
  }
  /** Runs after every change and copy before it, and before every one after it. */
  private alone<T>(work: () => Promise<T>): Promise<T> {
    const run = this.line.then(work);
    this.line = run.catch(() => undefined);
    return run;
  }
  /** Runs while the book is not whole: what the page asks meanwhile waits for the end of it. */
  private async unseen<T>(work: () => Promise<T>): Promise<T> {
    const before = this.opening;
    let whole = (): void => undefined;
    this.opening = new Promise((resolve) => {
      whole = resolve;
    });
    try {
      return await work();
    } finally {
      this.opening = before;
      whole();
    }
  }
  private get version(): number {
    return this.state.book?.version ?? 0;
  }
  private get maySave(): boolean {
    return this.state.seat.role !== 'reader';
  }

  /** A request of the page, answered by the engine. */
  async request(input: EngineRequest): Promise<EngineResponse> {
    if (this.state.trouble?.kind === 'stopped') throw new Error(STOPPED);
    if (isWrite(input)) return this.write(input);
    await this.whole();
    return this.asked((engine) => engine.request(requestNow(input, this.ids)), STARTS_AGAIN);
  }
  private async whole(): Promise<void> {
    while (this.opening !== null) await this.opening;
  }
  private async write(input: EngineRequest): Promise<EngineResponse> {
    const { shown } = this;
    this.writing += 1;
    try {
      if (this.opening !== null) await this.whole();
      return await this.alone(async () => {
        // The page did not show this version yet: the person decided about figures that may be
        // other ones.
        if (shown !== this.turns && replaces(input)) throw new Error(NOT_SEEN_YET);
        const request = requestNow(input, this.ids);
        const answer = await this.asked((engine) => engine.request(request), NOT_DONE);
        if (worked(answer) && this.maySave) {
          this.changes.push({
            request,
            answer: jsonOf(answer.body),
            subject: subjectOf(request.path),
          });
          this.waitingSince ??= Date.now();
          this.patch({});
          this.saveSoon();
        }
        return answer;
      });
    } finally {
      this.writing -= 1;
    }
  }
  /**
   * The engine answers everything it can, refusals included. No answer means that it stopped (the
   * tab ran out of memory). It is asked nothing more then: what it did without an answer counts
   * as not done.
   */
  private async ask<T>(question: (engine: Engine) => Promise<T>): Promise<T> {
    const { engine } = this;
    if (this.broken) throw new EngineStoppedError(null);
    try {
      return await question(engine);
    } catch (error) {
      if (engine === this.engine && !this.broken) {
        this.broken = true;
        this.stops = Date.now() - this.startedAt < STEADY_MS ? this.stops + 1 : 1;
      }
      throw new EngineStoppedError(error);
    }
  }
  /** The same for the page, which hears `words`: the engine is started again on what is saved. */
  private async asked<T>(question: (engine: Engine) => Promise<T>, words: string): Promise<T> {
    try {
      return await this.ask(question);
    } catch (error) {
      // One start for all who asked before it.
      if (!this.mendingSoon) {
        this.mendingSoon = true;
        void this.run(() => {
          this.mendingSoon = false;
          return this.mend();
        });
      }
      throw new Error(words, { cause: error });
    }
  }

  private saveSoon(): void {
    if (this.closed) return;
    const waited = this.waitingSince === null ? 0 : Date.now() - this.waitingSince;
    this.wake(Math.min(PAUSE_MS, Math.max(0, LONGEST_WAIT_MS - waited)));
  }
  private wake(after: number): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.saveNow();
    }, after);
  }

  /** One piece of work with the store at a time; a second caller waits for the first. */
  private run(work: () => Promise<void>): Promise<void> {
    const run = (async (): Promise<void> => {
      while (this.running !== null) await this.running;
      if (this.closed) return;
      const mine = work()
        .catch((error: unknown) => {
          if (error instanceof EngineStoppedError) return this.mend();
          throw error;
        })
        .catch((error: unknown) => {
          this.failed(error);
        });
      this.running = mine;
      await mine;
      this.running = null;
    })();
    return run;
  }
  /** Starts the engine again where it stopped: on what is saved, with the unsaved changes on top. */
  private async mend(): Promise<void> {
    if (!this.broken || this.closed) return;
    await this.unseen(async () => {
      await this.signedIn();
      if (this.stops > MOST_STOPS) throw new EngineStoppedError(new Error(KEEPS_STOPPING));
      // A save without an answer may have arrived. It is asked about first: its changes would be
      // put on top of themselves.
      if (this.sent !== null) await this.send(this.sent);
      if (this.broken) await this.bringIn();
      // Before the page reads: what it asks for may be what stops the engine.
      if (this.changes.length > 0) this.sent = await this.toSend();
    });
    await this.saveAll();
  }
  /** Asks who is signed in. The page is uncovered for its own person alone. */
  private async signedIn(): Promise<PortalState> {
    const { logoChanges } = this;
    const state = await this.server.state();
    if (state.seat.id !== this.state.seat.id) throw new OtherSeatError(state.seat.name);
    const { trouble } = this.state;
    // An answer to a question is no save: what waits is said until it is saved.
    const stays =
      trouble?.kind === 'stopped' ||
      ((trouble?.kind === 'refused' || trouble?.kind === 'unreachable') && this.changes.length > 0);
    this.patch({
      until: Date.now() + state.remaining,
      trouble: stays ? trouble : null,
      // What this person did with it while the answer was on its way is newer than the answer.
      logo: this.logoChanges === logoChanges ? state.logo : this.state.logo,
      logos: state.logos,
    });
    return state;
  }

  /** Saves what is not saved yet. Resolves when it is, or when the view says why it is not. */
  saveNow(): Promise<void> {
    return this.run(async () => {
      // What the engine still works on is saved with the rest.
      await this.line;
      if (this.changes.length === 0) return;
      if (this.broken) return this.mend();
      await this.signedIn();
      await this.saveAll();
    });
  }
  private async saveAll(): Promise<void> {
    if (this.changes.length === 0) return;
    const late = setTimeout(() => {
      this.patch({ slow: true });
    }, SLOW_MS);
    try {
      while (this.changes.length > 0) {
        this.patch({ saving: true });
        this.sent ??= await this.toSend();
        await this.send(this.sent);
      }
      this.tries = 0;
      this.patch({ trouble: null });
    } finally {
      clearTimeout(late);
      this.patch({ saving: false, slow: false });
    }
  }
  /** The book as it is once every change before this moment is in it. */
  private toSend(): Promise<Save> {
    return this.alone(async () => ({
      base: this.version,
      count: this.changes.length,
      note: noteOf(this.changes.map((change) => change.subject)),
      bytes: await this.ask((engine) => engine.book()),
    }));
  }
  /** Sends one save, and opens the newer version when someone saved in between. */
  private async send({ base, count, bytes, note }: Save): Promise<void> {
    let answer: { saved: SavedBook | null; newest: SavedBook | null };
    try {
      // A request can end well and change nothing (a trial reading of a file).
      answer = sameBytes(this.standing, bytes)
        ? { saved: this.state.book, newest: this.state.book }
        : await this.server.save(base, bytes, note);
    } catch (error) {
      if (error instanceof UnreachableError)
        throw new SaveUnansweredError(error.message, { cause: error });
      // A save that was refused did not arrive: the next one takes the book as it is by then.
      this.sent = null;
      throw error;
    }
    this.sent = null;
    if (answer.saved !== null) {
      this.changes.splice(0, count);
      this.standing = bytes;
      this.waitingSince = this.changes.length === 0 ? null : Date.now();
      this.tries = 0;
      const { trouble } = this.state;
      this.patch({ book: answer.saved, trouble: trouble?.kind === 'stopped' ? trouble : null });
    }
    if ((answer.newest?.version ?? 0) !== this.version) await this.bringIn();
  }

  private failed(error: unknown): void {
    if (this.closed) return;
    if (error instanceof SignedOutError) this.patch({ trouble: { kind: 'signed-out' } });
    else if (error instanceof OtherSeatError)
      this.patch({ trouble: { kind: 'someone-else', name: error.seatName } });
    else if (error instanceof RefusedError)
      this.patch({ trouble: { kind: 'refused', message: error.message } });
    else if (error instanceof UnreachableError) {
      const { trouble } = this.state;
      if (this.changes.length > 0) {
        this.wake(TRIES_MS[Math.min(this.tries, TRIES_MS.length - 1)] ?? 60_000);
        this.tries += 1;
      }
      // No answer says nothing about the sign-in: a covered page stays covered.
      if (isLocked(trouble)) this.patch({ trouble: { ...trouble, away: true } });
      else if (trouble?.kind !== 'stopped')
        this.patch({
          trouble: {
            kind: 'unreachable',
            why: error.message,
            tries: this.tries,
            isSave: error instanceof SaveUnansweredError,
          },
        });
    } else {
      const message =
        error instanceof EngineStoppedError
          ? error.message
          : 'Something went wrong while saving. Try again.';
      this.patch({ trouble: { kind: 'stopped', message } });
    }
  }

  /** Asks whether the sign-in still holds and whether someone saved; brings in what they saved. */
  check(): Promise<void> {
    // The sign-in has run out by this computer's clock: the page is covered before the store is
    // asked, because a computer that slept may have no connection yet.
    if (Date.now() >= this.state.until && !isLocked(this.state.trouble))
      this.patch({ trouble: { kind: 'signed-out' } });
    return this.run(async () => {
      if (this.broken && this.state.trouble?.kind !== 'stopped') return this.mend();
      const { book } = await this.signedIn();
      const { trouble } = this.state;
      if (trouble?.kind === 'stopped') return;
      if (this.changes.length > 0) {
        if (trouble === null || trouble.kind === 'unreachable') await this.saveAll();
      } else if ((book?.version ?? 0) !== this.version) await this.bringIn();
    });
  }

  /** Another try at what stopped or was refused, because the person asks for it. */
  tryAgain(): Promise<void> {
    this.stops = 0;
    this.patch({ trouble: null });
    return this.check();
  }

  /**
   * Opens the newest version and puts the unsaved changes on top. `own` is the version this
   * person made just now, which is no news to them.
   */
  private async bringIn(own?: number): Promise<void> {
    const opened = await this.server.open();
    this.team = await teamNow(this.server, this.team);
    const version = opened?.book.version ?? 0;
    // The same version again: only the engine is another one.
    const same = version === this.version;
    const open = async (): Promise<{ kept: Change[]; lost: LostChange[]; ids: Ids }> => {
      const decided = new Map(
        this.changes.flatMap(({ request }) =>
          decidesOn(request).map((address) => [address, request.headers] as const),
        ),
      );
      const then: Records =
        same || decided.size === 0 ? new Map() : await this.openWith(this.standing, decided);
      const result = await putOnTop(
        this.changes,
        then,
        () => this.openWith(opened?.bytes ?? null, decided),
        (request) => this.ask((engine) => engine.request(request)),
      );
      // Only now: had the engine stopped on the way, every change would still be waiting.
      this.sent = null;
      this.standing = opened?.bytes ?? null;
      this.changes = result.kept;
      for (const [old, id] of this.ids) this.ids.set(old, withNewIds(id, result.ids));
      for (const [old, id] of result.ids) this.ids.set(old, id);
      if (!same) this.turns += 1;
      return result;
    };
    const { kept, lost, ids } = await this.unseen(() => this.alone(open));
    const { news, trouble } = this.state;
    const book = opened?.book ?? null;
    this.patch({
      book,
      trouble: trouble?.kind === 'stopped' ? null : trouble,
      news:
        lost.length === 0 && (same || version === own)
          ? news
          : {
              book: same ? null : book,
              kept: kept.length,
              lost: [...(news?.lost ?? []), ...lost],
            },
    });
    const { turns } = this;
    void Promise.resolve(this.options.onNewBook(ids, lost)).then(() => {
      setTimeout(() => {
        this.shown = turns;
      }, SEEN_MS);
    });
  }
  /** Opens a version, and reads the records at these addresses in it: those that are there. */
  private async openWith(
    book: Uint8Array | null,
    addresses: ReadonlyMap<string, EngineRequest['headers']>,
  ): Promise<Records> {
    await this.openInEngine(book);
    const records = new Map<string, unknown>();
    for (const [path, headers] of addresses) {
      const answer = await this.ask((engine) =>
        engine.request({ method: 'GET', path, headers, body: null }),
      );
      if (worked(answer)) records.set(path, jsonOf(answer.body));
    }
    return records;
  }
  /** Opens a version in the engine, or in a new engine when the last one stopped. */
  private async openInEngine(book: Uint8Array | null): Promise<void> {
    try {
      if (!this.broken) return await this.engine.reopen(book, this.team);
      this.engine.stop();
      this.engine = await this.options.makeEngine();
      await this.engine.start({
        seat: this.state.seat,
        team: this.team,
        organization: this.state.organization,
        book,
        filesUrl: this.server.filesUrl,
      });
      this.broken = false;
      this.startedAt = Date.now();
    } catch (error) {
      this.broken = true;
      throw new EngineStoppedError(error);
    }
  }
  dismissNews(): void {
    this.patch({ news: null });
  }

  /**
   * Somebody joined the team, left it or has another name, which was done here: the open book has
   * them as they are now. By itself that is nothing to save: it goes in with the next change.
   */
  teamChanged(): Promise<void> {
    return this.run(async () => {
      const team = await teamNow(this.server, this.team);
      this.team = team;
      if (team !== null) await this.alone(() => this.ask((engine) => engine.team(team)));
    });
  }

  /** Puts the firm's name right (the owner). */
  async nameFirm(organization: string): Promise<void> {
    await this.server.nameFirm(organization);
    this.patch({ organization });
  }

  /** Gives the firm's logo, or takes it away (the owner). It is no part of the book. */
  async changeLogo(picture: Blob | null): Promise<void> {
    const logo = await this.server.changeLogo(picture);
    this.logoChanges += 1;
    this.patch({ logo });
  }

  /** The book as it stands in this tab, saved or not. */
  copy(): Promise<Uint8Array> {
    return this.alone(() => this.asked((engine) => engine.book(), NOT_DONE));
  }

  /** Makes an earlier version the newest again (the owner). What is not saved yet is saved first. */
  goBack(version: number): Promise<void> {
    return this.onceSaved(async () => {
      const { saved } = await this.server.restore(version, this.version);
      await this.bringIn(saved?.version);
      if (saved === null)
        throw new RefusedError(
          'Someone saved a moment ago. Look at the list again, then choose the version.',
        );
    });
  }

  /** Opens a downloaded copy and makes it the newest version (the owner). */
  bringCopy(bytes: Uint8Array, fileName: string): Promise<void> {
    return this.onceSaved(async () => {
      await this.tryCopy(bytes);
      const { saved } = await this.server.save(this.version, bytes, `Opened the copy ${fileName}`);
      await this.bringIn(saved?.version);
      if (saved === null)
        throw new RefusedError(
          'Someone saved a moment ago, so the copy was not opened. Try again.',
        );
    });
  }
  /** Sees whether a file is a copy of a book. The page stays on its own book until the store has it. */
  private tryCopy(bytes: Uint8Array): Promise<void> {
    const work = async (): Promise<void> => {
      if (this.changes.length > 0) throw new RefusedError(NOT_SAVED_YET);
      if (this.broken) await this.openInEngine(this.standing);
      const refusal = await this.engine.reopen(bytes).then(
        () => null,
        (error: unknown) =>
          error instanceof Error ? error.message : 'This file is not a copy of a book.',
      );
      await this.openInEngine(this.standing);
      if (refusal !== null) throw new RefusedError(refusal);
    };
    return this.unseen(() => this.alone(work));
  }
  /** Work with the versions, once everything is saved. What stops it is said where it was asked. */
  private async onceSaved(work: () => Promise<void>): Promise<void> {
    await this.saveNow();
    let stopped: { by: unknown } | null = null;
    await this.run(async () => {
      try {
        if (this.changes.length > 0) throw new RefusedError(NOT_SAVED_YET);
        await this.signedIn();
        await work();
      } catch (error) {
        stopped = { by: error };
        // A refusal is about what was asked for; anything else is about the whole page.
        if (!(error instanceof RefusedError)) throw error;
      }
    });
    if (stopped === null) return;
    const { by } = stopped as { by: unknown };
    throw by instanceof EngineStoppedError ? new Error(LOOK_FIRST, { cause: by }) : by;
  }

  /** The page is leaving: nothing is saved or asked from here on. */
  close(): void {
    this.closed = true;
    if (this.timer !== null) clearTimeout(this.timer);
    this.engine.stop();
  }
}

/** What the start is doing, for the page that waits for it. */
export type DeskStep =
  | { step: 'signing-in' }
  | { step: 'reading' | 'starting'; state: Awaited<ReturnType<PrivateServer['state']>> };

/** The engine gave no answer; the message is its own when it is one for a person. */
class EngineStoppedError extends Error {
  constructor(cause: unknown) {
    super(
      cause instanceof Error && cause.message !== ''
        ? cause.message
        : 'Try again, or reload the page.',
      { cause },
    );
    this.name = 'EngineStoppedError';
  }
}
