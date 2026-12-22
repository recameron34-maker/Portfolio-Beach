import type { Engine, EngineRequest, EngineResponse, Seat } from './engine.js';
import { jsonOf, noteIds, withNewIds } from './replay.js';
import type { Ids } from './replay.js';
import { RefusedError, SignedOutError, UnreachableError } from './server.js';
import type { PrivateServer, SavedBook } from './server.js';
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

/** A change waiting to be saved: the request, and what the engine answered. */
interface Change {
  request: EngineRequest;
  answer: unknown;
  subject: string;
}

export type Trouble =
  /** The sign-in ended: the page is covered until the person signs in again. */
  | { kind: 'signed-out' }
  /** Someone else signed in from this browser. */
  | { kind: 'someone-else'; name: string }
  /** The store cannot be reached: changes wait, and saving is tried again by itself. */
  | { kind: 'unreachable' }
  /** The store will not take the save; its own sentence. */
  | { kind: 'refused'; message: string }
  /** The engine stopped and could not be started again. */
  | { kind: 'stopped'; message: string };

export interface LostChange {
  what: string;
  why: string;
}

/** Another version was opened under the page. */
export interface News {
  book: SavedBook;
  /** How many unsaved changes of this page were put on top of it. */
  kept: number;
  lost: LostChange[];
}

export interface DeskView {
  seat: Seat;
  organization: string;
  /** The saved version this page stands on; null before the first save. */
  book: SavedBook | null;
  unsaved: number;
  saving: boolean;
  trouble: Trouble | null;
  news: News | null;
  /** When the sign-in ends, by this computer's clock. */
  until: number;
}

export interface DeskOptions {
  server: PrivateServer;
  /** Makes an engine that is not started yet; again when the first one stopped. */
  makeEngine: () => Promise<Engine>;
  /** Another version is open: the page reads everything again, with the ids that changed. */
  onNewBook: (ids: Ids) => void;
}

/** The pause after the last change before it is saved, and the longest a change waits for it. */
export const PAUSE_MS = 1_500;
export const LONGEST_WAIT_MS = 10_000;
/** How often the page asks for the sign-in and for a newer version. */
export const CHECK_MS = 45_000;
/** The waits between tries while the store cannot be reached. */
const TRIES_MS = [5_000, 10_000, 20_000, 40_000, 60_000] as const;

const STOPPED = 'The portal stopped working in this tab.';
const FOLLOWED = 'It followed a change that no longer applies.';

const isWrite = (request: EngineRequest): boolean =>
  request.method !== 'GET' && request.method !== 'HEAD';
const worked = (answer: EngineResponse): boolean => answer.status >= 200 && answer.status < 300;

function sameBytes(a: Uint8Array | null, b: Uint8Array): boolean {
  return a !== null && a.length === b.length && a.every((byte, index) => byte === b[index]);
}
/** The API's own sentence for a refusal. */
function whyOf(answer: EngineResponse): string {
  const said = jsonOf(answer.body);
  if (typeof said === 'object' && said !== null) {
    const { detail, title } = said as { detail?: unknown; title?: unknown };
    if (typeof detail === 'string' && detail !== '') return detail;
    if (typeof title === 'string' && title !== '') return title;
  }
  return 'The portal refused it.';
}
const IDS = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const idsIn = (text: string): string[] => (text.match(IDS) ?? []).map((id) => id.toLowerCase());

export class BookDesk {
  private state: DeskView;
  private readonly listeners = new Set<() => void>();
  private engine: Engine;
  private changes: Change[] = [];
  /** The save under way, or one whose answer never came: sent again as it was. */
  private sent: { base: number; count: number; bytes: Uint8Array; note: string } | null = null;
  /** The bytes of the version this page stands on, to see that a request changed nothing. */
  private standing: Uint8Array | null;
  private readonly ids: Ids = new Map();
  /** Changes and copies of the book, one after another. */
  private line: Promise<unknown> = Promise.resolve();
  /** Another version is being opened: reads wait for it. */
  private opening: Promise<void> | null = null;
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private waitingSince: number | null = null;
  private tries = 0;
  private closed = false;

  private constructor(
    private readonly options: DeskOptions,
    engine: Engine,
    view: DeskView,
    standing: Uint8Array | null,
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
    const state = await options.server.state();
    onStep({ step: 'reading', state });
    const opened = await options.server.open();
    onStep({ step: 'starting', state });
    const engine = await making;
    const organization = state.organization ?? '';
    await engine.start({
      seat: state.seat,
      organization,
      book: opened?.bytes ?? null,
      filesUrl: options.server.filesUrl,
    });
    return new BookDesk(
      options,
      engine,
      {
        seat: state.seat,
        organization,
        book: opened?.book ?? null,
        unsaved: 0,
        saving: false,
        trouble: null,
        news: null,
        until: Date.now() + state.remaining,
      },
      opened?.bytes ?? null,
    );
  }

  get view(): DeskView {
    return this.state;
  }
  get server(): PrivateServer {
    return this.options.server;
  }
  /** Changes that would be lost if this page closed now. */
  get waiting(): number {
    return this.closed || !this.maySave ? 0 : this.changes.length;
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
  private get version(): number {
    return this.state.book?.version ?? 0;
  }
  private get maySave(): boolean {
    return this.state.seat.role !== 'reader';
  }

  /** A request of the page, answered by the engine. */
  async request(input: EngineRequest): Promise<EngineResponse> {
    const request = (): EngineRequest => ({
      ...input,
      path: withNewIds(input.path, this.ids),
      body: input.body === null ? null : withNewIds(input.body, this.ids),
    });
    if (this.state.trouble?.kind === 'stopped') throw new Error(STOPPED);
    if (!isWrite(input)) {
      while (this.opening !== null) await this.opening.catch(() => undefined);
      return this.asked(request());
    }
    return this.alone(async () => {
      const made = request();
      const answer = await this.asked(made);
      if (worked(answer)) {
        this.changes.push({
          request: made,
          answer: jsonOf(answer.body),
          subject: subjectOf(made.path),
        });
        this.waitingSince ??= Date.now();
        this.patch({});
        this.saveSoon();
      }
      return answer;
    });
  }
  private async asked(request: EngineRequest): Promise<EngineResponse> {
    const { engine } = this;
    try {
      return await engine.request(request);
    } catch (error) {
      // The engine answers every request it can, refusals included. No answer means that it
      // stopped (the tab ran out of memory): it is started again on what is saved.
      void this.run(() =>
        this.engine === engine ? Promise.reject(new EngineStoppedError(error)) : Promise.resolve(),
      );
      throw error;
    }
  }

  private saveSoon(): void {
    if (!this.maySave || this.closed) return;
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
        .catch(async (error: unknown) => {
          if (!(error instanceof EngineStoppedError)) throw error;
          // Once more, on a new engine: the changes are still here to be put on the saved book.
          await this.bringIn(true);
          await this.saveAll();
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

  /** Saves what is not saved yet. Resolves when it is, or when the view says why it is not. */
  saveNow(): Promise<void> {
    return this.run(() => this.saveAll());
  }
  private async saveAll(): Promise<void> {
    if (!this.maySave) return;
    try {
      while (this.changes.length > 0) {
        this.patch({ saving: true });
        this.sent ??= await this.alone(async () => ({
          base: this.version,
          count: this.changes.length,
          note: noteOf(this.changes.map((change) => change.subject)),
          bytes: await this.copied(),
        }));
        const { base, count, bytes, note } = this.sent;
        // A request can end well and change nothing (a trial reading of a file).
        const answer = sameBytes(this.standing, bytes)
          ? { saved: this.state.book, newest: this.state.book }
          : await this.server.save(base, bytes, note);
        this.sent = null;
        if (answer.saved !== null) {
          this.changes.splice(0, count);
          this.standing = bytes;
          this.waitingSince = this.changes.length === 0 ? null : Date.now();
          this.patch({ book: answer.saved });
        }
        if ((answer.newest?.version ?? 0) !== this.version) await this.bringIn();
      }
      this.tries = 0;
      this.patch({ trouble: this.withoutPassing() });
    } finally {
      this.patch({ saving: false });
    }
  }
  private async copied(): Promise<Uint8Array> {
    try {
      return await this.engine.book();
    } catch (error) {
      throw new EngineStoppedError(error);
    }
  }
  /** The trouble that an answer from the store does not clear. */
  private withoutPassing(): Trouble | null {
    return this.state.trouble?.kind === 'stopped' ? this.state.trouble : null;
  }

  private failed(error: unknown): void {
    if (error instanceof SignedOutError) {
      this.patch({ trouble: { kind: 'signed-out' } });
      return;
    }
    if (error instanceof RefusedError) {
      this.patch({ trouble: { kind: 'refused', message: error.message } });
      return;
    }
    if (error instanceof UnreachableError) {
      this.patch({ trouble: { kind: 'unreachable' } });
      if (this.changes.length > 0) {
        this.wake(TRIES_MS[Math.min(this.tries, TRIES_MS.length - 1)] ?? 60_000);
        this.tries += 1;
      }
      return;
    }
    const message =
      error instanceof EngineStoppedError ? error.message : 'Something went wrong while saving.';
    this.patch({ trouble: { kind: 'stopped', message } });
  }

  /** Asks whether the sign-in still holds and whether someone saved; brings in what they saved. */
  check(): Promise<void> {
    return this.run(async () => {
      if (this.state.trouble?.kind === 'stopped') return;
      const state = await this.server.state();
      if (state.seat.id !== this.state.seat.id) {
        this.patch({ trouble: { kind: 'someone-else', name: state.seat.name } });
        return;
      }
      const refused = this.state.trouble?.kind === 'refused' ? this.state.trouble : null;
      this.patch({ until: Date.now() + state.remaining, trouble: refused });
      if (this.changes.length > 0) {
        if (refused === null) await this.saveAll();
      } else if ((state.book?.version ?? 0) !== this.version) await this.bringIn();
    });
  }

  /**
   * Opens the newest version and puts the unsaved changes on top. `fresh` starts another engine
   * for it, when the one that ran stopped.
   */
  private async bringIn(fresh = false): Promise<void> {
    const opened = await this.server.open();
    const ids: Ids = new Map();
    const news = await this.alone(async () => {
      const waiting = this.changes;
      const opening = this.openInEngine(opened?.bytes ?? null, fresh);
      this.opening = opening;
      try {
        await opening;
      } catch (error) {
        throw new EngineStoppedError(error);
      } finally {
        this.opening = null;
      }
      const kept: Change[] = [];
      const lost: LostChange[] = [];
      const gone = new Set<string>();
      for (const change of waiting) {
        const request: EngineRequest = {
          ...change.request,
          path: withNewIds(change.request.path, ids),
          body: change.request.body === null ? null : withNewIds(change.request.body, ids),
        };
        const named = idsIn(change.request.path);
        // A later change to a record whose earlier change is gone was made on top of that one:
        // it is not put on someone else's version of the record.
        const follows = [...named, ...idsIn(change.request.body ?? '')].some((id) => gone.has(id));
        const answer = follows
          ? null
          : await this.engine.request(request).catch((error: unknown) => {
              throw new EngineStoppedError(error);
            });
        if (answer !== null && worked(answer)) {
          const now = jsonOf(answer.body);
          noteIds(change.answer, now, ids);
          kept.push({ ...change, request, answer: now });
          continue;
        }
        lost.push({ what: change.subject, why: answer === null ? FOLLOWED : whyOf(answer) });
        for (const id of named) gone.add(id);
        const made = (change.answer as { id?: unknown } | null | undefined)?.id;
        if (typeof made === 'string') gone.add(made.toLowerCase());
      }
      // Only now: had the engine stopped on the way, every change would still be waiting.
      this.sent = null;
      this.standing = opened?.bytes ?? null;
      this.changes = kept;
      return { kept: kept.length, lost };
    });
    for (const [old, now] of ids) this.ids.set(old, now);
    const before = this.state.news;
    this.patch({
      book: opened?.book ?? null,
      news:
        opened === null || (fresh && news.lost.length === 0)
          ? before
          : { book: opened.book, kept: news.kept, lost: [...(before?.lost ?? []), ...news.lost] },
    });
    this.options.onNewBook(ids);
  }
  private async openInEngine(bytes: Uint8Array | null, fresh: boolean): Promise<void> {
    if (!fresh) return this.engine.reopen(bytes);
    this.engine.stop();
    this.engine = await this.options.makeEngine();
    await this.engine.start({
      seat: this.state.seat,
      organization: this.state.organization,
      book: bytes,
      filesUrl: this.server.filesUrl,
    });
  }
  dismissNews(): void {
    this.patch({ news: null });
  }

  /** The book as it stands in this tab, saved or not. */
  copy(): Promise<Uint8Array> {
    return this.alone(() => this.copied());
  }

  /** Makes an earlier version the newest again (the owner). What is not saved yet is saved first. */
  async goBack(version: number): Promise<void> {
    await this.settled();
    const answer = await this.server.restore(version, this.version);
    if (answer.saved === null)
      throw new RefusedError(
        'Someone saved a moment ago. Look at the list again, then choose the version.',
      );
    await this.run(() => this.bringIn());
    this.dismissNews();
  }

  /** Opens a downloaded copy and makes it the newest version (the owner). */
  async bringCopy(bytes: Uint8Array, fileName: string): Promise<void> {
    await this.settled();
    await this.alone(async () => {
      try {
        await this.engine.reopen(bytes);
      } catch (error) {
        await this.engine.reopen(this.standing);
        throw new RefusedError(
          error instanceof Error ? error.message : 'This file is not a copy of a book.',
        );
      }
    });
    const answer = await this.server.save(this.version, bytes, `Opened the copy ${fileName}`);
    await this.run(() => this.bringIn());
    this.dismissNews();
    if (answer.saved === null)
      throw new RefusedError('Someone saved a moment ago, so the copy was not opened. Try again.');
  }
  private async settled(): Promise<void> {
    await this.saveNow();
    if (this.changes.length > 0)
      throw new RefusedError('Your last changes are not saved yet. Try again when they are.');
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
export class EngineStoppedError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error && cause.message !== '' ? cause.message : STOPPED, { cause });
    this.name = 'EngineStoppedError';
  }
}
