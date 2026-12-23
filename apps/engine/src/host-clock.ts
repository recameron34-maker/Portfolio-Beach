import { SystemClock } from '@pb/adapters';

/*
 * One clock for the whole team. A server writes every moment down by its own clock. Here each page
 * would go by its computer's, and one that is a minute behind would record that something happened
 * before what a colleague did just ahead of it: the older of two would be taken for the latest, and
 * a step that has to follow another would fail. So the worker goes by the clock of its host, which
 * comes with every answer. Its days are those of the computer it is on (decision 0041, D47).
 */

/** This computer's own clock, also after `Date.now` is set to the host's (worker.ts). */
const computers = Date.now.bind(Date);

/** How many milliseconds the host is ahead of this computer; 0 when it does not say. */
export async function hostAhead(ask: () => Promise<Response>, now = computers): Promise<number> {
  const asked = now();
  try {
    const said = Date.parse((await ask()).headers.get('date') ?? '');
    // The header names a whole second, and the host spoke while its answer was awaited.
    return Number.isNaN(said) ? 0 : Math.round(said + 500 - (asked + now()) / 2);
  } catch {
    return 0;
  }
}

export class HostClock extends SystemClock {
  readonly #ahead: number;
  constructor(ahead: number, zone?: string) {
    super(zone);
    this.#ahead = ahead;
  }
  override nowMs(): number {
    return computers() + this.#ahead;
  }
  override now(): string {
    return new Date(this.nowMs()).toISOString();
  }
}
