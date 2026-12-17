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

  it("reads a status as the caller's own reason where it names one, and every other as every service's", async () => {
    const answering =
      (status: number): HoldingsFetch =>
      () =>
        Promise.resolve(new Response(null, { status }));
    const own = { 400: 'changed_columns' } as const;
    expect(await holdingsRequest(ADDRESS, {}, 1000, LIMITS, deps(answering(400)), own)).toEqual({
      ok: false,
      reason: 'changed_columns',
    });
    expect(await holdingsRequest(ADDRESS, {}, 1000, LIMITS, deps(answering(400)))).toEqual({
      ok: false,
      reason: 'unexpected',
    });
    expect(await holdingsRequest(ADDRESS, {}, 1000, LIMITS, deps(answering(403)), own)).toEqual({
      ok: false,
      reason: 'denied',
    });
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
