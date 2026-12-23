import type { ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import type { OfferLog } from '@pb/contracts';
import { DayFilter } from '../../components/DayFilter.js';
import { FilterField } from '../../components/FilterFields.js';
import { ListBar } from '../../components/ListBar.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import {
  Card,
  EmptyState,
  PageContext,
  PageSkeleton,
  SectionHeader,
  StatTile,
} from '../../components/ui.js';
import { MISSING, plural } from '../../lib/format.js';
import { useListAddress } from '../../lib/list-address.js';
import { isBehind } from '../../lib/pages.js';
import { tableFile, underFilters } from '../../lib/table-file.js';
import { balanceTiles } from '../../lib/tiles.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { offerLogQuery } from '../pipeline/deal-api.js';
import { offerColumns, OFFERS_BY_SPONSOR } from '../pipeline/deal-files.js';
import { answerSentence, daysNote } from '../pipeline/deal-words.js';
import { OfferRows, OffersBySponsor } from '../pipeline/OfferLog.js';
import '../pipeline/pipeline.css';

function Tiles({
  total,
  isSearching,
}: {
  total: OfferLog['total'];
  isSearching: boolean;
}): ReactNode {
  return (
    <div ref={balanceTiles} className="pb-tiles" data-testid="offer-tiles">
      <StatTile
        label="Offers"
        value={String(total.offers)}
        hint={isSearching ? 'Those that match the search' : 'Every deal on record'}
      />
      <StatTile label="Taken" value={String(total.taken)} />
      <StatTile label="Passed" value={String(total.passed)} />
      <StatTile label="Open" value={String(total.open)} />
      <StatTile
        label="Median days to answer"
        value={total.medianDays === null ? MISSING : String(total.medianDays)}
        hint={daysNote(total) ?? 'From the day the deal came in'}
      />
    </div>
  );
}

/** What each manager offered and what we answered (docs/04 M5), over every deal the reader may see. */
export function OffersTab(): ReactNode {
  const [address, narrowBy] = useListAddress('offers');
  const { sponsor, ...days } = address;
  // Every offer, unsearched: with no search set the read below is this one, asked once.
  const all = useQuery(offerLogQuery());
  const found = useQuery({
    ...offerLogQuery(sponsor === undefined ? days : { ...days, sponsorId: sponsor }),
    placeholderData: keepPreviousData,
  });
  if (all.isPending || found.isPending) return <PageSkeleton tiles={5} rows={6} />;
  if (all.isError || found.isError)
    return (
      <UnavailableState
        card
        error={all.error ?? found.error}
        subject="The log of offers"
        testId="offers-unavailable"
      />
    );
  if (all.data.items.length === 0)
    return (
      <Card>
        <EmptyState
          title="No offer is on record yet"
          detail="Every deal that comes in is an offer. Log one in the pipeline, or load the old ones with their answers from the Deals sheet."
          testId="offers-empty"
        />
        <AddFilesLine without={['deal']} />
      </Card>
    );
  const sponsors = all.data.sponsors.map((s) => s.sponsor);
  const { total, sponsors: bySponsor, items } = found.data;
  const isSearching = Object.keys(address).length > 0;
  const isOld = isBehind(found);
  const under = underFilters('offers', address, {
    sponsor: (id) => sponsors.find((s) => s.id === id)?.name,
  });
  return (
    <>
      <PageContext
        heading="Offers and answers"
        items={[answerSentence(total), 'Deals visible to you']}
        note="The days run from the day a deal came in to the day we took it or passed. A deal brought in without its decision date counts as answered and gives no days."
      />
      <Tiles total={total} isSearching={isSearching} />
      <Card testId="offers-by-sponsor">
        <SectionHeader aside={plural(bySponsor.length, 'sponsor')}>By sponsor</SectionHeader>
        <ListBar
          views="/analytics/offers"
          file={
            items.length === 0
              ? null
              : tableFile('offers.by_sponsor', OFFERS_BY_SPONSOR, bySponsor, under)
          }
          busy={isOld}
          action={
            <Button
              size="small"
              disabled={!isSearching}
              onClick={() => narrowBy({ sponsor: '', from: '', to: '' })}
            >
              Clear search
            </Button>
          }
        >
          <FilterField
            id="offers-sponsor"
            className="pb-pipe-filter"
            label="Sponsor"
            all="All sponsors"
            options={sponsors.map((s) => ({ value: s.id, label: s.name }))}
            value={sponsor ?? ''}
            onPick={(id) => narrowBy({ sponsor: id })}
          />
          <DayFilter
            id="offers-from"
            label="Offered from"
            day={address.from}
            onDay={(from) => narrowBy({ from })}
          />
          <DayFilter
            id="offers-to"
            label="Offered to"
            day={address.to}
            onDay={(to) => narrowBy({ to })}
          />
        </ListBar>
        {items.length === 0 ? (
          <EmptyState
            title="No offer matches this search"
            detail="Choose another sponsor or a wider range of dates."
            testId="offers-none-found"
          />
        ) : (
          <OffersBySponsor sponsors={bySponsor} busy={isOld} />
        )}
      </Card>
      {items.length === 0 ? null : (
        <Card testId="offers">
          <SectionHeader aside={plural(items.length, 'offer')}>Every offer</SectionHeader>
          <OfferRows
            rows={items}
            withSponsor
            file={tableFile('offers', offerColumns(true), items, under)}
            busy={isOld}
          />
        </Card>
      )}
    </>
  );
}
