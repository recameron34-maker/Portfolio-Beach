import { CalcError } from './decimal.js';
import { ISO_DATE, formatIso, isCalendarDate } from './dates.js';
import type { IsoDate } from './dates.js';

/*
 * The one place where a moment becomes a day (decision 0041, D47). Moments are kept in UTC and are
 * the same everywhere. The day somebody means by one is that of the zone they are in: at seven in
 * the evening in Chicago it is tomorrow in UTC. A date of the business has no hour, so no zone
 * moves it (docs/03 section 1).
 */

export const UTC = 'UTC';

const formats = new Map<string, Intl.DateTimeFormat>();

/** What tells the parts of a day in a zone. Throws a RangeError for a zone nobody knows. */
function formatOf(zone: string): Intl.DateTimeFormat {
  const kept = formats.get(zone);
  if (kept !== undefined) return kept;
  const made = new Intl.DateTimeFormat('en-US-u-ca-iso8601-nu-latn', {
    timeZone: zone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  });
  formats.set(zone, made);
  return made;
}

/**
 * Whether a zone can be used, by its name in the zone database ("America/Chicago"). An offset such
 * as "+05:30" cannot: a Postgres database reads its sign the other way round. Nor can letters alone:
 * it takes "IST" for the hours of Israel, and a browser for those of India.
 */
export function knowsZone(name: string): boolean {
  if (name !== UTC && !/^[A-Za-z]+[/\d]/.test(name)) return false;
  try {
    formatOf(name);
    return true;
  } catch {
    return false;
  }
}

/** The zone this computer is set to; UTC when it names none that can be used. */
export function zoneHere(
  named: () => string | undefined = () => new Intl.DateTimeFormat().resolvedOptions().timeZone,
): string {
  const zone = named() ?? '';
  return knowsZone(zone) ? zone : UTC;
}

/** A moment says its zone: "2026-12-24T01:00:00.000Z", or an offset in its place. */
const SAYS_ZONE = /(?:Z|[+-]\d{2}:?\d{2})$/;

/**
 * The day a moment fell on in a zone. A date is left as it is: it has no hour to move it. What
 * names no moment is refused, never guessed.
 */
export function dayIn(moment: string | number | Date, zone: string): IsoDate {
  if (typeof moment === 'string' && ISO_DATE.test(moment)) {
    if (isCalendarDate(moment)) return moment;
    throw new CalcError(`invalid calendar date: ${moment}`, 'invalid_date');
  }
  const written = typeof moment !== 'string' || SAYS_ZONE.test(moment);
  const at = written ? new Date(moment) : new Date(Number.NaN);
  if (Number.isNaN(at.getTime()))
    throw new CalcError(`not a moment: ${String(moment)}`, 'invalid_date');
  if (!knowsZone(zone)) throw new CalcError(`not a time zone: ${zone}`, 'invalid_date');
  const parts = new Map(
    formatOf(zone)
      .formatToParts(at)
      .map(({ type, value }) => [type, value]),
  );
  return formatIso({
    year: Number(parts.get('year')),
    month: Number(parts.get('month')),
    day: Number(parts.get('day')),
  });
}
