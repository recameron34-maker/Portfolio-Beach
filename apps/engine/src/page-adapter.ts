import { HttpException, RequestMethod, StreamableFile } from '@nestjs/common';
import { AbstractHttpAdapter } from '@nestjs/core';
import { PageRouter, RequestRefusal, jsonBodyReader } from './page-router.js';
import type { ErrorHandler, Handler, PageRequest, PageResponse } from './page-router.js';
import type { EngineRequest, EngineResponse } from './protocol.js';

/** What a page has no use for says so, instead of doing nothing and being missed. */
const notHere = (what: string): never => {
  throw new Error(`${what} is not part of the page adapter: it answers a page, not a site.`);
};

/** The whole of a file's stream. The API makes its files in memory, so nothing is held back. */
async function bytesOf(stream: AsyncIterable<unknown>): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of stream) {
    if (!(chunk instanceof Uint8Array)) throw new TypeError('A file can only be sent as bytes.');
    chunks.push(chunk);
  }
  const whole = new Uint8Array(chunks.reduce((length, chunk) => length + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    whole.set(chunk, at);
    at += chunk.length;
  }
  return whole;
}

/**
 * Nest's application without a server (decision 0041, D1): the controllers, guards, interceptors
 * and filters of the API are registered here exactly as they are for Express, and `handle`
 * answers a request of the page.
 */
export class PageAdapter extends AbstractHttpAdapter<null, PageRequest, PageResponse> {
  readonly #router = new PageRouter();

  handle(request: EngineRequest): Promise<EngineResponse> {
    return this.#router.handle(request);
  }

  override use(...given: [Handler | ErrorHandler] | [string, Handler | ErrorHandler]): this {
    this.#router.use(...given);
    return this;
  }

  override get(path: unknown, handler?: Handler): this {
    return this.#route('GET', path, handler);
  }

  override post(path: unknown, handler?: Handler): this {
    return this.#route('POST', path, handler);
  }

  override put(path: unknown, handler?: Handler): this {
    return this.#route('PUT', path, handler);
  }

  override patch(path: unknown, handler?: Handler): this {
    return this.#route('PATCH', path, handler);
  }

  override delete(path: unknown, handler?: Handler): this {
    return this.#route('DELETE', path, handler);
  }

  override all(path: unknown, handler?: Handler): this {
    return this.#route('ALL', path, handler);
  }

  #route(method: string, path: unknown, handler: Handler | undefined): this {
    if (typeof path !== 'string' || handler === undefined)
      throw new Error('A route of the page adapter is one path and one handler.');
    this.#router.route(method, path, handler);
    return this;
  }

  /**
   * What Nest's `app.useBodyParser('json', { limit, type })` does, with the limit in bytes and
   * the type, when there is one, a question asked of each request.
   */
  useBodyParser(
    type: string,
    _rawBody: boolean,
    options: { limit?: number; type?: (req: PageRequest) => boolean },
  ): this {
    if (type !== 'json' || options.limit === undefined)
      throw new Error('The page adapter reads JSON bodies only, up to a limit in bytes.');
    return this.use(jsonBodyReader(options.limit, options.type));
  }

  /** Middleware of Nest: a path ending in $ is meant exactly, any other with what is below it. */
  createMiddlewareFactory(method: RequestMethod): (path: string, callback: unknown) => unknown {
    return (path, callback) => {
      const handler = callback as Handler;
      if (path.endsWith('$')) return this.all(path.slice(0, -1), handler);
      return method === RequestMethod.ALL
        ? this.use(path, handler)
        : this.#route(RequestMethod[method], path, handler);
    };
  }

  setErrorHandler(handler: ErrorHandler): this {
    return this.use(handler);
  }

  setNotFoundHandler(handler: Handler): this {
    return this.use(handler);
  }

  reply(response: PageResponse, body: unknown, statusCode?: number): unknown {
    if (statusCode !== undefined) response.status(statusCode);
    if (body instanceof StreamableFile) return this.#sendFile(response, body);
    if (body === undefined || body === null) return response.send();
    // Nest sends every object as JSON, bytes too, and a bare value as its text.
    return typeof body === 'object'
      ? response.json(body)
      : response.send(`${body as string | number | boolean | bigint}`);
  }

  async #sendFile(response: PageResponse, file: StreamableFile): Promise<void> {
    const { type, disposition, length } = file.getHeaders();
    for (const [name, value] of [
      ['content-type', type],
      ['content-disposition', disposition],
      ['content-length', length],
    ] as const)
      if (value !== undefined && !response.hasHeader(name)) response.setHeader(name, value);
    response.send(await bytesOf(file.getStream()));
  }

  /** The carrier's own refusals are exceptions of the framework, as Express's are. */
  override mapException(error: unknown): unknown {
    return error instanceof RequestRefusal
      ? new HttpException(error.message, error.status, { cause: error })
      : error;
  }

  status(response: PageResponse, statusCode: number): PageResponse {
    return response.status(statusCode);
  }

  end(response: PageResponse, message?: string): PageResponse {
    return response.end(message);
  }

  isHeadersSent(response: PageResponse): boolean {
    return response.headersSent;
  }

  getHeader(response: PageResponse, name: string): unknown {
    return response.getHeader(name);
  }

  setHeader(response: PageResponse, name: string, value: string | string[]): PageResponse {
    return response.setHeader(name, value);
  }

  appendHeader(response: PageResponse, name: string, value: string | string[]): PageResponse {
    return response.appendHeader(name, value);
  }

  getRequestHostname(): string {
    return 'page';
  }

  getRequestMethod(request: PageRequest): string {
    return request.method;
  }

  getRequestUrl(request: PageRequest): string {
    return request.originalUrl;
  }

  getType(): string {
    return 'page';
  }

  /** The first route that matches answers, in the order they were registered. */
  isRouteOrderSensitive(): boolean {
    return true;
  }

  getRouteMatchingOptions(): { caseSensitive: boolean; ignoreTrailingSlash: boolean } {
    return { caseSensitive: false, ignoreTrailingSlash: true };
  }

  /** The API has one version, in its paths, so there is nothing to choose between. */
  applyVersionFilter(handler: Handler): () => Handler {
    return () => handler;
  }

  initHttpServer(): void {
    this.httpServer = null;
  }

  close(): void {
    // No server, so nothing to stop.
  }

  registerParserMiddleware(): never {
    return notHere('The default body reader');
  }

  enableCors(): never {
    return notHere('Allowing other sites');
  }

  useStaticAssets(): never {
    return notHere('Serving files');
  }

  setViewEngine(): never {
    return notHere('Drawing views');
  }

  render(): never {
    return notHere('Drawing views');
  }

  redirect(): never {
    return notHere('Sending a reader elsewhere');
  }
}
