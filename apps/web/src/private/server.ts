import { z } from 'zod';

/**
 * What the private area keeps and answers (decision 0041, D3): who is signed in, the saved
 * versions of the book, the people with access. The other half is
 * apps/site/src/private/book-shelf.ts and ChatGPT/hosting/team/store.mjs.
 */

const savedBook = z.object({
  version: z.number().int().positive(),
  base: z.number().int().nonnegative(),
  /** When, in milliseconds since 1970. */
  at: z.number(),
  by: z.string(),
  note: z.string(),
  bytes: z.number(),
});
export type SavedBook = z.infer<typeof savedBook>;

/** The firm's own logo, by the hash of its picture (decision 0041, D46). */
const firmLogo = z.object({
  sha: z.string(),
  /** When it was given, in milliseconds since 1970. */
  at: z.number(),
  by: z.string(),
  bytes: z.number(),
});
export type FirmLogo = z.infer<typeof firmLogo>;
const logoAnswer = z.object({ logo: firmLogo.nullable() });
const keptAnswer = z.object({ sha: z.string() });

/** The file that logos of sponsors and companies are looked up in, and what people said of single ones. */
const logos = z.object({
  library: firmLogo.nullable(),
  picks: z.array(
    z.object({
      /** What it is the name of, and the name as it is compared (logo-match.ts). */
      record: z.string(),
      /** A piece of a kept file; null when the name has no logo, because a person said so. */
      picture: z.string().nullable(),
      at: z.number(),
      by: z.string(),
    }),
  ),
  /** Goes up with every change. */
  changed: z.number(),
});
export type Logos = z.infer<typeof logos>;
/** What a person says of a name: a picture, none, or nothing any more. */
export interface LogoSaid {
  record: string;
  picture?: string | null;
}

const portalState = z.object({
  seat: z.object({
    id: z.string(),
    name: z.string(),
    role: z.enum(['owner', 'editor', 'reviewer', 'reader']),
  }),
  organization: z.string().nullable(),
  /** Milliseconds until the sign-in ends. */
  remaining: z.number(),
  book: savedBook.nullable(),
  /** Just after a release the store can still be the version before, which knows of no logo. */
  logo: firmLogo.nullable().default(null),
  /** The number of changes to the logos of sponsors and companies. */
  logos: z.number().default(0),
});
export type PortalState = z.infer<typeof portalState>;

const saveAnswer = z.object({ saved: savedBook.nullable(), newest: savedBook.nullable() });
export type SaveAnswer = z.infer<typeof saveAnswer>;

const versionList = z.object({
  versions: z.array(savedBook),
  used: z.object({ books: z.number(), files: z.number() }),
  room: z.object({ books: z.number(), files: z.number() }),
});
export type VersionList = z.infer<typeof versionList>;

const member = z.object({
  id: z.string(),
  alias: z.string(),
  role: z.enum(['editor', 'reviewer', 'reader']),
  expires: z.number(),
  /** 1 once the person has paired an authenticator. */
  enrolled: z.number(),
});
export type Member = z.infer<typeof member>;

/** Somebody on the team, as everybody on it may know them: by name. */
const teamName = z.object({ id: z.string().min(1), name: z.string().trim().min(1) });
export type TeamName = z.infer<typeof teamName>;

const activity = z.object({
  events: z.array(
    z.object({ at: z.number(), actor: z.string(), action: z.string(), detail: z.string() }),
  ),
});
export type ActivityEvent = z.infer<typeof activity>['events'][number];

/** The book of the earlier portal (/secret/team/portal), which keeps its rows as text. */
const earlierBook = z.object({
  version: z.number().int().nonnegative(),
  phase: z.enum(['draft', 'submitted', 'returned', 'approved']),
  /** The version approved for its readers; 0 before the first. */
  approved: z.number().int().nonnegative(),
  /** In milliseconds since 1970; null when nothing was saved. */
  savedAt: z.number().nullable(),
  /** The dated positions, each with its cells in the order of their columns. */
  rows: z.array(z.array(z.string())),
  /** The rows of every other sheet, by the sheet's key. */
  tables: z.record(z.string(), z.array(z.array(z.string()))),
});
export type EarlierBook = z.infer<typeof earlierBook>;

/** The sign-in ended, was removed, or another one took its place. */
export class SignedOutError extends Error {
  constructor() {
    super('Your sign-in has ended.');
    this.name = 'SignedOutError';
  }
}
/** No answer, or a store that cannot answer just now: worth trying again by itself. */
export class UnreachableError extends Error {
  constructor(message = 'The private store does not answer.', options?: ErrorOptions) {
    super(message, options);
    this.name = 'UnreachableError';
  }
}
/** A refusal that trying again will not change; the message is the store's own sentence. */
export class RefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RefusedError';
  }
}

const refusal = z.object({ error: z.string().min(1) });

/** The longest the page waits for an answer: without a limit, one that hangs would look like saving. */
export const ANSWER_MS = 30_000;
/** A book on its way to this computer. */
const BOOK_MS = 180_000;
/** The longest a save of so many bytes may take: a slow line has its time, one that hangs has not. */
export const saveWithin = (bytes: number): number =>
  Math.min(600_000, 45_000 + Math.ceil(bytes / 25));

/** Why a request came to nothing: no connection, or no answer in time. */
const silence = (error: unknown): UnreachableError =>
  new UnreachableError(
    error instanceof DOMException && error.name === 'TimeoutError'
      ? 'The private store did not answer in time.'
      : undefined,
  );
/**
 * The store always answers in its own form: anything else comes from something on the way to it. A
 * gateway that says 502 or the like did not reach it either.
 */
const notTheStore = (status: number): UnreachableError =>
  new UnreachableError(
    status >= 500
      ? undefined
      : `Something between this browser and the private store answered in its place (status ${String(status)}).`,
  );

/** A note as a header carries it: 200 characters at most, and none of them half a one. */
const noteHeader = (note: string): string =>
  encodeURIComponent(note.slice(0, 200).replace(/\p{Surrogate}/gu, ''));

export interface OpenedBook {
  book: SavedBook;
  bytes: Uint8Array;
}

/**
 * The private area's side of the portal. Written without anything a compiler must turn into code,
 * so that the Worker's own test (ChatGPT/hosting/private-app.test.mjs) drives it as it is.
 */
export class PrivateServer {
  private readonly area: string;
  private readonly send: typeof fetch;
  /** Whose page this is: the first sign-in it saw. The store refuses its saves under another. */
  private seat: string | undefined;
  /** `area` is the private area's address with its slash: the page itself is one step below it. */
  constructor(area: string, send: typeof fetch) {
    this.area = area;
    this.send = send;
  }

  /** Where uploaded files are kept. */
  get filesUrl(): string {
    return `${this.area}files/`;
  }
  /** The page to sign in from again without losing this one. */
  get againUrl(): string {
    return `${this.area}again`;
  }
  /** The portal that came before this one, behind the same sign-in. */
  get earlierUrl(): string {
    return `${this.area}portal`;
  }

  /** The time limit holds for the whole answer, its body too. */
  private async ask(
    path: string,
    init: RequestInit = {},
    accepted = [200],
    within = ANSWER_MS,
  ): Promise<Response> {
    const signal = AbortSignal.timeout(within);
    let answer: Response;
    try {
      answer = await this.send(this.area + path, { cache: 'no-store', signal, ...init });
    } catch (error) {
      throw silence(error);
    }
    if (accepted.includes(answer.status)) return answer;
    if (answer.status === 401) throw new SignedOutError();
    let said: string;
    try {
      said = refusal.parse(await answer.json()).error;
    } catch {
      throw notTheStore(answer.status);
    }
    if (answer.status >= 500 && answer.status !== 507) throw new UnreachableError(said);
    if (answer.status === 429) throw new UnreachableError(said);
    throw new RefusedError(said);
  }
  private async read<T>(answer: Response, shape: z.ZodType<T>): Promise<T> {
    let body: unknown;
    try {
      body = await answer.json();
    } catch (error) {
      throw error instanceof SyntaxError ? notTheStore(answer.status) : silence(error);
    }
    try {
      return shape.parse(body);
    } catch {
      throw new UnreachableError('The private store gave an answer this page cannot read.');
    }
  }
  private post(operation: string, input: unknown): Promise<Response> {
    return this.ask(operation, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
  }

  /** Whose page a change comes from. */
  private from(): Record<string, string> {
    return this.seat === undefined ? {} : { 'x-pb-seat': this.seat };
  }
  /** What every save carries: the version it was made from, and whose page it comes from. */
  private savedFrom(base: number): Record<string, string> {
    return { 'x-pb-base': String(base), ...this.from() };
  }

  async state(): Promise<PortalState> {
    const state = await this.read(await this.ask('book/state'), portalState);
    this.seat ??= state.seat.id;
    return state;
  }

  /** Where the picture of the logo is: another address for each, so that a page shows the new one. */
  logoUrl(logo: FirmLogo): string {
    return `${this.area}logo?v=${logo.sha}`;
  }
  /** Gives the store the firm's logo, or takes it away (the owner). Resolves to the one it has now. */
  async changeLogo(picture: Blob | null): Promise<FirmLogo | null> {
    const answer = await this.ask(
      picture === null ? 'logo/remove' : 'logo',
      { method: 'POST', headers: this.from(), body: picture },
      [200],
      saveWithin(picture?.size ?? 0),
    );
    return (await this.read(answer, logoAnswer)).logo;
  }

  async logos(): Promise<Logos> {
    return this.read(await this.ask('logos'), logos);
  }
  /** Keeps a file, by its content. Resolves to the name it has in the store. */
  async keep(bytes: Uint8Array): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
    const sha = [...new Uint8Array(digest)]
      .map((one) => one.toString(16).padStart(2, '0'))
      .join('');
    const answer = await this.ask(
      `files/${sha}`,
      { method: 'PUT', headers: this.from(), body: bytes as BodyInit },
      [200],
      saveWithin(bytes.length),
    );
    return (await this.read(answer, keptAnswer)).sha;
  }
  /** Gives the store the file that logos are looked up in, in the place of the one before it. */
  async giveLogos(bytes: Uint8Array): Promise<Logos> {
    const sha = await this.keep(bytes);
    return this.read(await this.post('logos/library', { sha }), logos);
  }
  async pickLogos(picks: readonly LogoSaid[]): Promise<Logos> {
    return this.read(await this.post('logos/picks', { picks }), logos);
  }
  /** Pieces of kept files, each by its name: the file, where it begins, how long it is. */
  async pieces(names: readonly string[]): Promise<Uint8Array[]> {
    const answer = await this.post('logos/pieces', { pieces: names });
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await answer.arrayBuffer());
    } catch (error) {
      throw silence(error);
    }
    let at = 0;
    const read = names.map((name) => {
      const from = at;
      at += Number(name.split('.')[2]);
      return bytes.slice(from, at);
    });
    if (at !== bytes.length)
      throw new UnreachableError('The pictures did not arrive whole from the private store.');
    return read;
  }

  /** The newest book, or null when nothing was ever saved. A named version is for people who may save. */
  async open(version?: number): Promise<OpenedBook | null> {
    const answer = await this.ask(
      version === undefined ? 'book' : `book?version=${String(version)}`,
      {},
      [200, 204],
      BOOK_MS,
    );
    if (answer.status === 204) return null;
    let book: SavedBook;
    try {
      book = savedBook.parse(
        JSON.parse(decodeURIComponent(answer.headers.get('x-pb-book') ?? '')) as unknown,
      );
    } catch {
      throw new UnreachableError('The private store gave an answer this page cannot read.');
    }
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await answer.arrayBuffer());
    } catch (error) {
      throw silence(error);
    }
    if (bytes.length !== book.bytes)
      throw new UnreachableError('The book did not arrive whole from the private store.');
    return { book, bytes };
  }

  /** Saves a version made from `base`; nothing is kept when someone else saved in between. */
  async save(base: number, bytes: Uint8Array, note: string): Promise<SaveAnswer> {
    const answer = await this.ask(
      'book',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/octet-stream',
          'x-pb-note': noteHeader(note),
          ...this.savedFrom(base),
        },
        // The bytes are handed over as they are; the cast is for the typed-array generics alone.
        body: bytes as BodyInit,
      },
      [200, 409],
      saveWithin(bytes.length),
    );
    return this.read(answer, saveAnswer);
  }

  async restore(version: number, base: number): Promise<SaveAnswer> {
    const answer = await this.ask(
      `book/restore?version=${String(version)}`,
      { method: 'POST', headers: this.savedFrom(base) },
      [200, 409],
    );
    return this.read(answer, saveAnswer);
  }
  async versions(): Promise<VersionList> {
    return this.read(await this.ask('book/versions'), versionList);
  }

  async members(): Promise<Member[]> {
    return (await this.read(await this.ask('members'), z.object({ members: z.array(member) })))
      .members;
  }
  /** Everybody with access, the owner too, whether they have signed in yet or not. */
  async names(): Promise<TeamName[]> {
    return (await this.read(await this.ask('names'), z.object({ names: z.array(teamName) }))).names;
  }
  async invite(alias: string, role: Member['role']): Promise<{ code: string; expires: number }> {
    return this.read(
      await this.post('invite', { alias, role }),
      z.object({ code: z.string(), expires: z.number() }),
    );
  }
  async extend(id: string): Promise<void> {
    await this.post('extend', { id });
  }
  async revoke(id: string): Promise<void> {
    await this.post('revoke', { id });
  }
  async rename(alias: string): Promise<void> {
    await this.post('rename', { alias });
  }
  async nameFirm(organization: string): Promise<void> {
    await this.post('rename', { organization });
  }
  async activity(): Promise<ActivityEvent[]> {
    return (await this.read(await this.ask('activity'), activity)).events;
  }
  /** What the earlier portal holds: its working copy for people who may change it. */
  async earlier(): Promise<EarlierBook> {
    return this.read(await this.ask('state'), earlierBook);
  }

  /**
   * Ends the sign-in for every tab. False when the private area did not answer: this browser is
   * then still signed in, until the sign-in ends by itself within hours.
   */
  async signOut(): Promise<boolean> {
    try {
      // The answer sends a browser to the sign-in page, which is not followed: a browser gives that
      // the status 0. Only the end of the sign-in matters here.
      const answer = await this.send(`${this.area}logout`, { method: 'POST', redirect: 'manual' });
      return answer.status < 400;
    } catch {
      return false;
    }
  }
}
