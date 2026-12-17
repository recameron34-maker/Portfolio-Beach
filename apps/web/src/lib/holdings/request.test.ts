import definitions from '../../../../../config/definitions.json';
import { holdingsLimitsFrom } from '@pb/validation';
import { describe, expect, it } from 'vitest';
import { holdingsRequest } from './request.js';
import type { HoldingsFetch } from './request.js';

/*
 * One request of the Team holdings read (decision 0034, slice A3) against fakes: the timeout,
 * the Retry-After limit and a redirect. Nothing here reaches a network.
 */

const LIMITS = { ...holdingsLimitsFrom(definitions), requestTimeoutMs: 20 };
const ADDRESS = 'https://synthetic-team.crm.dynamics.example/api/data/v9.2/synth_teamholdings';

/** A fetch that answers only when its signal aborts, as a stalled service does. */
const stalled: HoldingsFetch = (_address, init) =>
  new Promise((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  });

/** A fetch whose answer's body never ends until its signal aborts. */
const stalledBody: HoldingsFetch = (_address, init) => {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array([123]));
      init.signal?.addEventListener('abort', () =>
        controller.error(new DOMException('aborted', 'AbortError')),
      );
    },
  });
  return Promise.resolve(new Response(body));
};

const deps = (fetch: HoldingsFetch, waits: number[] = []) => ({
  fetch,
  wait: (ms: number) => (waits.push(ms), Promise.resolve()),
});

describe('holdingsRequest', () => {
  it('refuses as a timeout a request whose answer, or whose body, never comes', async () => {
    expect(await holdingsRequest(ADDRESS, {}, 1000, LIMITS, deps(stalled))).toEqual({
      ok: false,
      reason: 'timeout',
    });
    expect(await holdingsRequest(ADDRESS, {}, 1000, LIMITS, deps(stalledBody))).toEqual({
      ok: false,
      reason: 'timeout',
    });
  });

  it('gives up at once when the service asks for a wait longer than allowed, or for one by date', async () => {
    for (const after of [
      String(LIMITS.maxRetryAfterMs / 1000 + 1),
      'Wed, 21 Oct 2099 07:28:00 GMT',
    ]) {
      let asked = 0;
      const waits: number[] = [];
      const fetch: HoldingsFetch = () => {
        asked += 1;
        return Promise.resolve(
          new Response(null, { status: 503, headers: { 'Retry-After': after } }),
        );
      };
      expect(await holdingsRequest(ADDRESS, {}, 1000, LIMITS, deps(fetch, waits))).toEqual({
        ok: false,
        reason: 'busy',
      });
      expect(asked).toBe(1);
      expect(waits).toEqual([]);
    }
  });

  it("reads a status the caller names from the answer's text, and every other as every service's", async () => {
    const answering =
      (status: number, body: BodyInit | null = null, headers: HeadersInit = {}): HoldingsFetch =>
      () =>
        Promise.resolve(new Response(body, { status, headers }));
    const texts: string[] = [];
    const own = {
      400: (text: string) => (texts.push(text), text === 'gone' ? 'changed_columns' : 'unexpected'),
    } as const;
    const ask = (fetch: HoldingsFetch) =>
      holdingsRequest(ADDRESS, {}, 1000, LIMITS, deps(fetch), own);
    expect(await ask(answering(400, 'gone'))).toEqual({ ok: false, reason: 'changed_columns' });
    expect(await ask(answering(400, 'something else'))).toEqual({
      ok: false,
      reason: 'unexpected',
    });
    expect(texts).toEqual(['gone', 'something else']);
    // A caller that names no status reads a 400 as every service's.
    expect(await holdingsRequest(ADDRESS, {}, 1000, LIMITS, deps(answering(400, 'gone')))).toEqual({
      ok: false,
      reason: 'unexpected',
    });
    expect(await ask(answering(403, 'gone'))).toEqual({ ok: false, reason: 'denied' });
    // An answer past the cap, declared or read, or not text, is not read: it is unexpected.
    const long = 'x'.repeat(64 * 1024);
    expect(await ask(answering(400, long))).toEqual({ ok: false, reason: 'unexpected' });
    expect(await ask(answering(400, 'gone', { 'Content-Length': String(1 << 20) }))).toEqual({
      ok: false,
      reason: 'unexpected',
    });
    expect(await ask(answering(400, new Uint8Array([0xff, 0xfe])))).toEqual({
      ok: false,
      reason: 'unexpected',
    });
    expect(texts).toEqual(['gone', 'something else']);
  });

  it('stops, or times out, while it reads the text of a status the caller names', async () => {
    const own = { 400: () => 'changed_columns' as const };
    const fetch: HoldingsFetch = (address, init) =>
      stalledBody(address, init).then((answer) => new Response(answer.body, { status: 400 }));
    expect(await holdingsRequest(ADDRESS, {}, 1000, LIMITS, deps(fetch), own)).toEqual({
      ok: false,
      reason: 'timeout',
    });
    const reader = new AbortController();
    const stopping = holdingsRequest(
      ADDRESS,
      {},
      1000,
      { ...LIMITS, requestTimeoutMs: 60_000 },
      { ...deps(fetch), signal: reader.signal },
      own,
    );
    setTimeout(() => reader.abort(), 5);
    expect(await stopping).toEqual({ ok: false, reason: 'stopped' });
  });

  it('follows no redirect, and reads the opaque answer a browser gives for one as redirected', async () => {
    let init: RequestInit | undefined;
    const fetch: HoldingsFetch = (_address, given) => {
      init = given;
      const answer = new Response(null, { status: 200 });
      Object.defineProperty(answer, 'type', { value: 'opaqueredirect' });
      return Promise.resolve(answer);
    };
    expect(await holdingsRequest(ADDRESS, {}, 1000, LIMITS, deps(fetch))).toEqual({
      ok: false,
      reason: 'redirected',
    });
    expect(init?.redirect).toBe('manual');
  });
});
