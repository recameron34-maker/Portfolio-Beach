import type { ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import type { ValueCreationFilters, ValueCreationPosition, ViewPage } from '@pb/contracts';
import { FilterField, FoldedFilters } from '../../components/FilterFields.js';
import { KeepView, KeptViews } from '../../components/KeptViews.js';
import { Toolbar } from '../../components/ui.js';
import { useNarrowScreen } from '../../lib/media.js';
import { FILTERS, filterOptions, hasFilters, withFilter } from './value-creation-filters.js';
import { positionsText } from './value-creation.js';
import './analytics.css';

/**
 * The filter row of the Value creation and Entry metrics tabs: vehicle, sponsor, sector, deal
 * type, entry year and status, each offering the values the caller's own positions hold, and
 * beside them how many positions pass. `positions` is every position of the response; the row
 * computes nothing.
 */
export function ValueCreationFilterBar({
  views,
  positions,
  shown,
  filters,
  onChange,
}: {
  /** The page whose views stand over the row. */
  views: ViewPage;
  positions: readonly ValueCreationPosition[];
  /** How many positions pass the filters. */
  shown: number;
  filters: ValueCreationFilters;
  onChange: (next: ValueCreationFilters) => void;
}): ReactNode {
  const narrow = useNarrowScreen();
  const options = filterOptions(positions);
  const filtered = hasFilters(filters);
  const fields = FILTERS.map(({ key, label, all }) => (
    <FilterField
      key={key}
      id={`vc-filter-${key}`}
      className="pb-analytics-filter"
      label={label}
      all={all}
      options={options[key]}
      value={filters[key] ?? ''}
      onPick={(value) => onChange(withFilter(filters, key, value))}
    />
  ));
  const end = (
    <>
      <span className="pb-meta" data-testid="value-creation-filter-count">
        {filtered
          ? `${shown} of ${positionsText(positions.length)}`
          : positionsText(positions.length)}
      </span>
      <KeepView page={views} />
      {filtered ? (
        <Button
          appearance="outline"
          data-testid="value-creation-filters-clear"
          onClick={() => onChange({})}
        >
          Clear filters
        </Button>
      ) : null}
    </>
  );
  return (
    <div className="pb-vc-filters" data-testid="value-creation-filters">
      <KeptViews page={views} />
      {narrow ? (
        <FoldedFilters
          set={FILTERS.filter(({ key }) => filters[key] !== undefined).length}
          beside={end}
        >
          {fields}
        </FoldedFilters>
      ) : (
        <Toolbar end={end}>{fields}</Toolbar>
      )}
    </div>
  );
}
