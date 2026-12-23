/*
 * What the page and the engine's worker say to each other (decision 0041, D1). The page uses
 * EngineClient (client.ts) and the shapes here, and nothing else of the engine: this file and the
 * client import no code of the API, so the page's own bundle stays small.
 */

export type SeatRole = 'owner' | 'editor' | 'reviewer' | 'reader';

/** A place in the private area, as its sign-in knows it: who the engine acts for. */
export interface Seat {
  id: string;
  name: string;
  role: SeatRole;
}

/** Somebody with a place in the private area, as everybody there knows them: by name. */
export type TeamName = Pick<Seat, 'id' | 'name'>;

/** The people of the private area, for a book in which each can be named. */
export interface Team {
  names: readonly TeamName[];
  /**
   * Whether the names are at least as new as the book: only then has somebody who is on record and
   * not among them lost their place. Older ones still say who can be named.
   */
  current: boolean;
}

export interface EngineStart {
  seat: Seat;
  /** Everybody on the team by name; left out when nobody could say who they are. */
  team?: Team | null;
  /** The team's name. Nothing of the API prints one today, so nothing is done with it yet. */
  organization: string;
  /** The saved book to open; null starts an empty one. */
  book: Uint8Array | null;
  /** Where the kept files are: a file is read and written at `<filesUrl>/<its SHA-256>`. */
  filesUrl: string;
  /** For tests only: made-up records to load into an empty book. */
  dataset?: unknown;
}

/** A request as the page would send it to a server; `path` carries the query. */
export interface EngineRequest {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: string | null;
}

export interface EngineResponse {
  status: number;
  headers: Record<string, string>;
  body: Uint8Array;
}

/** How far a start is: its files are on their way, the book is being opened, it can be asked. */
export type EngineStep = 'starting' | 'opening' | 'ready';

/** How long a start took, and the last migration the open book is at. */
export interface EngineStarted {
  milliseconds: number;
  migration: string;
}

/**
 * Why a book is not opened: the file is damaged; its form, or a migration in it, is from a later
 * version; a migration in it is not the one this version has; or the later migrations did not
 * go through on its rows.
 */
export type BookRefusalReason = 'damaged' | 'format' | 'newer' | 'different' | 'upgrade';

/** The credential of the seat itself, as the page sends it: `Authorization: Bearer seat`. */
export const SEAT_CREDENTIAL = 'seat';
/** The credential of an owner's second seat (decision 0041, D5). Any other role is refused it. */
export const SECOND_LOOK_CREDENTIAL = 'second-look';

/** What the page asks of the worker, each with a number that its answer comes back with. */
export type EngineAsk = { id: number } & (
  | { ask: 'start'; input: EngineStart }
  | { ask: 'request'; input: EngineRequest }
  | { ask: 'book' }
  | { ask: 'reopen'; book: Uint8Array | null; team: Team | null }
  | { ask: 'team'; team: Team }
);

/** What the worker answers to each. */
export interface EngineAnswers {
  start: Pick<EngineStarted, 'migration'>;
  request: EngineResponse;
  book: Uint8Array;
  reopen: null;
  team: null;
}

/** What went wrong with one ask, in words for the person; the reason when a book was refused. */
export interface EngineProblem {
  message: string;
  reason?: BookRefusalReason;
}

/** What the worker says: an answer, that there is none, or that a start has reached its book. */
export type EngineWord =
  | { id: number; answer: EngineAnswers[keyof EngineAnswers] }
  | { id: number; problem: EngineProblem }
  | { step: 'opening' };
