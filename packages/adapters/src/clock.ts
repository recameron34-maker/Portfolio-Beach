import { UTC, dayIn, knowsZone } from '@pb/calc';

/** Time is injected everywhere (docs/12 section 4, docs/17 section 4). */
export interface Clock {
  /** Current instant as an ISO timestamp (UTC). */
  now(): string;
  /** Milliseconds since the epoch, for timeouts and backoff. */
  nowMs(): number;
  /** The time zone its days are counted in, by its name (decision 0041, D47). */
  readonly zone: string;
  /** Today's business date in its zone, as YYYY-MM-DD. */
  today(): string;
  /** The day a moment fell on in its zone. */
  dayOf(moment: string | Date): string;
}

/** What every clock does with its zone: count days. */
abstract class ZonedClock implements Clock {
  constructor(readonly zone: string = UTC) {
    if (!knowsZone(zone)) throw new Error(`not a time zone: ${zone}`);
  }
  abstract now(): string;
  abstract nowMs(): number;
  today(): string {
    return this.dayOf(this.now());
  }
  dayOf(moment: string | Date): string {
    return dayIn(moment, this.zone);
  }
}

export class SystemClock extends ZonedClock {
  now(): string {
    return new Date().toISOString();
  }
  nowMs(): number {
    return Date.now();
  }
}

/** A clock tests can set and advance. */
export class FixedClock extends ZonedClock {
  private ms: number;
  constructor(iso: string, zone?: string) {
    super(zone);
    this.ms = Date.parse(iso);
    if (Number.isNaN(this.ms)) throw new Error(`invalid timestamp ${iso}`);
  }
  now(): string {
    return new Date(this.ms).toISOString();
  }
  nowMs(): number {
    return this.ms;
  }
  advance(ms: number): void {
    this.ms += ms;
  }
  set(iso: string): void {
    this.ms = Date.parse(iso);
  }
}

/** The same clock with its days counted in UTC. */
export function inUtc(clock: Clock): Clock {
  const dayOf = (moment: string | Date): string => dayIn(moment, UTC);
  return {
    now: () => clock.now(),
    nowMs: () => clock.nowMs(),
    zone: UTC,
    today: () => dayOf(clock.now()),
    dayOf,
  };
}
