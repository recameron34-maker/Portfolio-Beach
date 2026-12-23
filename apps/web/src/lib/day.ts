import { dayIn, daysBetween, zoneHere } from '@pb/calc';

/** The zone of the person's own machine: asked once, for a list asks for the days of many moments. */
let asked: string | undefined;
export const zoneOfPerson = (): string => (asked ??= zoneHere());

/**
 * The day a moment fell on where the person is, as an ISO date (decision 0041, D47): the one way a
 * page turns a moment into a day. A date has no hour and is left as it is. Text that names no
 * moment is cut to the date it begins with, which formatDate shows, or shows as missing.
 */
export function dayOf(moment: string, zone = zoneOfPerson()): string {
  try {
    return dayIn(moment, zone);
  } catch {
    return moment.slice(0, 10);
  }
}

/** Today by the clock of the person's own machine, as an ISO date. */
export const today = (): string => dayOf(new Date().toISOString());

/**
 * The day a person means by today when they write something down. In the private portal the API
 * runs on their own machine and says the same day. A server says the day of its own zone, which can
 * be the one before theirs or the one after; a machine whose clock is further off than that is
 * wrong, and the day of the answer stands.
 */
export function dayHere(asOf: string, here = today()): string {
  return Math.abs(daysBetween(asOf, here)) <= 1 ? here : asOf;
}
