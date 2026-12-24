import { Fragment, useId } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ClientSummary, ViewPage } from '@pb/contracts';
import { clientsFoundQuery } from '../app/queries.js';
import {
  formatDate,
  formatMoic,
  formatMoneyM,
  formatPct,
  joinList,
  labelOf,
  plural,
} from '../lib/format.js';
import { TablesOf } from './DownloadTable.js';
import { ListBar } from './ListBar.js';
import { ListSearch } from './ListSearch.js';
import { UnavailableState } from './UnavailableState.js';
import { TableWrap } from './TableWrap.js';
import {
  Card,
  EmptyState,
  NumCell,
  PageContext,
  PageSkeleton,
  ReasonCell,
  SectionHeader,
  StatTile,
  Subhead,
} from './ui.js';
import { CommitmentFigures, CommitmentHeads } from '../pages/capital/commitment-figures.js';
import { commitmentColumns, commitmentLines } from '../pages/capital/commitment-file.js';
import { useListAddress } from '../lib/list-address.js';
import { isBehind } from '../lib/pages.js';
import { WHO_READS_EVERY_CLIENT } from '../lib/roles.js';
import { inOneCurrency, tableFile, underFilters } from '../lib/table-file.js';
import type { FileColumn } from '../lib/table-file.js';
import { balanceTiles } from '../lib/tiles.js';
import { anyConverted, inBookCurrency, keptIn, unconverted } from '../lib/currency-words.js';
import { coverageNotes, notCalculable, totalWaits } from '../lib/value-words.js';

/** Who sees a client at all: said where there is none to show. */
const ENTITLED = `Client data is visible to ${WHO_READS_EVERY_CLIENT}, and to the investor relations users entitled to each client.`;

const CLIENTS: readonly FileColumn<ClientSummary>[] = [
  ['Client', 'text', (c) => c.name],
  ['Reporting', 'text', (c) => labelOf(c.reportingCadence)],
  ['Reporting basis', 'text', (c) => c.reportingBases.map((b) => labelOf(b)).join(', ')],
  ['Commitment', 'money', (c) => c.totals.commitment],
  ['Invested share', 'money', (c) => c.totals.invested],
  ['Distributions share', 'money', (c) => c.totals.distributions],
  ['NAV share', 'money', (c) => c.totals.nav],
  ['Gross MOIC', 'multiple', (c) => c.totals.grossMoic],
];
const CLIENT_VEHICLES = inOneCurrency<ClientSummary['vehicles'][number]>(
  [
    ['Vehicle', 'text', (v) => v.vehicleName],
    ['Vehicle type', 'text', (v) => labelOf(v.vehicleType)],
    ['Commitment', 'money', (v) => v.commitment],
    ['Closing no.', 'count', (v) => v.closingNumber],
    ['Ownership', 'percent', (v) => v.ownershipPct],
    ['Invested share', 'money', (v) => v.invested],
    ['Distributions share', 'money', (v) => v.distributions],
    ['NAV share', 'money', (v) => v.nav],
    ['Gross MOIC', 'multiple', (v) => v.grossMoic],
  ],
  (v) => v,
);

/** Why some share of a vehicle's figures is open, in a sentence; null when none is. */
function openShare(v: ClientSummary['vehicles'][number]): string | null {
  if (v.invested !== null && v.distributions !== null && v.nav !== null) return null;
  if (v.ownershipPct === null) return 'no ownership share on record.';
  const notes = coverageNotes({ ...v, count: v.positions }, false);
  return notes.length === 0 ? 'no position with figures on record.' : notes.join(' ');
}

/** Which totals of a client are open, to begin the sentence that says why; all four are "Totals". */
function whichTotals(t: ClientSummary['totals']): string {
  const open = [
    { what: 'invested share', value: t.invested },
    { what: 'distributions share', value: t.distributions },
    { what: 'NAV share', value: t.nav },
    { what: 'gross MOIC', value: t.grossMoic },
  ].flatMap(({ what, value }) => (value === null ? [what] : []));
  if (open.length === 4) return 'Totals';
  const words = joinList(open);
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** What a row says of its vehicle under the name: its type, and the currency it is kept in if another. */
const joinParts = (...parts: (string | null)[]): string =>
  parts.filter((part) => part !== null).join('. ');

/** When a client is reported to and on which figures: "Quarterly reporting · Gross, Net". */
export function ReportingWords({ client }: { client: ClientSummary }): ReactNode {
  const bases = client.reportingBases.map((b) => labelOf(b)).join(', ');
  return `${labelOf(client.reportingCadence)} reporting${bases === '' ? '' : ` \u00B7 ${bases}`}`;
}

/** A prospect or a former client that holds nothing with us: it is known, and has no figures. */
export const hasNoFigures = ({ status, vehicles, ownCommitments }: ClientSummary): boolean =>
  status !== null &&
  status !== 'client_status.client' &&
  vehicles.length + ownCommitments.length === 0;

/** A client's commitments and its share of each vehicle, in one card under the heading given. */
export function ClientCard({
  client,
  asOf,
  heading,
  aside,
}: {
  client: ClientSummary;
  asOf: string;
  heading: ReactNode;
  aside?: ReactNode;
}): ReactNode {
  const reasonId = useId();
  const t = client.totals;
  // A total is not calculable while a vehicle's share is not.
  const open = client.vehicles.flatMap((v) => {
    const reason = openShare(v);
    return reason === null ? [] : [`${v.vehicleName}: ${reason}`];
  });
  // Said once, under the strip; each total it leaves out points to it.
  const why = open.length === 0 ? undefined : `${whichTotals(t)} not calculable. ${open.join(' ')}`;
  const reasonFor = (value: string | null): string | undefined =>
    value === null && why !== undefined ? reasonId : undefined;
  return (
    <Card testId={`client-${client.id}`}>
      <SectionHeader aside={aside}>{heading}</SectionHeader>
      <div ref={balanceTiles} className="pb-tiles">
        <StatTile
          label="Commitment"
          value={formatMoneyM(t.commitment)}
          hint={
            t.commitment === null ? totalWaits(client.vehicles, 'committed', 'vehicle') : undefined
          }
        />
        <StatTile
          label="Invested share"
          value={formatMoneyM(t.invested)}
          describedBy={reasonFor(t.invested)}
        />
        <StatTile
          label="Distributions share"
          value={formatMoneyM(t.distributions)}
          describedBy={reasonFor(t.distributions)}
        />
        <StatTile label="NAV share" value={formatMoneyM(t.nav)} describedBy={reasonFor(t.nav)} />
        <StatTile
          label="Gross MOIC"
          value={formatMoic(t.grossMoic)}
          describedBy={reasonFor(t.grossMoic)}
        />
      </div>
      {why === undefined ? null : (
        <p className="pb-meta pb-client-reason" id={reasonId}>
          {why}
        </p>
      )}
      <TableWrap
        label={`${client.name} vehicles`}
        file={
          client.vehicles.length === 0
            ? 'above'
            : tableFile('client.vehicles', CLIENT_VEHICLES, client.vehicles, { asOf })
        }
      >
        <table className="pb-table" aria-label={`${client.name} vehicles`}>
          <thead>
            <tr>
              <th>Vehicle</th>
              <th className="num">Commitment</th>
              <th className="num">Closing no.</th>
              <th className="num">Ownership</th>
              <th className="num">Invested share</th>
              <th className="num">Distributions share</th>
              <th className="num">NAV share</th>
              <th className="num">Gross MOIC</th>
            </tr>
          </thead>
          <tbody>
            {client.vehicles.map((v) => {
              const rowWhy = notCalculable(openShare(v));
              const shares = [
                formatPct(v.ownershipPct),
                formatMoneyM(v.invested),
                formatMoneyM(v.distributions),
                formatMoneyM(v.nav),
                formatMoic(v.grossMoic),
              ];
              return (
                <tr key={v.vehicleId}>
                  <td className="pb-col-text">
                    {v.vehicleName}
                    <span className="pb-cell-sub">
                      {joinParts(labelOf(v.vehicleType), keptIn(v.converted))}
                    </span>
                  </td>
                  <ReasonCell
                    text={formatMoneyM(v.commitment)}
                    why={unconverted(v.converted, 'committed')}
                  />
                  <NumCell>{String(v.closingNumber)}</NumCell>
                  {/* A share the client has no figure for carries the row's reason. */}
                  {shares.map((text, i) => (
                    <ReasonCell key={i} text={text} why={rowWhy} />
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
      {client.vehicles.length === 0 ? (
        <p className="pb-meta">This client has no commitment to a firm vehicle on record.</p>
      ) : null}
      <OwnCommitments client={client} asOf={asOf} />
    </Card>
  );
}

/**
 * The commitments made for the client alone, in the words of the commitments page. No position of
 * ours carries one, so its value is what a statement states, and it is in none of the figures of
 * the client's vehicles (docs/08 rule 18.9).
 */
function OwnCommitments({ client, asOf }: { client: ClientSummary; asOf: string }): ReactNode {
  if (client.ownCommitments.length === 0) return null;
  const name = `${client.name}'s own commitments`;
  return (
    <>
      <Subhead>Own commitments</Subhead>
      <TableWrap
        label={name}
        file={tableFile(
          'client.commitments',
          commitmentColumns(['Sponsor fund', 'Vehicle']),
          commitmentLines(client.ownCommitments),
          { asOf },
        )}
      >
        <table className="pb-table" aria-label={name}>
          <thead>
            <tr>
              <th>Sponsor fund</th>
              <CommitmentHeads />
            </tr>
          </thead>
          <tbody>
            {client.ownCommitments.map((row) => (
              <tr key={row.id}>
                <td className="pb-col-text">
                  {row.sponsorFundName}
                  <span className="pb-cell-sub">{row.vehicleName}</span>
                </td>
                <CommitmentFigures row={row} />
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="pb-meta">
        Made for this client alone. None of the figures above counts these commitments.
      </p>
    </>
  );
}

/**
 * Client look-through: each entitled client's commitments and its share of every vehicle's pooled
 * figures (position times ownership, docs/03 section 4). Rendered by Reporting, Clients and by the
 * Analytics Clients tab; the API returns only the clients the caller is entitled to (SEC-5.2).
 */
export function ClientLookThrough({
  views,
  note,
  whenEmpty,
}: {
  /** The page, where it is the clients' own and keeps their views. */
  views?: ViewPage | undefined;
  /** A sentence after the last client, such as how a share is worked out. */
  note?: string | undefined;
  /** What stands under the words that there is no client to show. */
  whenEmpty?: ReactNode;
} = {}): ReactNode {
  const [address, narrowBy] = useListAddress('clients');
  const q = useQuery({
    ...clientsFoundQuery(address.q ?? ''),
    placeholderData: keepPreviousData,
  });
  if (q.isPending) return <PageSkeleton tiles={5} rows={3} />;
  if (q.isError) {
    return (
      <UnavailableState
        card
        subject="Client look-through"
        error={q.error}
        forbidden={{ title: 'No entitled clients', detail: ENTITLED }}
        notReady={{
          title: 'Client look-through is not available yet',
          detail: 'Client views are not available in this version.',
        }}
        errorTitle="Client look-through unavailable"
        testId="clients-unavailable"
      />
    );
  }
  const { items, asOf } = q.data;
  const shown = items.filter((client) => !hasNoFigures(client));
  const others = items.filter(hasNoFigures);
  if (items.length === 0 && address.q === undefined) {
    return (
      <Card>
        <EmptyState title="No entitled clients" detail={ENTITLED} testId="clients-empty" />
        {whenEmpty}
      </Card>
    );
  }
  return (
    <>
      <PageContext
        testId="clients-asof"
        items={[
          `As of ${formatDate(asOf)}`,
          plural(shown.length, 'entitled client'),
          ...inBookCurrency(shown.some((c) => anyConverted(c.vehicles))),
        ]}
        note="Shares use approved figures and cover the positions visible to you."
      />
      <ListBar
        views={views}
        file={
          shown.length === 0
            ? null
            : tableFile('clients', CLIENTS, shown, { ...underFilters('clients', address), asOf })
        }
        busy={isBehind(q)}
      >
        <ListSearch words={address.q} narrowBy={narrowBy} placeholder="Search clients" />
      </ListBar>
      {items.length === 0 ? (
        <EmptyState
          title={`No client matches "${address.q ?? ''}"`}
          detail="Clear the search to see every client you may see."
        />
      ) : null}
      {shown.map((c) => (
        <TablesOf key={c.id} id={c.id} name={c.name}>
          <ClientCard
            client={c}
            asOf={asOf}
            heading={
              <Link to="/reporting/clients/$id" params={{ id: c.id }}>
                {c.name}
              </Link>
            }
            aside={<ReportingWords client={c} />}
          />
        </TablesOf>
      ))}
      {others.length === 0 ? null : (
        <p className="pb-meta pb-client-note" data-testid="clients-without-figures">
          {'Prospects and former clients: '}
          {others.map((c, at) => (
            <Fragment key={c.id}>
              {at === 0 ? '' : ', '}
              <Link to="/reporting/clients/$id" params={{ id: c.id }}>
                {c.name}
              </Link>
            </Fragment>
          ))}
          .
        </p>
      )}
      {note === undefined ? null : <p className="pb-meta pb-client-note">{note}</p>}
    </>
  );
}
