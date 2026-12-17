import type { Clock } from './clock.js';
import { AdapterError, CircuitBreaker, withResilience } from './resilience.js';
import type { AdapterErrorCode } from './resilience.js';
import type { MethodKind, SlotMethods } from './slots.js';
import type { Adapter, KillSwitchReader } from './types.js';

/*
 * The guard on a connection (decision 0028, D6; docs/17 section 5): every method of a slot's
 * list runs through withResilience with the connection's switch, timeout, retries and breaker.
 * The switch is read on every call, so a connection that is off is refused before anything
 * reaches the other system. Reads are retried; writes never are. `info` and `healthCheck` pass
 * straight through (the check has its own rules, D25). One breaker per guarded adapter, on the
 * clock it is given, so a test can open and recover it on a fixed clock.
 *
 * Only a failure to reach the other system counts: a timeout, or an error of the network or the
 * file system that says "try again" (TRANSIENT_CODES). Anything else is the other system's own
 * answer (an item that is not there, a refusal of the stand-in) and goes back to the caller as it
 * is, as before the guard: never retried, never counted against the breaker, never wrapped. An
 * AdapterError the guard passes on carries the connection's name in words and, when the
 * connection is not answering, how long to wait (AdapterError.connection, retryAfterSeconds).
 */

/** A connection's timeout, retries (reads only) and breaker, as the registry states them. */
export interface GuardResilience {
  timeoutMs: number;
  retries: number;
  breakerFailures: number;
  breakerResetMs: number;
}

export interface GuardOptions<T extends Adapter> {
  /** The connection's kill switch, a key of ops.feature_flag. */
  switchKey: string;
  reader: KillSwitchReader;
  resilience: GuardResilience;
  /** The slot's list (slots.ts): which methods are guarded, and which are reads. */
  methods: SlotMethods<T>;
  /** The connection's name in words, from the registry. */
  connection: string;
  clock: Clock;
  /**
   * Told the code of each refusal the guard gives (switched off, nothing connected, not
   * answering), for the counted telemetry event connection.call_refused. Never told of an answer
   * or of the other system's own error, which pass through as they are.
   */
  onRefused?: (code: AdapterErrorCode) => void;
  /** Waits between retries; the real timer unless a test gives one. */
  sleep?: (ms: number) => Promise<void>;
}

/** Codes of the network and the file system that mean the other end could not be reached, for now. */
export const TRANSIENT_CODES: ReadonlySet<string> = new Set([
  'ETIMEDOUT',
  'ECONNRESET',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EAI_AGAIN',
  'EPIPE',
  'EBUSY',
  'EAGAIN',
]);

/** True for a failure to reach the other system: a timeout, or a transient error of the network or the disk. */
export function isReachFailure(error: unknown): boolean {
  if (error instanceof AdapterError) return error.code === 'timeout';
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && TRANSIENT_CODES.has(code);
}

/** The codes of a connection that is not answering, which the API asks a caller to retry later. */
const UNAVAILABLE: ReadonlySet<string> = new Set(['timeout', 'circuit_open', 'exhausted']);

const GUARDED = Symbol('pb.guarded');

/** The adapter a guard wraps, or undefined for one that is not guarded. */
export function unguarded<T extends Adapter>(adapter: T): T | undefined {
  return (adapter as { [GUARDED]?: T })[GUARDED];
}

/**
 * The same interface as `adapter`, with every method of the slot's list run through the
 * connection's switch, timeout, retries and breaker. The result holds `info`, `healthCheck` and
 * the listed methods, and nothing else of the adapter: a stand-in's own helpers are reached
 * through the unwrapped set (Runtime.raw).
 */
export function guard<T extends Adapter>(adapter: T, options: GuardOptions<T>): T {
  const breaker = new CircuitBreaker({
    failureThreshold: options.resilience.breakerFailures,
    resetAfterMs: options.resilience.breakerResetMs,
    clock: options.clock,
  });
  const retryAfterSeconds = Math.max(1, Math.ceil(options.resilience.breakerResetMs / 1000));
  const named = (error: AdapterError): AdapterError =>
    new AdapterError(error.message, error.code, error.adapter, {
      cause: error.cause,
      connection: options.connection,
      ...(UNAVAILABLE.has(error.code) ? { retryAfterSeconds } : {}),
    });
  const wrapped: Record<string | symbol, unknown> = {
    [GUARDED]: adapter,
    healthCheck: (...args: unknown[]) =>
      (adapter.healthCheck as (...a: unknown[]) => unknown).apply(adapter, args),
  };
  Object.defineProperty(wrapped, 'info', { get: () => adapter.info, enumerable: true });
  for (const [method, kind] of Object.entries<MethodKind>(options.methods)) {
    const methods = adapter as unknown as Record<string, unknown>;
    // The method is looked up at each call, so the call reaches whatever the adapter holds then.
    // An adapter without it (a test's bare stand-in for a slot it never calls) is guarded all the
    // same, and a call to the missing method fails as a programming error, never a reach failure.
    const call = (args: unknown[]): Promise<unknown> => {
      const target = methods[method];
      if (typeof target !== 'function')
        return Promise.reject(new TypeError(`${adapter.info.name} has no method ${method}`));
      return (target as (...a: unknown[]) => Promise<unknown>).apply(adapter, args);
    };
    wrapped[method] = async (...args: unknown[]): Promise<unknown> => {
      try {
        return await withResilience(adapter.info.name, () => call(args), {
          timeoutMs: options.resilience.timeoutMs,
          idempotent: kind === 'read',
          retries: options.resilience.retries,
          breaker,
          killSwitch: { reader: options.reader, key: options.switchKey },
          isRetryable: isReachFailure,
          passThrough: (error) => !isReachFailure(error),
          ...(options.sleep === undefined ? {} : { sleep: options.sleep }),
        });
      } catch (error) {
        if (!(error instanceof AdapterError)) throw error;
        options.onRefused?.(error.code);
        throw named(error);
      }
    };
  }
  // The object holds `info`, `healthCheck` and exactly the methods of the slot's list, which the
  // type SlotMethods<T> holds to T's own methods; TypeScript cannot see that through the loop.
  return wrapped as unknown as T;
}
