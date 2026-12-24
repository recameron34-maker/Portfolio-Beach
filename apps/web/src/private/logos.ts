import type { LogoKind, LogoPicture, RecordLogos } from '../components/record-logos.js';
import { pictureType } from './logo-file.js';
import type { LogoIndex } from './logo-file.js';
import { logoKey, logoMatcher } from './logo-match.js';
import type { LogoMatch, LogoMatcher } from './logo-match.js';
import type { Logos, PrivateServer } from './server.js';

/** One answer of the store holds 8 MB at most, and names as many pictures as a long list shows. */
const MOST_AT_ONCE = 500;
const MOST_BYTES = 6_000_000;

const lengthOf = (piece: string): number => Number(piece.split('.')[2]);

/** What one request may ask for, in the order it was wanted. */
function* inParts(pieces: readonly string[]): Generator<string[]> {
  let part: string[] = [];
  let bytes = 0;
  for (const piece of pieces) {
    if (part.length === MOST_AT_ONCE || (part.length > 0 && bytes + lengthOf(piece) > MOST_BYTES)) {
      yield part;
      part = [];
      bytes = 0;
    }
    part.push(piece);
    bytes += lengthOf(piece);
  }
  if (part.length > 0) yield part;
}

/**
 * The pictures this tab has open, by the names of their pieces (server.ts, `pieces`). What several
 * rows want within a moment is fetched together, and each picture once.
 */
export class PictureShelf {
  private readonly pictures = new Map<string, LogoPicture | null>();
  private readonly listeners = new Set<() => void>();
  private wanted = new Set<string>();
  private readonly onItsWay = new Set<string>();
  private readonly server: Pick<PrivateServer, 'pieces'>;

  constructor(server: Pick<PrivateServer, 'pieces'>) {
    this.server = server;
  }
  readonly subscribe = (listen: () => void): (() => void) => {
    this.listeners.add(listen);
    return () => {
      this.listeners.delete(listen);
    };
  };
  get(piece: string): LogoPicture | null {
    return this.pictures.get(piece) ?? null;
  }
  want(pieces: readonly string[]): void {
    const isFirst = this.wanted.size === 0;
    for (const piece of pieces)
      if (!this.pictures.has(piece) && !this.onItsWay.has(piece)) this.wanted.add(piece);
    if (isFirst && this.wanted.size > 0)
      setTimeout(() => {
        void this.fetchWanted();
      }, 0);
  }
  private async fetchWanted(): Promise<void> {
    const wanted = [...this.wanted];
    this.wanted = new Set();
    for (const piece of wanted) this.onItsWay.add(piece);
    for (const part of inParts(wanted)) {
      try {
        const bytes = await this.server.pieces(part);
        part.forEach((piece, at) => {
          this.pictures.set(piece, opened(piece, bytes[at]));
        });
        for (const listen of this.listeners) listen();
      } catch {
        // A logo is no reason to disturb anybody: the next page that shows the name asks again.
      }
      for (const piece of part) this.onItsWay.delete(piece);
    }
  }
}
/** What is no picture by its first bytes stays without one, and is not asked for again. */
function opened(piece: string, bytes: Uint8Array | undefined): LogoPicture | null {
  const type = bytes === undefined ? null : pictureType(bytes);
  if (type === null) return null;
  const src = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
  return { src, isForDark: piece.endsWith('.d') };
}

/** Where the logo of a name stands. */
export type LogoStand =
  /** A person said which it is, or that it has none. */
  | { is: 'said'; piece: string | null; by: string }
  /** The file proves it by the name, or by who lists it. */
  | { is: 'matched'; match: LogoMatch }
  /** The file has likely ones, for a person to look at. */
  | { is: 'asked'; match: LogoMatch }
  | { is: 'none' };

const NO_FILE: LogoIndex = { made: '', pieces: [], managers: [], companies: [] };

/** The logos of the names on record: what people said first, then what the file proves. */
export class LogoShelf implements RecordLogos {
  /** Whether there is a file of logos to look in. */
  readonly hasFile: boolean;
  readonly hasAny: boolean;
  readonly change?: NonNullable<RecordLogos['change']>;
  readonly matcher: LogoMatcher;
  readonly pictures: PictureShelf;
  private readonly picks: ReadonlyMap<string, Logos['picks'][number]>;
  private readonly sponsors: ReadonlyMap<string, ReadonlySet<string>>;
  private readonly stands = new Map<string, LogoStand>();

  constructor(input: {
    /** Null until somebody adds a file of logos. */
    index: LogoIndex | null;
    picks: Logos['picks'];
    /** With whom each company is held, by the company's name. */
    sponsors: ReadonlyMap<string, ReadonlySet<string>>;
    pictures: PictureShelf;
    /** For a person who may change logos. */
    change?: NonNullable<RecordLogos['change']> | undefined;
  }) {
    this.hasFile = input.index !== null;
    this.hasAny = this.hasFile || input.picks.some(({ picture }) => picture !== null);
    if (input.change !== undefined) this.change = input.change;
    this.matcher = logoMatcher(input.index ?? NO_FILE);
    this.picks = new Map(input.picks.map((pick) => [pick.record, pick]));
    this.sponsors = input.sponsors;
    this.pictures = input.pictures;
  }
  readonly subscribe = (listen: () => void): (() => void) => this.pictures.subscribe(listen);

  stand(kind: LogoKind, name: string): LogoStand {
    const asked = `${kind} ${name}`;
    const known = this.stands.get(asked);
    if (known !== undefined) return known;
    const stand = this.worked(kind, name);
    this.stands.set(asked, stand);
    return stand;
  }
  private worked(kind: LogoKind, name: string): LogoStand {
    const said = this.picks.get(logoKey(kind, name) ?? '');
    if (said !== undefined) return { is: 'said', piece: said.picture, by: said.by };
    const match = this.matcher.match(kind, name, [...(this.sponsors.get(name) ?? [])]);
    if (match === null) return { is: 'none' };
    return { is: match.sure ? 'matched' : 'asked', match };
  }
  /** One picture of the file by itself, whatever name it is asked for by. */
  of(piece: string): RecordLogos {
    return {
      hasAny: true,
      subscribe: this.subscribe,
      picture: () => this.pictures.get(piece),
      want: () => {
        this.pictures.want([piece]);
      },
    };
  }
  /** The picture that stands beside a name now, by its piece. */
  piece(kind: LogoKind, name: string): string | null {
    const stand = this.stand(kind, name);
    if (stand.is === 'said') return stand.piece;
    return stand.is === 'matched' ? (stand.match.found[0]?.piece ?? null) : null;
  }
  picture(kind: LogoKind, name: string): LogoPicture | null {
    const piece = this.piece(kind, name);
    return piece === null ? null : this.pictures.get(piece);
  }
  want(kind: LogoKind, name: string): void {
    const piece = this.piece(kind, name);
    if (piece !== null) this.pictures.want([piece]);
  }
}
