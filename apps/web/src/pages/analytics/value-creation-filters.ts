import { listAddress } from '@pb/contracts';
import type { ValueCreationFilters, ValueCreationPosition } from '@pb/contracts';
import { byLabel, distinct } from '../../lib/filter-options.js';
import type { FilterOption } from '../../lib/filter-options.js';
import { labelOf } from '../../lib/format.js';
import { underFilters } from '../../lib/table-file.js';

/*
 * The filters of the Value creation and Entry metrics tabs (docs/04 M13): one vehicle, sponsor,
 * sector, deal type, entry year or status. Their state lives in the URL search, so a filtered
 * view can be shared and a file says what it was narrowed by. Nothing here computes a figure: the
 * rule that decides which rows pass is the contract's (matchesValueCreationFilters), and the
 * roll-up of the rows that pass is @pb/calc's (value-creation-view.ts).
 */

export type FilterKey = keyof ValueCreationFilters;

/** The filters in the order the bar shows them, with the words of their control. */
export const FILTERS: readonly { key: FilterKey; label: string; all: string }[] = [
  { key: 'vehicleId', label: 'Vehicle', all: 'All vehicles' },
  { key: 'sponsorId', label: 'Sponsor', all: 'All sponsors' },
  { key: 'sector', label: 'Sector', all: 'All sectors' },
  { key: 'dealType', label: 'Deal type', all: 'All deal types' },
  { key: 'entryYear', label: 'Entry year', all: 'All entry years' },
  { key: 'status', label: 'Status', all: 'Active and realized' },
];

/** The filters a URL search carries, read as the address of every list is (lib/list-address.ts). */
export const parseValueCreationSearch = (search: Record<string, unknown>): ValueCreationFilters =>
  listAddress('value_creation', search);

/**
 * The filters as the URL search writes them: only the ones that are set, and the year as a
 * number so the address reads `entryYear=2021`.
 */
export function valueCreationSearch(
  filters: ValueCreationFilters,
): Record<string, string | number> {
  const search: Record<string, string | number> = {};
  for (const { key } of FILTERS) {
    const value = filters[key];
    if (value === undefined) continue;
    search[key] = key === 'entryYear' ? Number(value) : value;
  }
  return search;
}

export const hasFilters = (filters: ValueCreationFilters): boolean =>
  FILTERS.some(({ key }) => filters[key] !== undefined);

/** The filters with one changed; an empty value clears it. */
export function withFilter(
  filters: ValueCreationFilters,
  key: FilterKey,
  value: string,
): ValueCreationFilters {
  return parseValueCreationSearch({ ...filters, [key]: value });
}

const STATUS_WORDS: Record<ValueCreationPosition['status'], string> = {
  active: 'Active',
  realized: 'Realized',
};

/**
 * What each filter offers: the values the caller's own positions hold, so no option leads
 * nowhere. Names sort A to Z, entry years newest first, active before realized. A position with
 * no sector on record is under no sector option, and one with no investment date under no year.
 */
export function filterOptions(
  positions: readonly ValueCreationPosition[],
): Record<FilterKey, FilterOption[]> {
  return {
    vehicleId: distinct(positions.map((p) => ({ value: p.vehicleId, label: p.vehicleName }))).sort(
      byLabel,
    ),
    sponsorId: distinct(positions.map((p) => ({ value: p.sponsorId, label: p.sponsorName }))).sort(
      byLabel,
    ),
    sector: distinct(
      positions.flatMap((p) =>
        p.sector === null ? [] : [{ value: p.sector, label: labelOf(p.sector) }],
      ),
    ).sort(byLabel),
    dealType: distinct(
      positions.map((p) => ({ value: p.dealType, label: labelOf(p.dealType) })),
    ).sort(byLabel),
    entryYear: distinct(
      positions.flatMap((p) =>
        p.entryYear === null ? [] : [{ value: String(p.entryYear), label: String(p.entryYear) }],
      ),
    ).sort((a, b) => Number(b.value) - Number(a.value)),
    status: (['active', 'realized'] as const)
      .filter((status) => positions.some((p) => p.status === status))
      .map((status) => ({ value: status, label: STATUS_WORDS[status] })),
  };
}

export type UnderFilters = ReturnType<typeof underFilters>;
/** What the tables of the two tabs are narrowed by, for their files, in the words of their one bar. */
export function bridgedUnder(
  filters: ValueCreationFilters,
  positions: readonly ValueCreationPosition[],
): UnderFilters {
  const options = filterOptions(positions);
  const named =
    (key: FilterKey) =>
    (value: string): string | undefined =>
      options[key].find((option) => option.value === value)?.label;
  return underFilters('value_creation', listAddress('value_creation', filters), {
    vehicleId: named('vehicleId'),
    sponsorId: named('sponsorId'),
    status: named('status'),
  });
}
