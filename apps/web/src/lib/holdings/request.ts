import type { HoldingsLimits, HoldingsRefusalReason } from '@pb/validation';

/*
 * One request of the Team holdings read (decision 0034, Option A, slice A3): the fetch the page
 * makes, with the read's limits around it. The fetch, the clock's wait and the access token are
 * handed in, so nothing here reaches a network of its own and the tests pass a fake. A request
 * follows no redirect, takes a body only up to its cap, runs no longer than the limit, and asks a
 * busy service again only as often and as late as the limits allow. Whatever goes wrong becomes
 * one of the read's closed reasons; nothing the service said is kept.
 */

export type HoldingsFetch = (input: string, init: RequestInit) => Promise<Response>;

export interface HoldingsRequestDeps {
  fetch: HoldingsFetch;
  /** Waits the milliseconds given; the tests pass one that does not wait. */
  wait: (ms: number) => Promise<void>;
  /** Stops the read when the reader leaves the page or reads again. */
  signal?: AbortSignal;
}

export type HoldingsBody =
  { ok: true; bytes: Uint8Array } | { ok: false; reason: HoldingsRefusalReason };

/**
 * Statuses a service gives a meaning of its own, each read from the answer's text into the reason
 * the read is refused for (the table read's 400, table.ts). The text is read up to a small cap and
 * only to choose the reason: it is not kept, shown or logged.
 */
export type HoldingsStatusReadings = Readonly<
  Partial<Record<number, (text: string) => HoldingsRefusalReason>>
>;

/** The most of an error answer read to tell what it means: Microsoft's are one short JSON object. */
const ERROR_TEXT_MAX_BYTES = 16 * 1024;

class Refused extends Error {
  constructor(public readonly reason: HoldingsRefusalReason) {
    super(reason);
  }
}

/** The reason a status refuses a read for, or null for a status of success. */
export function reasonOfStatus(status: number): HoldingsRefusalReason | null {
  if (status >= 200 && status < 300) return null;
  if (status === 401) return 'sign_in';
  if (status === 403) return 'denied';
  if (status === 404) return 'not_found';
  if (status === 429 || status === 503) return 'busy';
  if (status >= 300 && status < 400) return 'redirected';
  return 'unexpected';
}

/**
 * The wait a Retry-After header asks for: null when there is none, the seconds when it is a
 * whole number of them, and Infinity for any other form (an HTTP date among them), which is read
 * as longer than the read allows, so the busy service is not asked again early.
 */
function retryAfterMs(response: Response): number | null {
  const value = response.headers.get('Retry-After');
  if (value === null || value.trim() === '') return null;
  return /^\d{1,6}$/.test(value.trim()) ? Number(value.trim()) * 1000 : Number.POSITIVE_INFINITY;
}

async function bodyOf(response: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = response.headers.get('Content-Length');
  if (declared !== null && /^\d+$/.test(declared) && Number(declared) > maxBytes)
    throw new Refused('too_large');
  if (response.body === null) return new Uint8Array(0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Refused('too_large');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/**
 * The text of an error answer, or null when it cannot be read whole as UTF-8 within the cap (or
 * its read fails); the body is let go either way.
 */
async function errorTextOf(response: Response): Promise<string | null> {
  try {
    const bytes = await bodyOf(response, ERROR_TEXT_MAX_BYTES);
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // A body refused by its declared length is not yet locked; one read in part is let go already.
    if (response.body !== null && !response.body.locked)
      await response.body.cancel().catch(() => undefined);
    return null;
  }
}

/**
 * Fetches one address with a GET and returns its body, or the reason the read is refused.
 * `headers` carries the access token where the address needs one; a download address gets none.
 * `readings` reads a status the service gives a meaning of its own from the answer's text, in
 * place of the reason every service shares (the table read's 400, table.ts); an answer it cannot
 * read within the cap is unexpected.
 */
export async function holdingsRequest(
  address: string,
  headers: Record<string, string>,
  maxBytes: number,
  limits: Pick<HoldingsLimits, 'requestTimeoutMs' | 'maxRetries' | 'maxRetryAfterMs'>,
  deps: HoldingsRequestDeps,
  readings: HoldingsStatusReadings = {},
): Promise<HoldingsBody> {
  const aborted = (): boolean => deps.signal?.aborted === true;
  for (let attempt = 0; ; attempt += 1) {
    if (aborted()) return { ok: false, reason: 'stopped' };
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, limits.requestTimeoutMs);
    const stop = (): void => controller.abort();
    deps.signal?.addEventListener('abort', stop);
    try {
      let response: Response;
      try {
        response = await deps.fetch(address, {
          method: 'GET',
          headers,
          redirect: 'manual',
          credentials: 'omit',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
          signal: controller.signal,
        });
      } catch {
        if (aborted()) return { ok: false, reason: 'stopped' };
        return { ok: false, reason: timedOut ? 'timeout' : 'unreachable' };
      }
      // A redirect is never followed: with 'manual' a browser hands back an opaque redirect.
      const reading = response.type === 'opaqueredirect' ? undefined : readings[response.status];
      if (reading !== undefined) {
        const text = await errorTextOf(response);
        if (aborted()) return { ok: false, reason: 'stopped' };
        if (text === null) return { ok: false, reason: timedOut ? 'timeout' : 'unexpected' };
        return { ok: false, reason: reading(text) };
      }
      const reason =
        response.type === 'opaqueredirect' ? 'redirected' : reasonOfStatus(response.status);
      if (reason === 'busy') {
        const after = retryAfterMs(response) ?? 1000 * (attempt + 1);
        await response.body?.cancel();
        if (attempt >= limits.maxRetries || after > limits.maxRetryAfterMs)
          return { ok: false, reason };
        clearTimeout(timer);
        await deps.wait(after);
        continue;
      }
      if (reason !== null) {
        await response.body?.cancel();
        return { ok: false, reason };
      }
      try {
        return { ok: true, bytes: await bodyOf(response, maxBytes) };
      } catch (error) {
        if (error instanceof Refused) return { ok: false, reason: error.reason };
        if (aborted()) return { ok: false, reason: 'stopped' };
        return { ok: false, reason: timedOut ? 'timeout' : 'unreachable' };
      }
    } finally {
      clearTimeout(timer);
      deps.signal?.removeEventListener('abort', stop);
    }
  }
}
