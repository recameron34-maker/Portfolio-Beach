import { staleRowVersionDetail } from '@pb/contracts';
import type { BookChange, BookEntryBody, BookFile } from '@pb/contracts';
import { formatDate } from '../lib/format.js';
import type { Engine, EngineRequest, EngineResponse, EngineStart, Team } from './engine.js';
import { RefusedError, SignedOutError, UnreachableError } from './server.js';
import type {
  EarlierBook,
  FirmLogo,
  Logos,
  LogoSaid,
  PortalState,
  SavedBook,
  SaveAnswer,
  TeamName,
  VersionList,
} from './server.js';

/**
 * A small engine and a small store for the tests of the desk: a book of named things with an
 * owner reference between them, row versions and rules, and a store that keeps versions. They
 * behave as the real ones do where the desk depends on it.
 */

interface Thing {
  id: string;
  name: string;
  /** Another thing this one belongs to. */
  of: string | null;
  version: number;
  /** What forms say of it, by field. */
  facts?: Record<string, string | null>;
}

export const API = '/api/v1/valuations';
export const FORMS = '/api/v1/book/entries';
const encode = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));
const decode = (bytes: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(bytes));

let made = 0;
/** An id no other thing has, whichever engine makes it. */
const newId = (): string => {
  made += 1;
  return `00000000-0000-4000-8000-${String(made).padStart(12, '0')}`;
};

export class SmallEngine implements Engine {
  things: Thing[] = [];
  requests: EngineRequest[] = [];
  copies = 0;
  /** Set to make every call fail, as an engine whose worker died does. */
  dead = false;
  /** Set to refuse to open the next book. */
  cannotOpen: string | null = null;
  /** Every request waits for it first. */
  slow: Promise<void> = Promise.resolve();
  started: EngineStart | null = null;
  /** The team it was given: with each book it opened, and by itself. */
  teams: (Team | null)[] = [];

  private alive(): Promise<void> {
    return this.dead ? Promise.reject(new Error('The worker stopped.')) : Promise.resolve();
  }
  private load(book: Uint8Array | null, team: Team | null | undefined): void {
    if (this.cannotOpen !== null) throw new Error(this.cannotOpen);
    this.things = book === null ? [] : (decode(book) as Thing[]);
    this.teams.push(team ?? null);
  }
  async start(input: EngineStart): Promise<unknown> {
    await this.alive();
    this.started = input;
    this.load(input.book, input.team);
    return {};
  }
  async request(input: EngineRequest): Promise<EngineResponse> {
    await this.alive();
    await this.slow;
    this.requests.push(input);
    const answer = (status: number, body: unknown): EngineResponse => ({
      status,
      headers: { 'content-type': 'application/json' },
      body: encode(body),
    });
    const refuse = (status: number, detail: string): EngineResponse =>
      answer(status, { type: 'about:blank', title: 'Refused', status, detail, request_id: 't' });
    // "", "<id>", "<id>/commands" or "batch-commands".
    const [id = ''] = input.path.slice(API.length + 1).split('/');
    const thing = this.things.find((one) => one.id === id);
    if (input.method === 'GET') {
      if (id === '') return answer(200, { items: this.things });
      return thing === undefined ? refuse(404, 'Not found') : answer(200, thing);
    }
    if (input.path === FORMS) {
      const file = this.enter(JSON.parse(input.body ?? '{}') as BookEntryBody);
      return file === null ? refuse(404, 'Record not found') : answer(201, file);
    }
    const body = JSON.parse(input.body ?? '{}') as {
      name?: string;
      of?: string;
      ids?: string[];
      trial?: boolean;
    };
    if (body.trial === true) return answer(200, { read: 1 });
    if (id === 'batch-commands') {
      for (const one of this.things)
        if (body.ids?.includes(one.id)) Object.assign(one, { name: body.name });
      return answer(200, { results: body.ids });
    }
    if (id === '') {
      if (body.of !== undefined && !this.things.some((thing) => thing.id === body.of))
        return refuse(404, 'Not found');
      const added = { id: newId(), name: body.name ?? '', of: body.of ?? null, version: 1 };
      this.things.push(added);
      return answer(201, added);
    }
    if (thing === undefined) return refuse(404, 'Not found');
    const expected = input.headers['if-match'];
    if (expected !== undefined && expected !== String(thing.version))
      return refuse(412, staleRowVersionDetail('valuation', thing.version));
    thing.name = body.name ?? thing.name;
    thing.version += 1;
    return answer(200, thing);
  }
  /** One form, held against what is there now, written, and answered figure by figure. */
  private enter({ kind, recordId, values }: BookEntryBody): BookFile | null {
    const { company = '', ...given } = values;
    const found = this.things.find((thing) =>
      recordId === undefined ? thing.name === company : thing.id === recordId,
    );
    if (found === undefined && recordId !== undefined) return null;
    const thing = found ?? { id: newId(), name: company ?? '', of: null, version: 1 };
    if (found === undefined) this.things.push(thing);
    const held = thing.facts ?? {};
    thing.facts = { ...held, ...given };
    const at = formatDate(thing.facts.asOf);
    const changes = Object.entries(given).flatMap(([field, after]): BookChange[] => {
      const before = held[field] ?? null;
      const label = {
        value: `Value at ${at}`,
        cost: `Cost at ${at}`,
        sector: 'Sector',
        began: 'Investment date',
      }[field];
      return found === undefined || label === undefined || before === after
        ? []
        : [{ label, field, before, after, ...(field === 'began' ? { derived: true } : {}) }];
    });
    const effect = found === undefined ? 'new' : changes.length > 0 ? 'changed' : 'unchanged';
    return {
      id: newId(),
      source: 'entry',
      fileName: 'Holding form',
      receivedAt: '2026-12-22T10:00:00.000Z',
      receivedBy: 'Alex Example',
      status: 'promoted',
      rows: [
        {
          id: newId(),
          sheet: 'Holding form',
          row: 1,
          kind,
          recordId: thing.id,
          title: thing.name,
          values: { company: thing.name, ...thing.facts },
          links: [],
          effect,
          changes,
          findings: [],
          status: 'promoted',
        },
      ],
      sheets: [],
      counts: { new: 0, changed: 0, unchanged: 0, problem: 0, [effect]: 1 },
      findings: [],
      duplicate: false,
    };
  }
  async book(): Promise<Uint8Array> {
    await this.alive();
    this.copies += 1;
    return encode(this.things);
  }
  async reopen(book: Uint8Array | null, team?: Team | null): Promise<void> {
    await this.alive();
    this.load(book, team);
  }
  async team(team: Team): Promise<void> {
    await this.alive();
    this.teams.push(team);
  }
  stop(): void {
    this.dead = true;
  }
}

export const names = (engine: SmallEngine): string[] => engine.things.map((thing) => thing.name);

export class SmallStore {
  kept: { book: SavedBook; bytes: Uint8Array }[] = [];
  seat: PortalState['seat'] = { id: 'seat-1', name: 'Alex Example', role: 'editor' };
  signedIn = true;
  reachable = true;
  /** False: every question is answered, and no save gets through. */
  takesSaves = true;
  /** The next save is kept but its answer never arrives. */
  loseNextAnswer = false;
  refusal: Error | null = null;
  logo: FirmLogo | null = null;
  /** The logos of sponsors and companies, and the files they lie in. */
  logosNow: Logos = { library: null, picks: [], changed: 0 };
  readonly files = new Map<string, Uint8Array>();
  /** Runs once, just before the next save is read: what someone else does in that moment. */
  meanwhile: (() => void) | null = null;
  saves = 0;
  /** What the earlier portal holds: nothing, until a test puts something there. */
  before: EarlierBook = {
    version: 0,
    phase: 'draft',
    approved: 0,
    savedAt: null,
    rows: [],
    tables: {},
  };
  /** Everybody with access; null when the store does not say. */
  team: TeamName[] | null = [{ id: 'seat-1', name: 'Alex Example' }];
  /** Which of a book and the names were asked for, in turn. */
  asked: ('book' | 'names')[] = [];
  readonly filesUrl = '/secret/team/files/';
  readonly againUrl = '/secret/team/again';
  readonly earlierUrl = '/secret/team/portal';

  private ready(): void {
    if (!this.reachable) throw new UnreachableError();
    if (!this.signedIn) throw new SignedOutError();
  }
  get newest(): SavedBook | null {
    return this.kept.at(-1)?.book ?? null;
  }
  /** Someone else's save, as another person's page would send it. */
  saveAs(by: string, things: Partial<Thing>[]): void {
    this.keepBook(by, encode(things.map((thing) => ({ of: null, version: 1, ...thing }))), '');
  }
  private keepBook(by: string, bytes: Uint8Array, note: string): SavedBook {
    const base = this.newest?.version ?? 0;
    const book = { version: base + 1, base, at: 1_000 + base, by, note, bytes: bytes.length };
    this.kept.push({ book, bytes });
    return book;
  }
  async names(): Promise<TeamName[]> {
    this.asked.push('names');
    this.ready();
    if (this.team === null) throw new RefusedError('Not found.');
    return Promise.resolve(this.team);
  }
  async state(): Promise<PortalState> {
    this.ready();
    return Promise.resolve({
      seat: this.seat,
      organization: 'Example Capital',
      remaining: 3_600_000,
      book: this.newest,
      logo: this.logo,
      logos: this.logosNow.changed,
    });
  }
  logoUrl({ sha }: FirmLogo): string {
    return `/secret/team/logo?v=${sha}`;
  }
  async changeLogo(picture: File | null): Promise<FirmLogo | null> {
    this.ready();
    if (this.refusal !== null) throw this.refusal;
    this.logo =
      picture === null
        ? null
        : { sha: `of ${picture.name}`, at: 1_000, by: this.seat.name, bytes: picture.size };
    return Promise.resolve(this.logo);
  }
  /** Keeps a file under a name of its own, without a check that it is its content. */
  keep(bytes: Uint8Array): Promise<string> {
    this.ready();
    if (this.refusal !== null) return Promise.reject(this.refusal);
    const sha = String(this.files.size + 1).padStart(64, 'a');
    this.files.set(sha, bytes);
    return Promise.resolve(sha);
  }
  private changeLogos(change: Partial<Logos>): Logos {
    this.logosNow = { ...this.logosNow, ...change, changed: this.logosNow.changed + 1 };
    return this.logosNow;
  }
  /** The file of logos somebody gave before. */
  keepLogos(bytes: Uint8Array): void {
    const sha = 'b'.repeat(64);
    this.files.set(sha, bytes);
    const given = { sha, bytes: bytes.length, at: 1_000, by: this.seat.name };
    this.changeLogos({ library: given });
  }
  async logos(): Promise<Logos> {
    this.ready();
    return Promise.resolve(this.logosNow);
  }
  async giveLogos(bytes: Uint8Array): Promise<Logos> {
    const sha = await this.keep(bytes);
    const given = { sha, bytes: bytes.length, at: 1_000, by: this.seat.name };
    return this.changeLogos({ library: given });
  }
  async pickLogos(said: readonly LogoSaid[]): Promise<Logos> {
    this.ready();
    if (this.refusal !== null) throw this.refusal;
    const names = new Set(said.map(({ record }) => record));
    const by = { at: 1_000, by: this.seat.name };
    const picks = [
      ...this.logosNow.picks.filter(({ record }) => !names.has(record)),
      ...said.flatMap(({ record, picture }) =>
        picture === undefined ? [] : [{ record, picture, ...by }],
      ),
    ];
    return Promise.resolve(this.changeLogos({ picks }));
  }
  async pieces(names: readonly string[]): Promise<Uint8Array[]> {
    this.ready();
    return Promise.resolve(
      names.map((name) => {
        const [sha = '', from, length] = name.split('.');
        const at = Number(from);
        const cut = this.files.get(sha)?.slice(at, at + Number(length));
        if (cut?.length !== Number(length)) throw new RefusedError('That piece is not there.');
        return cut;
      }),
    );
  }
  async open(version?: number): Promise<{ book: SavedBook; bytes: Uint8Array } | null> {
    this.asked.push('book');
    this.ready();
    return Promise.resolve(
      (version === undefined
        ? this.kept.at(-1)
        : this.kept.find(({ book }) => book.version === version)) ?? null,
    );
  }
  async save(base: number, bytes: Uint8Array, note: string): Promise<SaveAnswer> {
    this.ready();
    if (!this.takesSaves) throw new UnreachableError();
    if (this.refusal !== null) throw this.refusal;
    this.saves += 1;
    await Promise.resolve();
    const { meanwhile } = this;
    this.meanwhile = null;
    meanwhile?.();
    if (base !== (this.newest?.version ?? 0)) {
      const same = this.kept.find(
        (one) =>
          one.book.base === base &&
          one.book.by === this.seat.name &&
          one.bytes.length === bytes.length &&
          one.bytes.every((byte, index) => byte === bytes[index]),
      );
      return { saved: same?.book ?? null, newest: this.newest };
    }
    const saved = this.keepBook(this.seat.name, bytes, note);
    if (this.loseNextAnswer) {
      this.loseNextAnswer = false;
      throw new UnreachableError();
    }
    return { saved, newest: saved };
  }
  async restore(version: number, base: number): Promise<SaveAnswer> {
    this.ready();
    if (base !== this.newest?.version) return { saved: null, newest: this.newest };
    const { bytes } = this.kept.find(({ book }) => book.version === version)!;
    const saved = this.keepBook(this.seat.name, bytes, `Went back to version ${String(version)}`);
    return Promise.resolve({ saved, newest: saved });
  }
  async earlier(): Promise<EarlierBook> {
    this.ready();
    return Promise.resolve(this.before);
  }
  async versions(): Promise<VersionList> {
    return Promise.resolve({
      versions: this.kept.map(({ book }) => book).reverse(),
      used: { books: 0, files: 0 },
      room: { books: 1, files: 1 },
    });
  }
}
