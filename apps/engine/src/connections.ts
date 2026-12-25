import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AdapterError } from '@pb/adapters';
import type {
  AccountingSystem,
  Adapter,
  AdapterSet,
  AiModelClient,
  BenchmarkProvider,
  Clock,
  DocumentStore,
  FileDrop,
  IdentityProvider,
  LookThroughProvider,
  MailSource,
} from '@pb/adapters';

/*
 * What the private portal reaches outside itself (decision 0041, D3 and D11): the sign-in of the
 * private area (seats.ts) and the kept files. Everything else is not connected here. That is a
 * connection of its own kind, not a stand-in: it holds nothing, so nothing made up can come from
 * it, and its check says that it is absent (rule 13; decision 0028, D3).
 */

/** Where the files are kept, each under the SHA-256 of its content. */
export interface FilePort {
  get(sha256: string): Promise<Uint8Array>;
  put(sha256: string, bytes: Uint8Array): Promise<void>;
}

const KEPT_FILES = 'documents.kept_files';
const NOT_KEPT = 'This file is not kept here.';
/** How the store says why it refuses: a sentence for the person. */
const refusal = z.object({ error: z.string().min(1) });

/**
 * The store gave no answer about the file. That is not the same as a file that is not there, and
 * the API tells the two apart by this error: it shows the person its words.
 */
const notAnswered = (message: string, cause?: unknown): AdapterError =>
  new AdapterError(message, 'unreachable', KEPT_FILES, { cause });

/** What the network gives, or why it did not. */
const reached = <T>(work: Promise<T>): Promise<T> =>
  work.catch((cause: unknown) => {
    throw notAnswered(
      'The kept files could not be reached. Check the connection and try again.',
      cause,
    );
  });

/** What the store was asked to do, as a sentence says it afterwards. */
type Asked = 'read' | 'saved';

/** The words for a refusal that came without any. */
function wordsFor(status: number, asked: Asked): string {
  if (status === 401) return 'Your session has ended. Sign in again.';
  if (status === 413) return 'This file is too large to keep here.';
  return `The file could not be ${asked} (${status}). Try again.`;
}

/**
 * How long one file may take. A save of the book waits for every request before it, so a store
 * that never answers would hold back all of them. Asking again by itself comes to every
 * connection at once, where they are put together (docs/17 section 5).
 */
const LONGEST_WAIT_MS = 120_000;
/** A file that is sent has longer the larger it is: these bytes a millisecond are a slow line's. */
const SLOW_LINE_BYTES = 50;

/**
 * The kept files at `<address>/<hash>`, with the session of the page that opened the engine. A
 * browser holds one session for all its tabs, and it can be another person's by now: each request
 * says whose page it comes from, as the page's own saves do, so the store refuses it then.
 */
export function filesAt(
  address: string,
  seat: string,
  send: typeof fetch = fetch,
  longestWaitMs = LONGEST_WAIT_MS,
): FilePort {
  const base = address.replace(/\/$/, '');
  const from = { 'x-pb-seat': seat };
  const ask = async (
    asked: Asked,
    name: string,
    init: RequestInit,
    sent = 0,
  ): Promise<Response> => {
    const signal = AbortSignal.timeout(longestWaitMs + Math.ceil(sent / SLOW_LINE_BYTES));
    const answer = await reached(send(`${base}/${name}`, { ...init, signal }));
    if (answer.ok) return answer;
    if (answer.status === 404 && asked === 'read') throw new Error(NOT_KEPT);
    const said = refusal.safeParse(await answer.json().catch(() => null));
    throw notAnswered(said.data?.error ?? wordsFor(answer.status, asked));
  };
  return {
    async get(name) {
      const answer = await ask('read', name, { method: 'GET', headers: from });
      return new Uint8Array(await reached(answer.arrayBuffer()));
    },
    async put(name, bytes) {
      const init = {
        method: 'PUT',
        headers: { 'content-type': 'application/octet-stream', ...from },
        body: bytes as Uint8Array<ArrayBuffer>,
      };
      const answer = await ask('saved', name, init, bytes.byteLength);
      // The store answers in data. A page is somebody else's: a network that lets no file out says
      // so in one, and not always with a status that means no.
      if (answer.headers.get('content-type')?.startsWith('text/html') === true)
        throw notAnswered(
          'Something between this browser and the private store answered in its place, so the file is not kept. Try again, or from another network.',
        );
      // Its status has said that the file is kept. The rest is read because a browser takes the
      // request for open until then, and ended it as a failed one when the time above was over.
      await answer.arrayBuffer().catch(() => null);
    },
  };
}

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** The document store over the kept files. A document's id is the hash of its content. */
function keptDocuments(files: FilePort, clock: Clock): DocumentStore {
  return {
    info: { name: KEPT_FILES, kind: 'real', killSwitch: 'adapter.documents' },
    // No folder is watched here: a document comes in by being added.
    list: () => Promise.resolve([]),
    async read(id) {
      if (!/^[0-9a-f]{64}$/.test(id)) throw new Error(NOT_KEPT);
      const bytes = await files.get(id);
      if (sha256(bytes) !== id)
        throw notAnswered(
          'This file did not come whole from the store, so it is not shown. Try again.',
        );
      return bytes;
    },
    async put(folder, name, bytes) {
      const contentHash = sha256(bytes);
      await files.put(contentHash, bytes);
      return {
        id: contentHash,
        name,
        folder,
        sizeBytes: bytes.byteLength,
        contentHash,
        modifiedAt: clock.now(),
      };
    },
    healthCheck: () => Promise.resolve({ ok: true }),
  };
}

interface Absent extends Adapter {
  /** What anything but a list answers. */
  readonly refuse: () => Promise<never>;
}

const absent = (name: string, killSwitch: string, what: string): Absent => ({
  info: { name: `${name}.not_connected`, kind: 'real', killSwitch },
  healthCheck: () => Promise.resolve({ ok: true, detail: `Not connected: ${what}` }),
  refuse: () => Promise.reject(new Error(`No ${what} is connected here.`)),
});

const noMail: MailSource = {
  ...absent('mail', 'adapter.mail', 'mailbox'),
  listMessages: () => Promise.resolve([]),
};
const noLookThrough: LookThroughProvider = {
  ...absent('look_through', 'adapter.lookthrough', 'look-through provider'),
  fetchExposures: () => Promise.resolve([]),
};
const noBenchmarks: BenchmarkProvider = {
  ...absent('benchmarks', 'adapter.benchmarks', 'index provider'),
  indexSeries: () => Promise.resolve([]),
};

const noAccounting = (): AccountingSystem => {
  const none = absent('accounting', 'adapter.accounting', 'accounting system');
  return {
    ...none,
    listExports: () => Promise.resolve([]),
    readExport: none.refuse,
    writeUpload: none.refuse,
  };
};

const noDrop = (name: string, killSwitch: string, what: string): FileDrop => {
  const none = absent(name, killSwitch, what);
  return {
    ...none,
    listFiles: () => Promise.resolve([]),
    readText: none.refuse,
    readBytes: none.refuse,
  };
};

const noReader = (): AiModelClient => {
  const none = absent('reader', 'ai.extraction', 'reader');
  return { ...none, complete: none.refuse };
};

export interface Connections {
  /** Who is asking (seats.ts). */
  identity: IdentityProvider;
  files: FilePort;
  clock: Clock;
  /**
   * What reads a document's figures. This is the one place a reader is put in: the reader of
   * statements by their labels (decision 0041, D10) comes here, and nothing else changes.
   */
  reader?: AiModelClient;
}

/** Every connection of the private portal. Each is real, so production's own rule holds for them. */
export function connectionsOf({
  identity,
  files,
  clock,
  reader = noReader(),
}: Connections): AdapterSet {
  return {
    clock,
    identity,
    documents: keptDocuments(files, clock),
    mail: noMail,
    accounting: noAccounting(),
    weeklyDrop: noDrop('weekly_drop', 'adapter.weekly_drop', 'folder for weekly files'),
    opsDrop: noDrop('operations_drop', 'adapter.ops_drop', 'folder for operations workbooks'),
    lookThrough: noLookThrough,
    ai: reader,
    benchmarks: noBenchmarks,
  };
}
