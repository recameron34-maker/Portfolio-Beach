import { useState } from 'react';
import type { ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Input, Label, Option } from '@fluentui/react-components';
import type { OfferLog, OfferLogQuery } from '@pb/contracts';
import { UnavailableState } from '../../components/UnavailableState.js';
import {
  Card,
  EmptyState,
  Field,
  PageContext,
  PageSkeleton,
  SectionHeader,
  StatTile,
  Toolbar,
} from '../../components/ui.js';
import { MISSING, plural } from '../../lib/format.js';
import { balanceTiles } from '../../lib/tiles.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { offerLogQuery } from '../pipeline/deal-api.js';
import { answerSentence, daysNote } from '../pipeline/deal-words.js';
import { OfferRows, OffersBySponsor } from '../pipeline/OfferLog.js';
import { isIsoDate } from '../pipeline/pipeline.js';
import '../pipeline/pipeline.css';

interface Filters {
  sponsorId: string;
  from: string;
  to: string;
}
const NONE: Filters = { sponsorId: '', from: '', to: '' };

const searchOf = (f: Filters): OfferLogQuery => ({
  ...(f.sponsorId === '' ? {} : { sponsorId: f.sponsorId }),
  ...(isIsoDate(f.from) ? { from: f.from } : {}),
  ...(isIsoDate(f.to) ? { to: f.to } : {}),
});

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
  const [filters, setFilters] = useState<Filters>(NONE);
  const search = searchOf(filters);
  // Every offer, unsearched: with no search set the read below is this one, asked once.
  const all = useQuery(offerLogQuery());
  const found = useQuery({ ...offerLogQuery(search), placeholderData: keepPreviousData });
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
  const chosen = sponsors.find((s) => s.id === filters.sponsorId);
  const { total, sponsors: bySponsor, items } = found.data;
  const isSearching = Object.keys(search).length > 0;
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
        <Toolbar
          end={
            <Button size="small" disabled={!isSearching} onClick={() => setFilters(NONE)}>
              Clear search
            </Button>
          }
        >
          <Field>
            <Label htmlFor="offers-sponsor">Sponsor</Label>
            <Dropdown
              id="offers-sponsor"
              className="pb-pipe-filter"
              value={chosen?.name ?? 'All sponsors'}
              selectedOptions={[filters.sponsorId]}
              onOptionSelect={(_e, d) =>
                setFilters((f) => ({ ...f, sponsorId: d.optionValue ?? '' }))
              }
            >
              <Option value="">All sponsors</Option>
              {sponsors.map((s) => (
                <Option key={s.id} value={s.id} text={s.name}>
                  {s.name}
                </Option>
              ))}
            </Dropdown>
          </Field>
          <Field>
            <Label htmlFor="offers-from">Offered from</Label>
            <Input
              id="offers-from"
              type="date"
              value={filters.from}
              onChange={(_e, d) => setFilters((f) => ({ ...f, from: d.value }))}
            />
          </Field>
          <Field>
            <Label htmlFor="offers-to">Offered to</Label>
            <Input
              id="offers-to"
              type="date"
              value={filters.to}
              onChange={(_e, d) => setFilters((f) => ({ ...f, to: d.value }))}
            />
          </Field>
        </Toolbar>
        {items.length === 0 ? (
          <EmptyState
            title="No offer matches this search"
            detail="Choose another sponsor or a wider range of dates."
            testId="offers-none-found"
          />
        ) : (
          <OffersBySponsor sponsors={bySponsor} />
        )}
      </Card>
      {items.length === 0 ? null : (
        <Card testId="offers">
          <SectionHeader aside={plural(items.length, 'offer')}>Every offer</SectionHeader>
          <OfferRows rows={items} withSponsor />
        </Card>
      )}
    </>
  );
}
