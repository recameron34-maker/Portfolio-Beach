import type { Clock } from './clock.js';
import type {
  AccountingSystem,
  Adapter,
  AiModelClient,
  BenchmarkProvider,
  DocumentStore,
  FileDrop,
  IdentityProvider,
  LookThroughProvider,
  MailSource,
} from './types.js';

/** Everything the application reaches outside itself, resolved once at startup. */
export interface AdapterSet {
  clock: Clock;
  identity: IdentityProvider;
  documents: DocumentStore;
  mail: MailSource;
  accounting: AccountingSystem;
  /** Where weekly report value files are dropped (CSV). */
  weeklyDrop: FileDrop;
  /** Where operations workbooks are dropped (XLSX). */
  opsDrop: FileDrop;
  lookThrough: LookThroughProvider;
  ai: AiModelClient;
  benchmarks: BenchmarkProvider;
}

export interface GuardEnvironment {
  NODE_ENV?: string | undefined;
  PB_MOCK_IDENTITY?: string | undefined;
}

export class ProductionGuardError extends Error {
  constructor(public readonly offenders: string[]) {
    super(`refusing to start in production with mock components: ${offenders.join(', ')}`);
    this.name = 'ProductionGuardError';
  }
}

/**
 * A start refused anywhere, production or not, for a reason that is not a stand-in in production
 * (decision 0028, specification section 4.6): a setting that names nothing that can run, the two
 * locks of sign-in disagreeing, a setting an implementation needs left unset. It names every
 * offender in words, never a value.
 */
export class StartRefusedError extends Error {
  constructor(public readonly offenders: string[]) {
    super(`refusing to start: ${offenders.join(' ')}`);
    this.name = 'StartRefusedError';
  }
}

/**
 * Every adapter of the set, in the order the set holds them: worked out from the set itself, so
 * a slot added to the set is guarded and checked without a second list to keep (decision 0028,
 * D1). The clock is not an adapter: it has no `info`.
 */
export function adaptersOf(set: AdapterSet): Adapter[] {
  return Object.values(set).filter(
    (value): value is Adapter => typeof value === 'object' && value !== null && 'info' in value,
  );
}

/**
 * Startup assertion (docs/17 section 6, SEC-17.6): in production no adapter may be a mock and mock
 * identity may not be enabled. Returns the offenders so a test can assert on them; throws so the
 * process never serves traffic.
 */
export function assertProductionSafe(set: AdapterSet, env: GuardEnvironment): void {
  if (env.NODE_ENV !== 'production') return;
  const offenders = adaptersOf(set)
    .filter((a) => a.info.kind === 'mock')
    .map((a) => a.info.name);
  if (env.PB_MOCK_IDENTITY === 'true') offenders.push('mock identity flag');
  if (offenders.length > 0) throw new ProductionGuardError(offenders);
}

/** Health of every adapter, for /health/ready and Integration Health (docs/15). */
export async function healthOf(
  set: AdapterSet,
): Promise<Record<string, { ok: boolean; detail?: string }>> {
  const out: Record<string, { ok: boolean; detail?: string }> = {};
  for (const a of adaptersOf(set)) {
    try {
      out[a.info.name] = await a.healthCheck();
    } catch (error) {
      out[a.info.name] = {
        ok: false,
        detail: error instanceof Error ? error.message : 'health check threw',
      };
    }
  }
  return out;
}
