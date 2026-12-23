import { POSITION_GROUPS } from '@pb/contracts';
import type { InvestmentSummary, ListAddress, POSITION_ORDERS } from '@pb/contracts';
import { BOOK_CURRENCY } from '../../lib/currency-words.js';
import { byLabel, distinct } from '../../lib/filter-options.js';
import type { FilterOption } from '../../lib/filter-options.js';
import { irrDisplay, labelOf } from '../../lib/format.js';
import { statusWord } from '../../lib/position-file.js';
import { irrValue, keptInOf, underFilters } from '../../lib/table-file.js';
import type { FileColumn, TableFile } from '../../lib/table-file.js';
import { entryDay, NO_INVESTMENT_DATE, rowNotes } from '../../lib/value-words.js';

/*
 * The list of all positions: what its address narrows it to, puts it in order by and groups it
 * under (decision 0041, D31), over every row and not over the ones on the screen. Nothing here
 * works a figure out; the figures of a set stand where the API pools them (its vehicle, its
 * sponsor, the exposure).
 */

export type PositionsAddress = ListAddress<'positions'>;
export type PositionOrder = (typeof POSITION_ORDERS)[number];
export type PositionGroup = (typeof POSITION_GROUPS)[number];

/** What a position is grouped and filtered by, each with the words the page has for it. */
const PLACE: Readonly<Record<PositionGroup, (p: InvestmentSummary) => FilterOption | null>> = {
  vehicle: (p) => ({ value: p.vehicleId, label: p.vehicleName }),
  sponsor: (p) => ({ value: p.sponsorId, label: p.sponsorName }),
  dealType: (p) => ({ value: p.dealType, label: labelOf(p.dealType) }),
  sector: (p) => (p.sector === null ? null : { value: p.sector, label: labelOf(p.sector) }),
  geography: (p) =>
    p.geography === null ? null : { value: p.geography, label: labelOf(p.geography) },
  // The year of an entry date nobody gave is no vintage (docs/08 rule 18.8).
  vintage: (p) =>
    entryDay(p) === null ? null : { value: String(p.vintage), label: String(p.vintage) },
};

/** The filters over the list, with the words of their controls. */
export const PLACES: readonly { key: PositionGroup; label: string; all: string; none: string }[] = [
  { key: 'vehicle', label: 'Vehicle', all: 'All vehicles', none: '' },
  { key: 'dealType', label: 'Deal type', all: 'All deal types', none: '' },
  { key: 'sponsor', label: 'Sponsor', all: 'All sponsors', none: '' },
  { key: 'sector', label: 'Sector', all: 'All sectors', none: 'No sector on record' },
  { key: 'geography', label: 'Geography', all: 'All geographies', none: 'No geography on record' },
  { key: 'vintage', label: 'Vintage', all: 'All vintages', none: NO_INVESTMENT_DATE },
];

export const STATUSES: readonly FilterOption[] = [
  { value: 'realized', label: 'Realized' },
  { value: 'all', label: 'Active and realized' },
];

const inPlaceOrder =
  (group: PositionGroup) =>
  (a: FilterOption, b: FilterOption): number =>
    group === 'vintage' ? Number(b.value) - Number(a.value) : byLabel(a, b);

/** What a filter offers: the values the reader's own positions hold, the newest vintage first. */
export const optionsOf = (
  positions: readonly InvestmentSummary[],
  group: PositionGroup,
): FilterOption[] =>
  distinct(positions.flatMap((p) => PLACE[group](p) ?? [])).sort(inPlaceOrder(group));

/** Held on the page's day unless the address asks for the others. */
export const ofStatus = (
  positions: readonly InvestmentSummary[],
  status: PositionsAddress['status'],
): InvestmentSummary[] =>
  positions.filter((p) => status === 'all' || p.isActive === (status === undefined));

/** The positions the filters of the address leave; its words are the API's to look for. */
export const underPlaces = (
  positions: readonly InvestmentSummary[],
  address: PositionsAddress,
): InvestmentSummary[] =>
  positions.filter((p) =>
    POSITION_GROUPS.every(
      (group) => address[group] === undefined || PLACE[group](p)?.value === address[group],
    ),
  );

const figure = (value: string | null): number | null => (value === null ? null : Number(value));
const words = (value: string | null): string | null => value?.toLowerCase() ?? null;
/** What each column is put in order by; null, which is last either way, where nothing is on record. */
const KEY: Readonly<Record<PositionOrder, (p: InvestmentSummary) => string | number | null>> = {
  number: (p) => p.investmentNumber,
  company: (p) => words(p.companyName),
  invested: (p) => figure(p.invested),
  distributed: (p) => figure(p.distributions),
  nav: (p) => figure(p.nav),
  moic: (p) => figure(p.grossMoic),
  // One that the page calls not meaningful ranks nowhere.
  irr: (p) => (irrDisplay(p) === 'NM' ? null : figure(p.grossIrr)),
  status: (p) => statusWord(p.isActive),
  vehicle: (p) => words(p.vehicleName),
  sponsor: (p) => words(p.sponsorName),
  dealType: (p) => words(labelOf(p.dealType)),
  sector: (p) => words(p.sector && labelOf(p.sector)),
  geography: (p) => words(p.geography && labelOf(p.geography)),
  entry: entryDay,
};

/** The column a list is in the order of, and which way; none is by number, as the API answers it. */
export function orderOf(
  sort: PositionsAddress['sort'],
): { by: PositionOrder; down: boolean } | null {
  if (sort === undefined) return null;
  const down = sort.startsWith('-');
  return { by: (down ? sort.slice(1) : sort) as PositionOrder, down };
}

/** What each column is called over the list and in its file. */
export const HEADINGS: Readonly<Record<PositionOrder, string>> = {
  number: 'Inv #',
  company: 'Company',
  invested: 'Invested',
  distributed: 'Distributed',
  nav: 'NAV',
  moic: 'Gross MOIC',
  irr: 'Gross IRR',
  status: 'Status',
  vehicle: 'Vehicle',
  sponsor: 'Sponsor',
  dealType: 'Deal type',
  sector: 'Sector',
  geography: 'Geography',
  entry: 'Entry',
};

/** What the list is narrowed to, for the first sheet of its file, the status it opens on included. */
export function positionsUnder(
  address: PositionsAddress,
  positions: readonly InvestmentSummary[],
): Pick<TableFile, 'filters' | 'narrowed'> {
  const place = (group: PositionGroup) => (value: string) =>
    optionsOf(positions, group).find((option) => option.value === value)?.label;
  const order = orderOf(address.sort);
  const under = underFilters('positions', address, {
    status: (status) => STATUSES.find(({ value }) => value === status)?.label,
    vehicle: place('vehicle'),
    sponsor: place('sponsor'),
    sort: () =>
      order === null
        ? undefined
        : `${HEADINGS[order.by]}, ${order.down ? 'descending' : 'ascending'}`,
    group: (group) => PLACES.find(({ key }) => key === group)?.label,
  });
  return address.status === undefined
    ? { ...under, narrowed: [['Status', 'Active'], ...under.narrowed] }
    : under;
}

const compare = (a: string | number, b: string | number): number => (a < b ? -1 : a > b ? 1 : 0);

export function inOrder(
  positions: readonly InvestmentSummary[],
  sort: PositionsAddress['sort'],
): InvestmentSummary[] {
  const { by, down } = orderOf(sort) ?? { by: 'number' as const, down: false };
  const key = KEY[by];
  return [...positions].sort((a, b) => {
    const [x, y] = [key(a), key(b)];
    const order =
      x === null || y === null
        ? Number(x === null) - Number(y === null)
        : compare(x, y) * (down ? -1 : 1);
    return order === 0 ? compare(a.investmentNumber, b.investmentNumber) : order;
  });
}

/** A line over the positions it stands for. */
export interface GroupLine {
  group: string;
  count: number;
}
export type PositionsLine = InvestmentSummary | GroupLine;
export const isGroup = (line: PositionsLine | undefined): line is GroupLine =>
  line !== undefined && 'group' in line;

/** The list as it is read down: each group under a line of its name, what has none last. */
export function grouped(
  positions: readonly InvestmentSummary[],
  group: PositionGroup | undefined,
): PositionsLine[] {
  if (group === undefined) return [...positions];
  const none = PLACES.find(({ key }) => key === group)?.none ?? '';
  const under = (value: string | undefined, name: string): PositionsLine[] => {
    const rows = positions.filter((p) => PLACE[group](p)?.value === value);
    return rows.length === 0 ? [] : [{ group: name, count: rows.length }, ...rows];
  };
  return [
    ...optionsOf(positions, group).flatMap(({ value, label }) => under(value, label)),
    ...under(undefined, none),
  ];
}

/** The columns of the file: those of the list, and in words what its figures rest on. */
export const positionList = (
  positions: readonly InvestmentSummary[],
  currency: string = BOOK_CURRENCY,
): readonly FileColumn<InvestmentSummary>[] => [
  [HEADINGS.number, 'text', (p) => p.investmentNumber],
  [HEADINGS.company, 'text', (p) => p.companyName],
  [HEADINGS.invested, 'money', (p) => p.invested],
  [HEADINGS.distributed, 'money', (p) => p.distributions],
  [HEADINGS.nav, 'money', (p) => p.nav],
  [HEADINGS.moic, 'multiple', (p) => p.grossMoic],
  [HEADINGS.irr, 'percent', irrValue],
  ...keptInOf(positions, currency, (p) => p),
  [HEADINGS.status, 'text', (p) => statusWord(p.isActive)],
  [HEADINGS.vehicle, 'text', (p) => p.vehicleName],
  [HEADINGS.sponsor, 'text', (p) => p.sponsorName],
  [HEADINGS.dealType, 'text', (p) => labelOf(p.dealType)],
  [HEADINGS.sector, 'text', (p) => p.sector && labelOf(p.sector)],
  [HEADINGS.geography, 'text', (p) => p.geography && labelOf(p.geography)],
  [HEADINGS.entry, 'day', entryDay],
  ['Notes', 'text', rowNotes],
];
