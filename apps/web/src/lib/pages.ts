/** One page of a list, as every list of the contract answers it. */
export interface ListPage<T> {
  items: readonly T[];
  nextCursor: string | null;
}

/**
 * The most pages a list is followed for: with the contract's largest page (200) this is a hundred
 * thousand rows, so reaching it means the cursor is broken, not the book.
 */
const MAX_LIST_PAGES = 500;

/**
 * Every item of a list that answers a page at a time, from the first page to the last (docs/17
 * section 3: one page is not the whole list). A cursor that comes back again, or a list that has
 * not ended within MAX_LIST_PAGES, is refused rather than returned short, so the caller never
 * mistakes part of a list for all of it.
 */
export async function everyPage<T>(
  fetchPage: (cursor: string | undefined) => Promise<ListPage<T>>,
): Promise<T[]> {
  const items: T[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
    const result = await fetchPage(cursor);
    items.push(...result.items);
    if (result.nextCursor === null) return items;
    if (seen.has(result.nextCursor)) break;
    seen.add(result.nextCursor);
    cursor = result.nextCursor;
  }
  throw new Error(`The list did not end within ${MAX_LIST_PAGES} pages`);
}

/**
 * Whether the rows a page shows are those of other filters than the ones that stand over them: its
 * own are being read, or could not be. No file may be made of them.
 */
export const isBehind = (list: { data: unknown; isPlaceholderData: boolean }): boolean =>
  list.data === undefined || list.isPlaceholderData;

/** Every row of a list whose first pages are here already: those, and then the rest. */
export async function everyRow<T>(
  shown: readonly ListPage<T>[],
  ask: (cursor: string) => Promise<ListPage<T>>,
): Promise<T[]> {
  const here = shown.flatMap((page) => page.items);
  const next = shown.at(-1)?.nextCursor ?? null;
  return next === null ? here : [...here, ...(await everyPage((cursor) => ask(cursor ?? next)))];
}
