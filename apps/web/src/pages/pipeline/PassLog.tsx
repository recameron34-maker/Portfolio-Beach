import { useCallback } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Label, Option } from '@fluentui/react-components';
import type { OpportunityRow } from '@pb/contracts';
import { DayFilter } from '../../components/DayFilter.js';
import { FilterField } from '../../components/FilterFields.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { ListBar } from '../../components/ListBar.js';
import { ListSearch } from '../../components/ListSearch.js';
import { TableWrap } from '../../components/TableWrap.js';
import { Card, EmptyState, Field, SectionHeader } from '../../components/ui.js';
import { formatDate, labelOf, MISSING, plural } from '../../lib/format.js';
import { useListAddress } from '../../lib/list-address.js';
import { everyRow, isBehind } from '../../lib/pages.js';
import { tableFile, underFilters } from '../../lib/table-file.js';
import { opportunitiesPage, opportunitiesQuery } from './api.js';
import {
  broughtInHint,
  PASS_LOG_EMPTY,
  PASS_LOG_FILE,
  passLogOptions,
  passLogSearch,
  sponsorText,
} from './pipeline.js';

function Rows({ rows }: { rows: readonly OpportunityRow[] }): ReactNode {
  return (
    <TableWrap label="Pass log" file="above">
      <table className="pb-table" aria-label="Pass log">
        <thead>
          <tr>
            <th>Deal</th>
            <th>Company</th>
            <th>Sponsor and fund</th>
            <th>Deal type</th>
            <th>Reason</th>
            <th>Passed on</th>
            <th>Deal lead</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} data-testid={`pass-log-row-${r.id}`}>
              <td className="pb-nowrap">
                <Link to="/pipeline/$id" params={{ id: r.id }}>
                  {r.name}
                </Link>
              </td>
              <td className="pb-col-text">{r.companyName}</td>
              <td className="pb-col-text">{sponsorText(r)}</td>
              <td>{labelOf(r.dealType)}</td>
              <td>{r.passReasonCode === null ? MISSING : labelOf(r.passReasonCode)}</td>
              <td className="pb-nowrap" title={broughtInHint(r) ?? undefined}>
                {r.broughtIn ? `By ${formatDate(r.stageEnteredOn)}` : formatDate(r.stageEnteredOn)}
              </td>
              <td className="pb-nowrap">{r.owner === null ? 'No deal lead' : r.owner.name}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/**
 * The pass log (docs/04 M5, decision 0033): every passed deal the reader may see, with its reason
 * code and the day it was passed, searched by deal or company name, sponsor, reason and a range of
 * pass dates. A deal brought in as passed has the day by which it had been. Everything here is read
 * from the passed deals themselves, through the route, never from the page the board loaded:
 * whether any deal was passed, how many, the sponsors and reasons offered (one read of every passed
 * deal) and what a search finds (the same read, with the search in its query). The note of a pass
 * is on the deal, one click away.
 */
export function PassLog(): ReactNode {
  const [address, narrowBy] = useListAddress('passed');
  const search = { stage: 'Passed', ...passLogSearch(address) } as const;
  const narrowByWords = useCallback(({ q }: { q: string }) => narrowBy({ passed: q }), [narrowBy]);
  // Every passed deal, unsearched: with no search set, the read below is this one, asked once.
  const all = useQuery(opportunitiesQuery({ stage: 'Passed' }));
  const found = useQuery({
    ...opportunitiesQuery(search),
    placeholderData: keepPreviousData,
  });
  const page = found.data;
  const rows = page?.items ?? [];
  const everyPass = all.data?.items ?? [];
  const options = passLogOptions(everyPass);
  // The sponsor searched for can stand past that read; the deals it finds name it then.
  const { sponsors } = passLogOptions([...everyPass, ...rows]);
  const none = all.data !== undefined && options.passed === 0;
  // More passed deals than one read holds: their number is not known, so none is stated.
  const more = all.data !== undefined && all.data.nextCursor !== null;
  const searching = Object.keys(address).length > 0;
  const file =
    page === undefined || rows.length === 0
      ? null
      : tableFile(
          'passed',
          PASS_LOG_FILE,
          () => everyRow([page], (cursor) => opportunitiesPage(search, cursor)),
          underFilters('passed', address, {
            sponsor: (id) => sponsors.find((s) => s.id === id)?.name,
          }),
        );
  return (
    <Card testId="pass-log">
      <SectionHeader
        aside={
          none || more || all.data === undefined || found.data === undefined
            ? undefined
            : `${rows.length} of ${plural(options.passed, 'passed deal')}`
        }
      >
        Pass log
      </SectionHeader>
      {none ? (
        <EmptyState
          title="No deal has been passed"
          detail="A deal passed with its reason code is kept here, so a later look at the same company starts from why."
          testId="pass-log-none"
        />
      ) : (
        <>
          <ListBar
            file={file}
            busy={isBehind(found)}
            action={
              <Button size="small" disabled={!searching} onClick={() => narrowBy(PASS_LOG_EMPTY)}>
                Clear search
              </Button>
            }
          >
            <ListSearch
              label="Deal or company"
              className="pb-pipe-filter"
              words={address.passed}
              narrowBy={narrowByWords}
            />
            <FilterField
              id="pass-log-sponsor"
              className="pb-pipe-filter"
              label="Sponsor"
              all="All sponsors"
              options={sponsors.map((s) => ({ value: s.id, label: s.name }))}
              value={address.sponsor ?? ''}
              onPick={(sponsor) => narrowBy({ sponsor })}
            />
            <Field>
              <Label htmlFor="pass-log-reason">Reason</Label>
              <Dropdown
                id="pass-log-reason"
                className="pb-pipe-filter"
                value={address.reason === undefined ? 'All reasons' : labelOf(address.reason)}
                selectedOptions={[address.reason ?? '']}
                onOptionSelect={(_e, d) => narrowBy({ reason: d.optionValue ?? '' })}
              >
                <Option value="">All reasons</Option>
                {options.reasons.map((code) => (
                  <Option key={code} value={code} text={labelOf(code)}>
                    {labelOf(code)}
                  </Option>
                ))}
              </Dropdown>
            </Field>
            <DayFilter
              id="pass-log-from"
              label="Passed from"
              day={address.from}
              onDay={(from) => narrowBy({ from })}
            />
            <DayFilter
              id="pass-log-to"
              label="Passed to"
              day={address.to}
              onDay={(to) => narrowBy({ to })}
            />
          </ListBar>
          {found.isError ? (
            <UnavailableState
              inline
              error={found.error}
              subject="The pass log"
              errorTitle="Pass log unavailable"
              testId="pass-log-unavailable"
            />
          ) : found.data === undefined ? (
            <p className="pb-meta">Loading the pass log</p>
          ) : rows.length === 0 ? (
            <EmptyState
              title="No passed deal matches this search"
              detail="Try part of the deal or company name, another sponsor or reason, or a wider range of dates."
              testId="pass-log-empty"
            />
          ) : (
            <Rows rows={rows} />
          )}
          {found.data !== undefined && found.data.nextCursor !== null ? (
            <p className="pb-meta pb-pipe-note" data-testid="pass-log-truncated">
              Showing the first {rows.length} passed deals that match; narrow the search to see the
              rest.
            </p>
          ) : null}
          {more ? (
            <p className="pb-meta pb-pipe-note" data-testid="pass-log-choices">
              The sponsors and reasons offered are those of the first{' '}
              {plural(options.passed, 'passed deal')}.
            </p>
          ) : null}
        </>
      )}
    </Card>
  );
}
