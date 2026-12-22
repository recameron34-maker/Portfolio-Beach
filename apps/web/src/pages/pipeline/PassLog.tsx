import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Input, Label, Option } from '@fluentui/react-components';
import type { OpportunityRow } from '@pb/contracts';
import { UnavailableState } from '../../components/UnavailableState.js';
import { Card, EmptyState, Field, SectionHeader, TableWrap, Toolbar } from '../../components/ui.js';
import { formatDate, labelOf, MISSING, plural } from '../../lib/format.js';
import { opportunitiesQuery } from './api.js';
import { broughtInHint, passLogOptions, passLogSearch, PASS_LOG_EMPTY } from './pipeline.js';
import type { PassLogFilters } from './pipeline.js';

function sponsorText(row: OpportunityRow): string {
  return row.sponsorFund === null
    ? row.sponsor.name
    : `${row.sponsor.name}, ${row.sponsorFund.name}`;
}

function Rows({ rows }: { rows: readonly OpportunityRow[] }): ReactNode {
  return (
    <TableWrap label="Pass log">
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
  const [filters, setFilters] = useState<PassLogFilters>(PASS_LOG_EMPTY);
  // Every passed deal, unsearched: with no search set, the read below is this one, asked once.
  const all = useQuery(opportunitiesQuery({ stage: 'Passed' }));
  const found = useQuery({
    ...opportunitiesQuery({ stage: 'Passed', ...passLogSearch(filters) }),
    placeholderData: keepPreviousData,
  });
  const options = passLogOptions(all.data?.items ?? []);
  const none = all.data !== undefined && options.passed === 0;
  // More passed deals than one read holds: their number is not known, so none is stated.
  const more = all.data !== undefined && all.data.nextCursor !== null;
  const set = (patch: Partial<PassLogFilters>): void => setFilters((f) => ({ ...f, ...patch }));
  const sponsor = options.sponsors.find((s) => s.id === filters.sponsorId);
  const searching = Object.values(passLogSearch(filters)).some((v) => v !== undefined);
  const rows = found.data?.items ?? [];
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
          <Toolbar
            end={
              <Button size="small" disabled={!searching} onClick={() => setFilters(PASS_LOG_EMPTY)}>
                Clear search
              </Button>
            }
          >
            <Field>
              <Label htmlFor="pass-log-q">Deal or company</Label>
              <Input
                id="pass-log-q"
                className="pb-pipe-filter"
                value={filters.q}
                onChange={(_e, d) => set({ q: d.value })}
              />
            </Field>
            <Field>
              <Label htmlFor="pass-log-sponsor">Sponsor</Label>
              <Dropdown
                id="pass-log-sponsor"
                className="pb-pipe-filter"
                value={sponsor === undefined ? 'All sponsors' : sponsor.name}
                selectedOptions={[filters.sponsorId]}
                onOptionSelect={(_e, d) => set({ sponsorId: d.optionValue ?? '' })}
              >
                <Option value="">All sponsors</Option>
                {options.sponsors.map((s) => (
                  <Option key={s.id} value={s.id} text={s.name}>
                    {s.name}
                  </Option>
                ))}
              </Dropdown>
            </Field>
            <Field>
              <Label htmlFor="pass-log-reason">Reason</Label>
              <Dropdown
                id="pass-log-reason"
                className="pb-pipe-filter"
                value={filters.reason === '' ? 'All reasons' : labelOf(filters.reason)}
                selectedOptions={[filters.reason]}
                onOptionSelect={(_e, d) => set({ reason: d.optionValue ?? '' })}
              >
                <Option value="">All reasons</Option>
                {options.reasons.map((code) => (
                  <Option key={code} value={code} text={labelOf(code)}>
                    {labelOf(code)}
                  </Option>
                ))}
              </Dropdown>
            </Field>
            <Field>
              <Label htmlFor="pass-log-from">Passed from</Label>
              <Input
                id="pass-log-from"
                type="date"
                value={filters.from}
                onChange={(_e, d) => set({ from: d.value })}
              />
            </Field>
            <Field>
              <Label htmlFor="pass-log-to">Passed to</Label>
              <Input
                id="pass-log-to"
                type="date"
                value={filters.to}
                onChange={(_e, d) => set({ to: d.value })}
              />
            </Field>
          </Toolbar>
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
