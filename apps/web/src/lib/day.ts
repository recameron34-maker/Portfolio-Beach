import { daysBetween } from '@pb/calc';

/** Today by the clock of the person's own machine, as an ISO date: Swedish writes it so. */
export const today = (): string => new Date().toLocaleDateString('sv-SE');

/**
 * The day a person means by today when they write something down. The API goes by the day in UTC,
 * which can be the one before theirs or the one after; a machine whose clock is further off than
 * that is wrong, and the day of the answer stands.
 */
export function dayHere(asOf: string, here = today()): string {
  return Math.abs(daysBetween(asOf, here)) <= 1 ? here : asOf;
}
