import {
  PROBE_MAX_BYTES,
  holdingsRefusal,
  probeAddress,
  probeAnswered,
  probeHeaders,
} from '@pb/validation';
import type { HoldingsLimits, HoldingsRefusal, TeamHoldingsSource } from '@pb/validation';
import { holdingsRequest } from './request.js';
import type { HoldingsRequestDeps } from './request.js';

/*
 * The Team holdings page's check of its connection, in the reader's browser (decision 0034,
 * Option A, slice A8): the request the check makes, under the reader's own sign-in, and the one
 * that tells a service the browser reached from one it could not reach at all. Where it asks and
 * how it reads the answer are @pb/validation's (holdings/probe.ts); the fetch, the wait and the
 * token are handed in, so the tests pass fakes and nothing here reaches a network of its own.
 * Nothing the service says is kept: the check comes to whole or one of the read's reasons.
 */

export interface ProbeDeps extends HoldingsRequestDeps {
  /** The sign-in's token function: a token for the one scope, or null when there is none to give. */
  token: () => Promise<string | null>;
}

/**
 * One check, as a read through the sign-in takes it: whole, or refused with one of the read's
 * reasons, and whether a token went with it. A refusal for the sign-in with no token sent is
 * Microsoft wanting the reader; one with a token sent is the service refusing that token.
 */
export type ProbeAttempt =
  { ok: true } | { ok: false; refusal: HoldingsRefusal; tokenSent: boolean };

/** Asks the service once (and a busy one again as the read's limits allow), with the reader's token. */
export async function probeSource(
  source: TeamHoldingsSource,
  limits: Pick<HoldingsLimits, 'requestTimeoutMs' | 'maxRetries' | 'maxRetryAfterMs'>,
  deps: ProbeDeps,
): Promise<ProbeAttempt> {
  const bearer = await deps.token();
  if (bearer === null) return { ok: false, refusal: holdingsRefusal('sign_in'), tokenSent: false };
  const headers = { ...probeHeaders(source), Authorization: `Bearer ${bearer}` };
  const answer = await holdingsRequest(
    probeAddress(source),
    headers,
    PROBE_MAX_BYTES,
    limits,
    deps,
  );
  if (!answer.ok) return { ok: false, refusal: holdingsRefusal(answer.reason), tokenSent: true };
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(answer.bytes);
  } catch {
    return { ok: false, refusal: holdingsRefusal('unreadable'), tokenSent: true };
  }
  return probeAnswered(text, source)
    ? { ok: true }
    : { ok: false, refusal: holdingsRefusal('unreadable'), tokenSent: true };
}

/**
 * Whether the service's host answers this browser at all, asked after a request the browser
 * failed: the same address once more, with no token, no header, no cookie and no referrer, in the
 * mode whose answer a page may not read. In that mode the browser hands back an empty answer
 * whenever the host answered, whatever the host said and whether or not it lets pages read its
 * answers, and fails only when the host could not be reached. So a request that failed while the
 * host answers was a CORS failure, and one that failed with the host silent too was not reached.
 * Nothing of the answer can be read, and nothing is.
 */
export async function hostAnswers(
  address: string,
  limits: Pick<HoldingsLimits, 'requestTimeoutMs'>,
  deps: Pick<HoldingsRequestDeps, 'fetch' | 'signal'>,
): Promise<boolean> {
  if (deps.signal?.aborted === true) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), limits.requestTimeoutMs);
  const stop = (): void => controller.abort();
  deps.signal?.addEventListener('abort', stop);
  try {
    await deps.fetch(address, {
      method: 'GET',
      mode: 'no-cors',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    deps.signal?.removeEventListener('abort', stop);
  }
}
