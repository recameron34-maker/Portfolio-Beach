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

export interface EngineStart {
  seat: Seat;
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

export type EngineStep = 'starting' | 'opening' | 'ready';

/** How long a start took, and the last migration the open book is at. */
export interface EngineStarted {
  milliseconds: number;
  migration: string;
}

/** The credential of the seat itself, as the page sends it: `Authorization: Bearer seat`. */
export const SEAT_CREDENTIAL = 'seat';
/** The credential of an owner's second seat (decision 0041, D5). Any other role is refused it. */
export const SECOND_LOOK_CREDENTIAL = 'second-look';
