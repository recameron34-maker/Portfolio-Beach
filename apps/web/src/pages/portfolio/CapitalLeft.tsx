import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { CapitalLeftDetail, CapitalLeftList, CapitalLeftRow } from '@pb/contracts';
import { capitalLeftQuery, meQuery, vehicleCapitalLeftQuery } from '../../app/queries.js';
import { TableWrap } from '../../components/TableWrap.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import {
  Card,
  Notice,
  ReasonCell,
  RowsSkeleton,
  SectionHeader,
  StatTile,
} from '../../components/ui.js';
import { formatDate, formatPct, lowerFirst, MISSING } from '../../lib/format.js';
import { seesAllClients } from '../../lib/roles.js';
import { tableFile } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import { balanceTiles } from '../../lib/tiles.js';
import type { ActionLog } from '../../lib/workflow.js';
import { EditRecordButton, RecordButton } from '../book/RecordButton.js';
import {
  besideWords,
  inMillions,
  investedAndPromised,
  leftWords,
  linesOf,
  missingFor,
  periodWords,
  reserveWords,
  unplacedWords,
} from './capital-left.js';
import type { LeftLine } from './capital-left.js';
import './capital-left.css';

/*
 * What a vehicle has left to invest (docs/08 rule 27.4; decision 0041, D27), on the page of the
 * vehicle and for every vehicle under their list. It rests on what each client committed, so both
 * are there for those who read every client (SEC-5.2) and the API is asked for nobody else.
 */

const RESTS_ON = 'Worked out from the investments, commitments and deals you may open.';

const useReadsEveryClient = (): boolean => seesAllClients(useQuery(meQuery).data?.roles ?? []);

/* ---- On the page of a vehicle ---- */

function Parts({
  line,
  vehicle,
  onSaid,
}: {
  line: LeftLine;
  vehicle: string;
  onSaid: ActionLog['record'];
}): ReactNode {
  return (
    <ul className="pb-item-list pb-left-parts" aria-label={line.label}>
      {line.parts.map(({ key, name, path, note, amount }) => (
        <li key={key}>
          <span className="pb-left-part">
            {path === null ? name : <Link to={path}>{name}</Link>}
            <span className="pb-cell-sub">{note}</span>
          </span>
          <span className={amount === MISSING ? 'pb-left-amount is-missing' : 'pb-left-amount'}>
            {amount}
          </span>
          {line.key === 'reserve' ? (
            <EditRecordButton
              kind="reserve"
              id={key}
              name={vehicle}
              label={`Edit the reserve ${lowerFirst(name)}`}
              quiet
              onSaid={onSaid}
            />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** A line of the figure: its words, how it counts, and once opened what it is made of. */
function Line(props: Parameters<typeof Parts>[0]): ReactNode {
  const { label, note, amount, parts } = props.line;
  const says = (
    <>
      <span className="pb-left-part">
        {label}
        <span className="pb-cell-sub">{note}</span>
      </span>
      <span className={amount === MISSING ? 'pb-left-amount is-missing' : 'pb-left-amount'}>
        {amount}
      </span>
    </>
  );
  return (
    <li>
      {parts.length === 0 ? (
        <div className="pb-left-line">{says}</div>
      ) : (
        <details className="pb-details">
          <summary className="pb-left-line">{says}</summary>
          <Parts {...props} />
        </details>
      )}
    </li>
  );
}

/** Why there is no figure, and the way to close it: the form of a client's commitment, or the list of what is missing. */
function WhatIsMissing({
  left,
  onSaid,
}: {
  left: CapitalLeftDetail;
  onSaid: ActionLog['record'];
}): ReactNode {
  const missing = missingFor(left);
  if (missing.length === 0) return null;
  return (
    <div className="pb-left-missing" data-testid="capital-left-missing">
      {missing.map((words) => (
        <Notice key={words} tone="watch">
          {words}
        </Notice>
      ))}
      <div className="pb-actions">
        {left.clientsMissing === null ? null : (
          <RecordButton
            kind="client_commitment"
            label="Add what a client committed"
            title="Add what a client committed"
            fixed={{ vehicle: left.vehicle.name }}
            about={left.vehicle.name}
            onSaid={onSaid}
          />
        )}
        {left.withoutPayments === 0 ? null : (
          <Link to="/data/missing">What is missing, investment by investment</Link>
        )}
      </div>
    </div>
  );
}

function Tiles({ left }: { left: CapitalLeftDetail }): ReactNode {
  const { currency } = left;
  const period = periodWords(left.investmentPeriodEnd, left.asOf);
  return (
    <div ref={balanceTiles} className="pb-tiles" data-testid="capital-left-tiles">
      <StatTile label="Left to invest" {...leftWords(left)} />
      <StatTile
        label="Invested and promised"
        value={inMillions(investedAndPromised(left), currency)}
        hint="Deals agreed included"
      />
      <StatTile label="Reserve" {...reserveWords(left, left.reserves)} />
      <StatTile
        label="New investments until"
        value={period.value}
        hint={period.hint}
        tone={period.hasEnded ? 'watch' : undefined}
      />
    </div>
  );
}

function Worked({
  left,
  onSaid,
}: {
  left: CapitalLeftDetail;
  onSaid: ActionLog['record'];
}): ReactNode {
  const beside = [besideWords(left), unplacedWords(left.unplacedDeals)].filter(
    (words) => words !== null,
  );
  const { value } = leftWords(left);
  return (
    <>
      <Tiles left={left} />
      <WhatIsMissing left={left} onSaid={onSaid} />
      <ul className="pb-left-lines" aria-label="How what is left is worked out">
        {linesOf(left).map((line) => (
          <Line key={line.key} line={line} vehicle={left.vehicle.name} onSaid={onSaid} />
        ))}
        <li>
          <div className="pb-left-line is-result">
            <span className="pb-left-part">Left to invest</span>
            <span className={value === MISSING ? 'pb-left-amount is-missing' : 'pb-left-amount'}>
              {value}
            </span>
          </div>
        </li>
      </ul>
      {beside.map((words) => (
        <p key={words} className="pb-meta pb-left-note">
          {words}
        </p>
      ))}
      <p className="pb-meta pb-left-note">
        {RESTS_ON} Not on record here, and so not in it: what was called from its clients, whether
        it may invest again what came back for good, and its own fees and expenses. Keep what those
        need in its reserve.
      </p>
    </>
  );
}

/** What this vehicle has left to invest, with every line opening what it is made of. */
export function VehicleCapitalLeft({
  vehicle,
  onSaid,
}: {
  vehicle: { id: string; name: string };
  onSaid: ActionLog['record'];
}): ReactNode {
  const reads = useReadsEveryClient();
  const q = useQuery({ ...vehicleCapitalLeftQuery(vehicle.id), enabled: reads });
  if (!reads) return null;
  return (
    <Card testId="vehicle-capital-left">
      <SectionHeader
        actions={
          <RecordButton
            kind="reserve"
            label="Set a reserve"
            title="Set a reserve"
            fixed={{ vehicle: vehicle.name }}
            about={vehicle.name}
            onSaid={onSaid}
          />
        }
      >
        Left to invest
      </SectionHeader>
      {q.isPending ? (
        <RowsSkeleton rows={7} />
      ) : q.isError ? (
        <UnavailableState inline error={q.error} subject="What is left to invest" />
      ) : (
        <Worked left={q.data} onSaid={onSaid} />
      )}
    </Card>
  );
}

/* ---- Under the list of vehicles ---- */

/** Each figure in the vehicle's own currency, which stands beside it, with why one is open. */
const LEFT: readonly FileColumn<CapitalLeftRow>[] = [
  ['Vehicle', 'text', (row) => row.vehicle.name],
  ['Currency', 'text', (row) => row.currency],
  ['Left to invest', 'money', (row) => row.left],
  ['Share of what is committed', 'percent', (row) => row.leftShare],
  ['Committed', 'money', (row) => row.committed],
  ['Invested and promised', 'money', investedAndPromised],
  ['Reserve', 'money', (row) => row.reserve],
  ['New investments until', 'day', (row) => row.investmentPeriodEnd],
  ['What is missing', 'text', (row) => missingFor(row).join(' ')],
];

function EveryVehicle({ list }: { list: CapitalLeftList }): ReactNode {
  const unplaced = unplacedWords(list.unplacedDeals);
  return (
    <>
      <TableWrap
        label="Left to invest, by vehicle"
        file={tableFile('vehicles.left', LEFT, list.items, { asOf: list.asOf })}
      >
        <table className="pb-table" aria-label="Left to invest, by vehicle">
          <thead>
            <tr>
              <th>Vehicle</th>
              <th className="num">Left to invest</th>
              <th className="num">Committed</th>
              <th className="num">Invested and promised</th>
              <th className="num">Reserve</th>
              <th>New investments until</th>
            </tr>
          </thead>
          <tbody>
            {list.items.map((row) => {
              const { vehicle, currency, committed, reserve, leftShare, investmentPeriodEnd } = row;
              const why = missingFor(row);
              const [clients, payments] = [
                row.clientsMissing === null ? undefined : why[0],
                row.withoutPayments === 0 ? undefined : why.at(-1),
              ];
              const period = periodWords(investmentPeriodEnd, list.asOf);
              return (
                <tr key={vehicle.id}>
                  <td className="pb-nowrap">
                    <Link to="/portfolio/vehicles/$id" params={{ id: vehicle.id }}>
                      {vehicle.name}
                    </Link>
                  </td>
                  <ReasonCell
                    text={inMillions(row.left, currency)}
                    why={why.join(' ')}
                    sub={leftShare === null ? undefined : formatPct(leftShare)}
                  />
                  <ReasonCell text={inMillions(committed, currency)} why={clients} />
                  <ReasonCell
                    text={inMillions(investedAndPromised(row), currency)}
                    why={payments}
                  />
                  <ReasonCell text={inMillions(reserve, currency)} why="No reserve is on record." />
                  <td className="pb-nowrap">
                    {investmentPeriodEnd === null ? (
                      <span className="is-missing" title={period.hint}>
                        {MISSING}
                        <span className="pb-visually-hidden"> {period.hint}</span>
                      </span>
                    ) : (
                      <>
                        {formatDate(investmentPeriodEnd)}
                        {period.hasEnded ? <span className="pb-cell-sub">It has ended</span> : null}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
      {unplaced === null ? null : <p className="pb-meta pb-left-note">{unplaced}</p>}
      <p className="pb-meta pb-left-note">
        {RESTS_ON} Open a vehicle for each step and what is missing.
      </p>
    </>
  );
}

/** What every vehicle has left to invest, side by side: which of them has room for a deal. */
export function CapitalLeftByVehicle(): ReactNode {
  const reads = useReadsEveryClient();
  const q = useQuery({ ...capitalLeftQuery, enabled: reads });
  if (!reads) return null;
  return (
    <Card testId="vehicles-capital-left">
      <SectionHeader>Left to invest</SectionHeader>
      {q.isPending ? (
        <RowsSkeleton rows={5} />
      ) : q.isError ? (
        <UnavailableState inline error={q.error} subject="What is left to invest" />
      ) : (
        <EveryVehicle list={q.data} />
      )}
    </Card>
  );
}
