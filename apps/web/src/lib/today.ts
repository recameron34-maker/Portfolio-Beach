/**
 * The day it is for the person reading, by their own clock and time zone, as YYYY-MM-DD. The API
 * keeps UTC days, so late in the evening or early in the morning the two differ by one: what is
 * due today is due on the reader's day.
 */
export function readerDay(now: Date = new Date()): string {
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${String(now.getFullYear())}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
