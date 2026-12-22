import type { z } from 'zod';
import { BOOK_KINDS } from './book.js';
import { filterText, isoDate, uuid } from './schemas.js';

/*
 * The lists of the portal (decision 0041, D31): each by a name of its own, the route that answers
 * it and, for the main list of a page, what the page's address keeps. The address is the one place
 * a list's search, filters, order and grouping live, so a link, the back button, a view that is
 * kept and a file of the rows all mean the same rows. A value an address cannot mean is dropped,
 * never an error page.
 */

/** What a filter of a list holds, which decides what may stand in the address for it. */
export type ListFilterKind =
  /** Words a person types. They may name a company or a client, so no trail keeps them. */
  | 'words'
  /** One of a few values. */
  | 'choice'
  /** A code of the taxonomy ("deal_type.co_invest_equity"). */
  | 'code'
  /** The id of a record, which the reader may or may not be allowed to see. */
  | 'record'
  /** The id of a person who uses the portal. */
  | 'person'
  | 'date'
  | 'year'
  /** A name the portal gives, such as the action of an event. */
  | 'name';

export interface ListFilter {
  /** What the filter is called over its control and in a file of the rows. */
  label: string;
  kind: ListFilterKind;
  /** The values of a choice. */
  values?: readonly string[];
}

export interface ListDefinition {
  /** What the list is called: in the audit trail and on the first sheet of a file of it. */
  title: string;
  /** The route that answers it, as `mayCall` takes one: who may ask it may take the list away. */
  route: string;
  /** The kind of record it belongs to, as the audit trail names one, when it is a table of a record's page. */
  of?: string;
  /** The page it is the main list of, which keeps its filters in the address and the views of it. */
  page?: string;
  filters?: Readonly<Record<string, ListFilter>>;
}

/** A table of the page of one record. */
const of =
  <const R extends string>(kind: string, route: R) =>
  (title: string, from: string = route): ListDefinition & { of: string } => ({
    title,
    route: from,
    of: kind,
  });
const ofInvestment = of('core.investment', '/investments/{id}');

const search: ListFilter = { label: 'Search', kind: 'words' };
const choice = <const V extends readonly string[]>(
  label: string,
  values: V,
): ListFilter & { values: V } => ({ label, kind: 'choice', values });
const record = (label: string): ListFilter => ({ label, kind: 'record' });
const code = (label: string): ListFilter => ({ label, kind: 'code' });
const day = (label: string): ListFilter => ({ label, kind: 'date' });
const name = (label: string): ListFilter => ({ label, kind: 'name' });

/** What the positions can be put under a heading by. */
export const POSITION_GROUPS = [
  'vehicle',
  'sponsor',
  'dealType',
  'sector',
  'geography',
  'vintage',
] as const;
/** What the positions can be put in order by; with a minus, from the largest or the last. */
export const POSITION_ORDERS = [
  'number',
  'company',
  'invested',
  'distributed',
  'nav',
  'moic',
  'irr',
  'vehicle',
  'sponsor',
  'dealType',
  'entry',
] as const;

export const LISTS = {
  positions: {
    title: 'Positions',
    route: '/investments',
    page: '/portfolio',
    filters: {
      q: search,
      /** Absent, the positions still held. */
      status: choice('Status', ['realized', 'all']),
      vehicle: record('Vehicle'),
      sponsor: record('Sponsor'),
      dealType: code('Deal type'),
      sector: code('Sector'),
      geography: code('Geography'),
      vintage: { label: 'Vintage', kind: 'year' },
      sort: choice(
        'Sorted by',
        POSITION_ORDERS.flatMap((order) => [order, `-${order}`] as const),
      ),
      group: choice('Grouped by', POSITION_GROUPS),
    },
  },
  vehicles: {
    title: 'Vehicles',
    route: '/vehicles',
    page: '/portfolio/vehicles',
    filters: { q: search },
  },
  clients: {
    title: 'Clients',
    route: '/clients',
    page: '/reporting/clients',
    filters: { q: search },
  },
  sponsors: {
    title: 'Sponsors',
    route: '/sponsors',
    page: '/sponsors',
    filters: { q: search },
  },
  deals: {
    title: 'Pipeline',
    route: '/opportunities',
    page: '/pipeline',
    filters: {
      q: search,
      lead: { label: 'Deal lead', kind: 'person' },
      dealType: code('Deal type'),
    },
  },
  notices: {
    title: 'Capital notices',
    route: '/capital-notices',
    page: '/capital-activity',
    filters: {
      q: search,
      state: name('State'),
      type: code('Type'),
      vehicle: record('Vehicle'),
      /** Absent, the settled ones are listed too. */
      settled: choice('Settled notices', ['no']),
    },
  },
  documents: {
    title: 'Documents',
    route: '/documents',
    page: '/documents',
    filters: {
      q: search,
      type: code('Type'),
      status: name('Status'),
      period: day('Period end'),
    },
  },
  records: {
    title: 'Records',
    route: '/book/records/{kind}',
    filters: { kind: choice('Kind', BOOK_KINDS), q: search },
  },
  'deal.valuations': ofInvestment('Valuation versions', '/valuations'),
} as const satisfies Record<string, ListDefinition>;

export type ListName = keyof typeof LISTS;
export const LIST_NAMES = Object.keys(LISTS) as [ListName, ...ListName[]];
type FiltersOf<L extends ListName> = (typeof LISTS)[L] extends { filters: infer F } ? F : never;

/** The filters of a list as its address has them: only the ones that are set. */
export type ListAddress<L extends ListName = ListName> = Partial<
  Record<Extract<keyof FiltersOf<L>, string>, string>
>;

const LONGEST_NAME = 100;
const SHAPES: Readonly<Record<ListFilterKind, z.ZodType<string>>> = {
  words: filterText,
  choice: filterText,
  code: filterText.regex(/^[a-z][a-z0-9_]*\.[a-z0-9_]+$/),
  record: uuid,
  person: uuid,
  date: isoDate,
  year: filterText.regex(/^(?:19|20)\d{2}$/),
  name: filterText.max(LONGEST_NAME),
};

/** Whether a filter can hold a value. */
export const filterHolds = (filter: ListFilter, value: string): boolean =>
  SHAPES[filter.kind].safeParse(value).success && (filter.values?.includes(value) ?? true);

/** A value of an address as text: a router reads `?q=2021` as a number and `?q=true` as a yes. */
const asText = (value: unknown): string =>
  typeof value === 'string'
    ? value.trim()
    : typeof value === 'number' || typeof value === 'boolean'
      ? String(value)
      : '';

/** The filters a list has. */
export const filtersOf = (list: ListName): Readonly<Record<string, ListFilter>> => {
  const { filters = {} }: ListDefinition = LISTS[list];
  return filters;
};

/** What an address says about a list: the filters it has, each with a value it can hold. */
export function listAddress<L extends ListName>(
  list: L,
  address: Readonly<Record<string, unknown>>,
): ListAddress<L> {
  const kept: Record<string, string> = {};
  for (const [key, filter] of Object.entries(filtersOf(list))) {
    const value = asText(address[key]);
    if (value !== '' && filterHolds(filter, value)) kept[key] = value;
  }
  return kept;
}
