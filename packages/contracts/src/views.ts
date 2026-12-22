import { z } from 'zod';
import { LISTS, listFilters } from './lists.js';
import type { ListDefinition, ListFilter, ListName } from './lists.js';
import { trimmedText, uuid } from './schemas.js';

/*
 * The views that are kept of a page's list (decision 0041, D31): what its address says, under a
 * name, for the person who keeps it or for the team. A view holds the address and never the rows,
 * so whoever opens it reads the list with their own rights; and a filter that names a record they
 * may not see is left out of it, with the number of those and never which.
 */

/** The filters a page has in its address, those of every list it shows, by the page. */
export const PAGE_FILTERS: Readonly<Record<string, Readonly<Record<string, ListFilter>>>> =
  Object.values(LISTS).reduce<Record<string, Readonly<Record<string, ListFilter>>>>(
    (pages, { page, filters }: ListDefinition) =>
      page === undefined || filters === undefined
        ? pages
        : { ...pages, [page]: { ...pages[page], ...filters } },
    {},
  );

/** The pages that keep views: every one whose address narrows a list. */
export type ViewPage = {
  [L in ListName]: (typeof LISTS)[L] extends { page: infer P extends string; filters: object }
    ? P
    : never;
}[ListName];

const LONGEST_NAME = 80;
const LONGEST_VALUE = 200;
/** How many views one person keeps: enough for every page, and an end to it. */
export const MOST_VIEWS = 200;

const page = z.string().refine((path) => Object.hasOwn(PAGE_FILTERS, path), {
  message: 'This page keeps no views',
});
const name = trimmedText(LONGEST_NAME).min(1);
const filters = z.record(z.string(), z.string().max(LONGEST_VALUE));

/**
 * The filters among what an address says of a page, each with a value it can hold. A view is kept
 * only when this leaves nothing of it out.
 */
export const pageAddress = (
  path: string,
  address: Readonly<Record<string, unknown>>,
): Record<string, string> => listFilters(PAGE_FILTERS[path] ?? {}, address);

export const keepViewCommand = z.strictObject({
  page,
  name,
  /** What the address says, by the names it has for the filters. */
  filters,
  /** The whole team can open it; only its owner changes it. */
  shared: z.boolean().default(false),
  /** The page shows it first, to the person who asks. */
  first: z.boolean().default(false),
});
export type KeepViewCommand = z.input<typeof keepViewCommand>;

/** What changes of a view: which one a page shows first is each reader's own to say, the rest its owner's. */
export const changeViewCommand = z
  .strictObject({
    name: name.optional(),
    filters: filters.optional(),
    shared: z.boolean().optional(),
    first: z.boolean().optional(),
  })
  .refine((change) => Object.keys(change).length > 0, { message: 'Say what changes' });
export type ChangeViewCommand = z.input<typeof changeViewCommand>;

export const keptView = z.object({
  id: uuid,
  page: z.string(),
  name: z.string(),
  filters: z.record(z.string(), z.string()),
  /** How many filters were left out: each names a record this reader may not see, or is gone. */
  leftOut: z.number().int().nonnegative(),
  shared: z.boolean(),
  /** Who keeps it; null for the reader's own. */
  keptBy: z.string().nullable(),
  first: z.boolean(),
});
export type KeptView = z.infer<typeof keptView>;

/** Every view the reader keeps or the team shares, by name. Each change answers them as they are now. */
export const keptViews = z.object({ items: z.array(keptView) });
export type KeptViews = z.infer<typeof keptViews>;
