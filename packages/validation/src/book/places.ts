import type { BookKind, BookPlace } from '@pb/contracts';
import { bookField } from './kinds.js';

/*
 * Where on a paper: a value read from a PDF names its page where one of a workbook names its cell
 * ("page 3", "F12"; decision 0041, D10 and D24).
 */

const PAGE = /^page (\d+)$/;
/** A name or a date says what a figure is about. The page to look at is the figure's. */
const BESIDE: ReadonlySet<string> = new Set([
  'name',
  'date',
  'quarter_end',
  'term',
  'text',
  'currency',
]);

/** The page a place names, or null for a cell of a sheet. */
export function pageOfPlace(place: string): number | null {
  const page = PAGE.exec(place)?.[1];
  return page === undefined ? null : Number(page);
}

/** Whether two places on one page are the same: on the same line, and the one within the other. */
export const samePlace = (a: BookPlace, b: BookPlace): boolean =>
  Math.abs(a.up - b.up) < 1 && a.left < b.right && b.left < a.right;

/**
 * The page the figures of a row stand on: the one that holds most of them, the first of two that
 * hold as many. A row without a figure is a line of a list, such as a company a fund holds: the
 * last page one of its names stands on, for the names of the paper itself stand on its first. Null
 * where it has no page at all. The places are the page of each value, by its field.
 */
export function pageOfRow(
  kind: BookKind,
  places: Iterable<readonly [field: string, page: number | null]>,
): number | null {
  const pages = [...places].flatMap(([field, page]) =>
    page === null ? [] : [{ page, figure: !BESIDE.has(bookField(kind, field)?.type ?? 'text') }],
  );
  const figures = pages.filter(({ figure }) => figure);
  if (figures.length === 0)
    return pages.map(({ page }) => page).toSorted((a, b) => b - a)[0] ?? null;
  const counts = new Map<number, number>();
  for (const { page } of figures) counts.set(page, (counts.get(page) ?? 0) + 1);
  const [most] = [...counts].toSorted(([a, n], [b, m]) => m - n || a - b);
  return most?.[0] ?? null;
}
