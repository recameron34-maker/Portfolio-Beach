import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { DealLimit, DealLimits, OpportunityDetail } from '@pb/contracts';
import { previewMode } from '../../app/env.js';
import { useReadsEveryClient } from '../../app/useReadsEveryClient.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { Badge, Card, EmptyLine, RowsSkeleton, SectionHeader } from '../../components/ui.js';
import { formatDate, plural } from '../../lib/format.js';
import { RESTS_ON } from '../portfolio/capital-left.js';
import { vehiclesNamed } from '../portfolio/exposure-limits.js';
import { Named, SaysSo } from '../portfolio/ExposureLimits.js';
import { dealLimitsQuery } from './api.js';
import { dealLimitWords } from './deal-limits.js';

/** The static preview has what the server worked out for the deals as they were recorded. */
const PREVIEW_ONLY = {
  title: 'Limits: not worked out in this preview',
  detail:
    'What a deal would do to the limits is worked out on the server. A deal created or shared out in this preview has none of it.',
};

function Sentences({ items, label }: { items: readonly DealLimit[]; label: string }): ReactNode {
  return (
    <ul className="pb-item-list" aria-label={label}>
      {items.map((item) => {
        const { word, tone, says } = dealLimitWords(item);
        return (
          <li key={item.id}>
            <div className="pb-marker-row">
              <Badge tone={tone}>{word}</Badge>
              <span>{says}</span>
            </div>
            <span className="pb-cell-sub">
              <SaysSo limit={item} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Answer({ limits }: { limits: DealLimits }): ReactNode {
  const { items, open, withoutLimit } = limits;
  if (open === 'no_vehicle')
    return (
      <EmptyLine
        title="No vehicle takes a part of this deal yet"
        detail="Name who takes what under Allocations, and what it would do to their limits stands here."
      />
    );
  const told = items.filter(({ after }) => after?.standing !== 'within');
  const within = items.filter(({ after }) => after?.standing === 'within');
  return (
    <>
      {told.length === 0 ? null : <Sentences items={told} label="Limits to look at" />}
      {within.length === 0 ? null : told.length === 0 && within.length === 1 ? (
        <Sentences items={within} label="Limits that keep room" />
      ) : (
        <details className="pb-details">
          <summary>
            {told.length === 0
              ? `All ${String(within.length)} limits keep room`
              : `${plural(within.length, 'more limit')} ${within.length === 1 ? 'keeps' : 'keep'} room`}
          </summary>
          <Sentences items={within} label="Limits that keep room" />
        </details>
      )}
      {items.length === 0 && withoutLimit.length === 0 ? (
        <EmptyLine title="None of the limits on record is on what this deal is" />
      ) : null}
      {withoutLimit.length === 0 ? null : (
        <p className="pb-meta">
          No limit is on record for <Named of={vehiclesNamed(withoutLimit)} />.
        </p>
      )}
      {items.length === 0 ? null : (
        <p className="pb-meta">
          {RESTS_ON}
          {items.some(({ basis }) => basis === 'asked')
            ? ' Counted with what was asked for, where what somebody got is not on record.'
            : null}
        </p>
      )}
    </>
  );
}

/**
 * What this deal would do to the limits of each vehicle and each client that takes a part of it
 * (docs/08 rule 27.5; decision 0041, D27). It says what clients committed, so it is there for those
 * who read every client (SEC-5.2), while the deal is open.
 */
export function DealLimitsCard({
  detail: { id, stage },
}: {
  detail: Pick<OpportunityDetail, 'id' | 'stage'>;
}): ReactNode {
  const readsAll = useReadsEveryClient();
  const reads = readsAll && stage !== 'Closed' && stage !== 'Passed';
  const q = useQuery({ ...dealLimitsQuery(id), enabled: reads });
  if (!reads) return null;
  return (
    <Card testId="opportunity-limits">
      <SectionHeader aside={q.data === undefined ? undefined : `As of ${formatDate(q.data.asOf)}`}>
        Limits
      </SectionHeader>
      {q.isPending ? (
        <RowsSkeleton rows={2} />
      ) : q.isError ? (
        <UnavailableState
          inline
          error={q.error}
          subject="What this deal would do to the limits"
          notReady={previewMode ? PREVIEW_ONLY : undefined}
        />
      ) : (
        <Answer limits={q.data} />
      )}
    </Card>
  );
}
