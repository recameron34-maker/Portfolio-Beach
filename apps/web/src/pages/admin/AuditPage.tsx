import type { ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearch } from '@tanstack/react-router';
import { Button } from '@fluentui/react-components';
import { LISTS, auditAskedFor } from '@pb/contracts';
import type { ListAddress } from '@pb/contracts';
import { ADMIN_TABS } from '../../app/nav.js';
import { auditChoicesQuery, auditQuery } from '../../app/queries.js';
import { DayFilter } from '../../components/DayFilter.js';
import { FilterField } from '../../components/FilterFields.js';
import { ListBar } from '../../components/ListBar.js';
import { ListSearch } from '../../components/ListSearch.js';
import { Card, EmptyState, PageHeader, PageSkeleton, TabNav } from '../../components/ui.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { byLabel } from '../../lib/filter-options.js';
import type { FilterOption } from '../../lib/filter-options.js';
import { useListAddress } from '../../lib/list-address.js';
import type { FilterNames } from '../../lib/table-file.js';
import { AuditEvents, DownloadEvidence, OpenedSwitch, TrailPages } from './AuditTrail.js';
import { whatWasDone } from './audit-words.js';
import { eventCount, placeInTrail, recordNamed, TRAIL_PLACE } from './trail.js';

/** Each action in words, A to Z; two that read the same keep their codes, which tell them apart. */
function actionOptions(actions: readonly string[]): FilterOption[] {
  const options = actions.map((value) => ({ value, label: whatWasDone(value) }));
  return options
    .map(({ value, label }) => ({
      value,
      label: options.some((other) => other.value !== value && other.label === label)
        ? `${label} (${value})`
        : label,
    }))
    .sort(byLabel);
}

const NO_FILTER = Object.fromEntries(
  Object.keys(LISTS.audit.filters).map((key) => [key, '']),
) as Record<keyof ListAddress<'audit'>, string>;

/**
 * The append-only audit trail in words: who did what to which record, when and why, with the old
 * value and the new where the reader may open the record (CLAUDE.md rule 6). What it is narrowed
 * by and which page of it is open are in the address.
 */
export function AuditPage(): ReactNode {
  const [address, narrowBy] = useListAddress('audit', TRAIL_PLACE);
  const place = placeInTrail(useSearch({ strict: false }));
  const trail = useQuery({
    ...auditQuery({ ...auditAskedFor(address), ...place }),
    placeholderData: keepPreviousData,
  });
  const choices = useQuery(auditChoicesQuery);
  const people = choices.data?.people.map(({ id, name }) => ({ value: id, label: name })) ?? [];
  const page = trail.data;
  const names: FilterNames<'audit'> = {
    person: (id) => people.find(({ value }) => value === id)?.label,
    record: (id) => recordNamed(page, id),
  };
  const isNarrowed = Object.keys(address).some((key) => key !== 'opened');
  return (
    <>
      <PageHeader
        title="Audit trail"
        meta="Who did what and when, newest first. Every change is added to it, and nothing in it is ever edited or deleted."
      />
      <TabNav label="Admin" items={ADMIN_TABS} />
      {trail.isPending || choices.isPending ? <PageSkeleton rows={8} /> : null}
      {trail.isLoadingError ? (
        <UnavailableState
          card
          subject="The audit trail"
          error={trail.error}
          forbidden={{
            title:
              'The audit trail is available to operations, approvers, auditors and platform admins',
            detail: 'Ask a platform administrator if you need access.',
          }}
          notReady={{ title: 'The audit trail is not available yet' }}
          errorTitle="Audit trail unavailable"
          testId="audit-unavailable"
        />
      ) : null}
      {page === undefined || choices.isPending ? null : (
        <Card>
          <ListBar
            views="/admin/audit"
            count={eventCount(page)}
            file={null}
            busy={false}
            action={<DownloadEvidence address={address} names={names} />}
          >
            <ListSearch
              label="Record"
              placeholder="Its name"
              words={address.q}
              narrowBy={narrowBy}
            />
            <FilterField
              label="Person"
              all="Everybody"
              options={people}
              value={address.person ?? ''}
              onPick={(person) => narrowBy({ person })}
            />
            <FilterField
              label="What was done"
              all="Everything"
              options={actionOptions(choices.data?.actions ?? [])}
              value={address.action ?? ''}
              onPick={(action) => narrowBy({ action })}
            />
            <DayFilter label="From" day={address.from} onDay={(from) => narrowBy({ from })} />
            <DayFilter label="To" day={address.to} onDay={(to) => narrowBy({ to })} />
            {/* An action that is asked for by name is shown, opened or not. */}
            {address.action === undefined ? (
              <OpenedSwitch
                isOn={address.opened === 'yes'}
                onSwitch={(isOn) => narrowBy({ opened: isOn ? 'yes' : '' })}
              />
            ) : null}
          </ListBar>
          {address.record === undefined ? null : (
            <p className="pb-meta">
              Only what was done to {names.record?.(address.record) ?? 'one record'}.{' '}
              <Button size="small" appearance="subtle" onClick={() => narrowBy({ record: '' })}>
                Show every record
              </Button>
            </p>
          )}
          {page.items.length > 0 ? (
            <AuditEvents
              events={page.items}
              label="Audit events"
              isStale={trail.isPlaceholderData}
              named
            />
          ) : isNarrowed || Object.keys(place).length > 0 ? (
            <>
              <EmptyState
                title="No event under these filters"
                detail="Times are in UTC. A record is found by its name only by someone who may open it."
                testId="audit-empty"
              />
              <p className="pb-pages">
                <Button size="small" appearance="secondary" onClick={() => narrowBy(NO_FILTER)}>
                  Show every event
                </Button>
              </p>
            </>
          ) : (
            <EmptyState
              title="No events yet"
              detail="Events appear here as soon as a business record, approval, export or flag changes."
              testId="audit-empty"
            />
          )}
          <TrailPages page={page} />
          <p className="pb-meta" data-testid="audit-note">
            A record is named, and a value that was written over is shown, only to a reader who may
            open that record. The download holds every event under the filters, with a hash that
            shows whether the file was changed since.
          </p>
        </Card>
      )}
    </>
  );
}
