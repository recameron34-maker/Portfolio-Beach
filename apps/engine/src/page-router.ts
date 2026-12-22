import type { EngineRequest, EngineResponse } from './protocol.js';

/*
 * A chain of handlers without a server (decision 0041, D1). It carries a request the way Express
 * carries one for the API's server: the same order, the same matching, the same answer for the
 * same code. page-adapter.ts gives it to Nest; page-adapter.test.ts runs the same handlers
 * through both and compares.
 *
 * What a server adds for a connection is left out: there is none. Nor is there the tag Express
 * makes of every body, which is for a cache: no answer is kept (apps/api/src/common/request-rules.ts).
 */

export type Next = (error?: unknown) => void;
export type Handler = (request: PageRequest, response: PageResponse, next: Next) => unknown;
/** Four parameters mark a handler that takes the errors of those before it, as in Express. */
export type ErrorHandler = (
  error: unknown,
  request: PageRequest,
  response: PageResponse,
  next: Next,
) => unknown;

type Params = Record<string, string | string[]>;
type HeaderValue = string | number | readonly string[];

/** The values of a header, which may have been given one or several. */
const listOf = (value: HeaderValue): readonly string[] =>
  typeof value === 'object' ? value : [String(value)];

const encoder = new TextEncoder();

/** A map of names the request brings, which must not reach the properties every object has. */
const bare = <T>(): Record<string, T> => Object.create(null) as Record<string, T>;

/**
 * What the carrier itself refuses, before any handler of the API sees the request: a body it
 * cannot read, or a path that is not text. `type` is what the API's filter knows a refused body
 * by (apps/api/src/common/problem.ts).
 */
export class RequestRefusal extends Error {
  constructor(
    readonly status: number,
    readonly type: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

const pathOf = (url: string): string => url.split('?', 1)[0] ?? '';

/** The words of a query; one that is repeated becomes a list. */
function readQuery(search: string): Params {
  const query: Params = bare();
  for (const [name, value] of new URLSearchParams(search)) {
    const before = query[name];
    if (before === undefined) query[name] = value;
    else if (Array.isArray(before)) before.push(value);
    else query[name] = [before, value];
  }
  return query;
}

/** Header names in small letters, as a server gives them; a name sent twice is one list. */
function readHeaders(sent: Record<string, string>): Record<string, string | undefined> {
  const headers = bare<string | undefined>();
  for (const [name, value] of Object.entries(sent)) {
    const key = name.toLowerCase();
    const before = headers[key];
    headers[key] = before === undefined ? value.trim() : `${before}, ${value.trim()}`;
  }
  return headers;
}

/** A request as the API's code reads one. */
export class PageRequest {
  readonly method: string;
  readonly originalUrl: string;
  readonly headers: Record<string, string | undefined>;
  readonly query: Params;
  /** The body as it was sent; a body reader turns it into `body`. */
  readonly sent: string | null;
  url: string;
  baseUrl = '';
  params: Params = bare();
  route: { readonly path: string } | undefined;
  body: unknown;

  constructor(input: EngineRequest) {
    if (!input.path.startsWith('/'))
      throw new Error('The path of a request must start with /, such as /api/v1/investments.');
    // The address as a browser would send it: encoded, and without what follows a #.
    const { pathname, search } = new URL(`https://page.invalid${input.path}`);
    this.method = input.method.toUpperCase();
    this.originalUrl = `${pathname}${search}`;
    this.url = this.originalUrl;
    this.headers = readHeaders(input.headers);
    this.query = readQuery(search);
    this.sent = input.body;
  }

  get path(): string {
    return pathOf(this.url);
  }

  header(name: string): string | undefined {
    return this.headers[name.toLowerCase()];
  }

  get(name: string): string | undefined {
    return this.header(name);
  }
}

/** The content type of a text: what was asked for, always in UTF-8. */
const asUtf8 = (type: string): string =>
  [
    ...type
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part !== '' && !/^charset=/i.test(part)),
    'charset=utf-8',
  ].join('; ');

/** An answer as the API's code writes one. It is sent once, whole. */
export class PageResponse {
  statusCode = 200;
  headersSent = false;
  readonly #headers = new Map<string, HeaderValue>();
  readonly #listeners: { event: string; run: () => void }[] = [];

  constructor(
    readonly req: PageRequest,
    private readonly answered: (answer: EngineResponse) => void,
  ) {}

  setHeader(name: string, value: HeaderValue): this {
    this.#headers.set(name.toLowerCase(), value);
    return this;
  }

  getHeader(name: string): HeaderValue | undefined {
    return this.#headers.get(name.toLowerCase());
  }

  hasHeader(name: string): boolean {
    return this.#headers.has(name.toLowerCase());
  }

  removeHeader(name: string): void {
    this.#headers.delete(name.toLowerCase());
  }

  appendHeader(name: string, value: string | readonly string[]): this {
    const before = this.getHeader(name);
    return this.setHeader(name, [
      ...(before === undefined ? [] : listOf(before)),
      ...listOf(value),
    ]);
  }

  status(code: number): this {
    this.statusCode = code;
    return this;
  }

  type(type: string): this {
    return this.setHeader('content-type', type);
  }

  json(body: unknown): this {
    if (!this.hasHeader('content-type')) this.type('application/json');
    return this.send(JSON.stringify(body));
  }

  /** Text is HTML and bytes are a file unless a type says otherwise; anything else is JSON. */
  send(body?: unknown): this {
    if (body === undefined || body === null) return this.#finish(new Uint8Array(0));
    if (body instanceof Uint8Array) {
      if (!this.hasHeader('content-type')) this.type('application/octet-stream');
      return this.#finish(body);
    }
    if (typeof body !== 'string') return this.json(body);
    this.type(asUtf8(String(this.getHeader('content-type') ?? 'text/html')));
    return this.#finish(encoder.encode(body));
  }

  end(body?: string | Uint8Array): this {
    return this.#finish(
      typeof body === 'string' ? encoder.encode(body) : (body ?? new Uint8Array(0)),
    );
  }

  on(event: string, run: () => void): this {
    this.#listeners.push({ event, run });
    return this;
  }

  /** An answer finishes once, so there is nothing to take off. */
  once(event: string, run: () => void): this {
    return this.on(event, run);
  }

  #finish(sent: Uint8Array): this {
    if (this.headersSent) throw new Error('The answer to this request was already sent.');
    this.headersSent = true;
    // These statuses say there is no body, so what describes one goes too.
    const none = [204, 205, 304].includes(this.statusCode);
    const body = none ? new Uint8Array(0) : sent;
    if (none && this.statusCode !== 205) {
      this.removeHeader('content-type');
      this.removeHeader('content-length');
    } else if (none || !this.hasHeader('content-length')) {
      this.setHeader('content-length', body.length);
    }
    this.answered({
      status: this.statusCode,
      headers: Object.fromEntries(
        [...this.#headers].map(([name, value]) => [name, listOf(value).join(', ')]),
      ),
      body: this.req.method === 'HEAD' ? new Uint8Array(0) : body,
    });
    queueMicrotask(() => {
      for (const event of ['finish', 'close'])
        for (const listener of this.#listeners) if (listener.event === event) listener.run();
    });
    return this;
  }
}

type Part =
  | { readonly kind: 'word'; readonly text: string }
  | { readonly kind: 'param' | 'rest'; readonly name: string };

/** One slash at the end makes no difference to a route. */
const partsOf = (path: string): string[] => {
  const inner = path.replace(/^\//, '').replace(/\/$/, '');
  return inner === '' ? [] : inner.split('/');
};

/** The patterns the API's routes use, and no other: words, `:param`, and `*rest` at the end. */
function readPattern(pattern: string): Part[] {
  const words = partsOf(pattern);
  return words.map((word, i) => {
    const name = word.slice(1);
    const named = /^\w+$/.test(name);
    if (word.startsWith(':') && named) return { kind: 'param', name };
    if (word.startsWith('*') && named && i === words.length - 1) return { kind: 'rest', name };
    if (/^[\w.~-]+$/.test(word)) return { kind: 'word', text: word.toLowerCase() };
    throw new Error(`The page adapter does not know the route pattern ${pattern}`);
  });
}

function decoded(value: string, name: string): string {
  try {
    return decodeURIComponent(value);
  } catch (error) {
    throw new RequestRefusal(400, 'param.decode.failed', `Failed to decode param '${name}'`, {
      cause: error,
    });
  }
}

interface Match {
  params: Params;
  /** The part of the path the pattern covers. */
  covered: string;
}

/**
 * What a pattern says of a path; undefined when it does not match. A route covers the whole
 * path, middleware covers it and everything below. Letters may be of either case.
 */
function compile(pattern: string, whole: boolean): (path: string) => Match | undefined {
  const parts = readPattern(pattern);
  return (path) => {
    const have = partsOf(path);
    const last = parts.at(-1);
    if (last?.kind !== 'rest' && whole && have.length > parts.length) return undefined;
    for (const [i, part] of parts.entries()) {
      const value = have[i];
      if (part.kind === 'rest' ? have.slice(i).join('/') === '' : !value) return undefined;
      if (part.kind === 'word' && part.text !== value?.toLowerCase()) return undefined;
    }
    // Decoded only once the whole path has matched: a value that is not text is then a refusal.
    const params: Params = bare();
    for (const [i, part] of parts.entries()) {
      if (part.kind === 'param') params[part.name] = decoded(have[i] ?? '', part.name);
      if (part.kind === 'rest')
        params[part.name] = have.slice(i).map((value) => decoded(value, part.name));
    }
    const taken = last?.kind === 'rest' ? have : have.slice(0, parts.length);
    return { params, covered: taken.length === 0 ? '' : `/${taken.join('/')}` };
  };
}

interface Layer {
  /** The method of a route, 'ALL' for a route of every method, undefined for middleware. */
  readonly method: string | undefined;
  readonly path: string;
  readonly match: (path: string) => Match | undefined;
  readonly handler: Handler | ErrorHandler;
}

export class PageRouter {
  readonly #layers: Layer[] = [];

  use(...given: [Handler | ErrorHandler] | [string, Handler | ErrorHandler]): this {
    const [path, handler] = given.length === 2 ? given : ['/', given[0]];
    this.#layers.push({ method: undefined, path, match: compile(path, false), handler });
    return this;
  }

  route(method: string, path: string, handler: Handler): this {
    this.#layers.push({ method, path, match: compile(path, true), handler });
    return this;
  }

  /**
   * Answers one request. An error no handler takes comes back as a rejection, and a request no
   * handler answers as an empty 404.
   */
  handle(input: EngineRequest): Promise<EngineResponse> {
    return new Promise((resolve, reject) => {
      const request = new PageRequest(input);
      this.#dispatch(request, new PageResponse(request, resolve), reject);
    });
  }

  #dispatch(req: PageRequest, res: PageResponse, failed: (error: unknown) => void): void {
    const { url } = req;
    let at = 0;
    const next: Next = (passed) => {
      let error = passed;
      // What middleware took off the address is put back for the next in line.
      req.url = url;
      req.baseUrl = '';
      for (let layer = this.#layers[at++]; layer !== undefined; layer = this.#layers[at++]) {
        let match: Match | undefined;
        try {
          match = layer.match(req.path);
        } catch (refusal) {
          error ??= refusal;
        }
        if (match === undefined || !takes(layer, req.method, error)) continue;
        if (layer.method !== undefined) req.route = { path: layer.path };
        else if (match.covered !== '') {
          const below = url.slice(match.covered.length);
          req.baseUrl = match.covered;
          req.url = below.startsWith('/') ? below : `/${below}`;
        }
        req.params = match.params;
        run(layer.handler, error, req, res, next);
        return;
      }
      if (error !== undefined && error !== null) failed(error);
      else res.status(404).send();
    };
    next();
  }
}

/** A route takes a request of its method; an error is taken only by a handler made for one. */
function takes(layer: Layer, method: string, error: unknown): boolean {
  const pending = error !== undefined && error !== null;
  if (pending !== (layer.handler.length === 4)) return false;
  return (
    layer.method === undefined ||
    layer.method === 'ALL' ||
    layer.method === method ||
    (layer.method === 'GET' && method === 'HEAD')
  );
}

/** Runs a handler; what it throws, now or in the promise it returns, goes to the next in line. */
function run(
  handler: Handler | ErrorHandler,
  error: unknown,
  req: PageRequest,
  res: PageResponse,
  next: Next,
): void {
  const passOn = (thrown: unknown): void => next(thrown ?? new Error('A handler failed'));
  try {
    const returned =
      handler.length === 4
        ? (handler as ErrorHandler)(error, req, res, next)
        : (handler as Handler)(req, res, next);
    if (returned instanceof Promise) returned.catch(passOn);
  } catch (thrown) {
    passOn(thrown);
  }
}

/** The length of a text in UTF-8, without writing it out when it is over the limit anyway. */
const isOver = (text: string, limitBytes: number): boolean =>
  text.length > limitBytes || encoder.encode(text).length > limitBytes;

/**
 * Reads a JSON body into `body`, as the server's reader does: only when the request says it is
 * JSON, only an object or a list, and not over the limit. A request without a body keeps none,
 * except that an empty one which says it is JSON counts as an empty object. With `reads`, only
 * the requests it says yes to; a body another reader has read already is left alone.
 */
export function jsonBodyReader(
  limitBytes: number,
  reads: (req: PageRequest) => boolean = () => true,
): Handler {
  return (req, _res, next) => {
    if (req.body !== undefined || !reads(req)) return next();
    const isJson = req.header('content-type')?.split(';')[0]?.trim().toLowerCase();
    // A browser sends the length of nothing for these two methods, and no length for the others.
    const hasBody = req.sent !== null || req.method === 'POST' || req.method === 'PUT';
    if (isJson !== 'application/json' || !hasBody) return next();
    // It is text already: no character set to ask about, and nothing compressed. An unseen mark
    // at its start is not a part of it.
    const text = (req.sent ?? '').replace(/^\ufeff/, '');
    if (isOver(text, limitBytes))
      return next(new RequestRefusal(413, 'entity.too.large', 'request entity too large'));
    if (text === '') {
      req.body = {};
      return next();
    }
    try {
      if (!/^[ \t\n\r]*[[{]/.test(text)) throw new SyntaxError('not an object or a list');
      req.body = JSON.parse(text);
    } catch (error) {
      return next(
        new RequestRefusal(400, 'entity.parse.failed', 'the body is not JSON', { cause: error }),
      );
    }
    return next();
  };
}
