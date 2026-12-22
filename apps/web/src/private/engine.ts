/**
 * The engine as the page sees it (decision 0041, D1): the whole API and its database in a web
 * worker, spoken to through these calls. `@pb/engine` provides it; tests provide a small one.
 */
export type SeatRole = 'owner' | 'editor' | 'reviewer' | 'reader';

export interface Seat {
  id: string;
  name: string;
  role: SeatRole;
}

export interface EngineRequest {
  method: string;
  /** The path with its query, "/api/v1/investments?limit=50". */
  path: string;
  headers: Record<string, string>;
  body: string | null;
}

export interface EngineResponse {
  status: number;
  headers: Record<string, string>;
  body: Uint8Array;
}

export interface EngineStart {
  seat: Seat;
  organization: string;
  book: Uint8Array | null;
  /** Where the uploaded files are kept: a file's address is this and its SHA-256. */
  filesUrl: string;
}

export interface Engine {
  start(input: EngineStart): Promise<unknown>;
  request(input: EngineRequest): Promise<EngineResponse>;
  /** The whole book, compressed, after every write before it. */
  book(): Promise<Uint8Array>;
  /** Opens another version in place of the current one; the seat stays. */
  reopen(book: Uint8Array | null): Promise<void>;
  stop(): void;
}

/** Joined to `@pb/engine` when its build is in place (S2). */
export function createEngine(): Promise<Engine> {
  return Promise.reject(new Error('The engine is not part of this build.'));
}
