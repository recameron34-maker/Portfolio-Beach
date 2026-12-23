/*
 * The moment a day and an hour are in a time zone, for the calendar file: a calendar in another
 * place has to show a meeting at the hour it is there. Pure: the zone is given, and the browser
 * knows when its clocks go forward and back.
 */

const HOUR = 3_600_000;
const formats = new Map<string, Intl.DateTimeFormat>();

function formatOf(zone: string): Intl.DateTimeFormat {
  const kept = formats.get(zone);
  if (kept !== undefined) return kept;
  const made = new Intl.DateTimeFormat('en-US-u-ca-iso8601-nu-latn', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  });
  formats.set(zone, made);
  return made;
}

/** How far the clocks of a zone are ahead of UTC at a moment, in milliseconds. */
function aheadAt(moment: number, zone: string): number {
  const parts = new Map(
    formatOf(zone)
      .formatToParts(moment)
      .map(({ type, value }) => [type, Number(value)]),
  );
  const of = (part: Intl.DateTimeFormatPartTypes): number => parts.get(part) ?? 0;
  const shown = Date.UTC(
    of('year'),
    of('month') - 1,
    of('day'),
    of('hour'),
    of('minute'),
    of('second'),
  );
  return shown - Math.floor(moment / 1000) * 1000;
}

/**
 * When it is `hour` on `day` in the zone. In the night the clocks go back an hour is there twice,
 * and the first is meant; in the night they go forward one is missing, and it is counted on from
 * the hour before (RFC 5545, section 3.3.5).
 */
export function momentIn(day: string, hour: string, zone: string): Date {
  const shown = Date.parse(`${day}T${hour}:00Z`);
  const [before, after] = [aheadAt(shown - 24 * HOUR, zone), aheadAt(shown + 24 * HOUR, zone)];
  const [first, second] = [shown - before, shown - after];
  return new Date(
    aheadAt(first, zone) !== before && aheadAt(second, zone) === after ? second : first,
  );
}
