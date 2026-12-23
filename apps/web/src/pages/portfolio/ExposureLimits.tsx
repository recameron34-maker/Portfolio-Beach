import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { LimitList, LimitOnRecord, LimitRow } from '@pb/contracts';
import { limitsQuery } from '../../app/queries.js';
import { useReadsEveryClient } from '../../app/useReadsEveryClient.js';
import { TableWrap } from '../../components/TableWrap.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import {
  Badge,
  Card,
  EmptyLine,
  Notice,
  ReasonCell,
  RowsSkeleton,
  SectionHeader,
} from '../../components/ui.js';
import { formatDate, plural } from '../../lib/format.js';
import { tableFile } from '../../lib/table-file.js';
import type { TableFile } from '../../lib/table-file.js';
import type { ActionLog } from '../../lib/workflow.js';
import { useMayEnter } from '../book/may.js';
import { EditRecordButton, RecordButton } from '../book/RecordButton.js';
import { inMillions } from './capital-left.js';
import {
  LIMITS,
  LIMITS_OF_ALL,
  allowedText,
  countsText,
  holderPath,
  limitShare,
  limitWords,
  moreLines,
  notesOf,
  placeName,
  placePath,
  roomOf,
  saysSo,
  shareText,
  standingWords,
  standsAside,
  whyOpen,
} from './exposure-limits.js';
import type { LimitNote } from './exposure-limits.js';
import './capital-left.css';

/*
 * The limits of a vehicle or a client beside what it holds and has agreed to (docs/08 rule 27.5;
 * decision 0041, D27): on its own page, and on the watchlist where one is near or over. A limit
 * says what somebody committed, so one of a vehicle is there for those who read every client
 * (SEC-5.2), and one of a client for whoever opens the page of that client.
 */

type Said = ActionLog['record'];
type Holder = LimitOnRecord['holder'];

const COUNTS =
  'What counts is what is still invested at cost, what is still to be paid and the deals agreed, as a share of what was committed. A fund counts in the limits on one sponsor and one fund alone, whatever it holds.';
const RESTS_ON = 'Worked out from the investments, commitments and deals you may open.';

/** Names in a sentence before the rest are counted. */
const NAMES_SHOWN = 5;

const linked = (name: string, path: string | null): ReactNode =>
  path === null ? name : <Link to={path}>{name}</Link>;

/** Names in a sentence, each a link to where it is put right. */
export function Named({ of }: Pick<LimitNote, 'of'>): ReactNode {
  const shown = of.slice(0, NAMES_SHOWN);
  const rest = of.length - shown.length;
  return shown.map(({ key, name, path }, at) => (
    <Fragment key={key}>
      {at === 0 ? '' : at === of.length - 1 ? ' and ' : ', '}
      {linked(name, path)}
      {rest > 0 && at === shown.length - 1 ? ` and ${plural(rest, 'other')}` : ''}
    </Fragment>
  ));
}

/** The document and the page that say so, a link where the document is on record. */
function Written({ limit }: { limit: LimitOnRecord }): ReactNode {
  const { documentId, page } = limit;
  const words = saysSo(limit);
  if (words === null) return 'No document on record';
  if (documentId === null) return words;
  return (
    <Link
      to="/documents/$id"
      params={{ id: documentId }}
      search={page !== null && /^\d+$/.test(page) ? { page: Number(page) } : {}}
    >
      {words}
    </Link>
  );
}

/** What says so, and since when it counts. */
export function SaysSo({ limit }: { limit: LimitOnRecord }): ReactNode {
  return (
    <span>
      <Written limit={limit} />, since {formatDate(limit.asOf)}
    </span>
  );
}

function LargestCell({ row }: { row: LimitRow }): ReactNode {
  const { measure, currency, limit, lines, others } = row;
  const [line, ...rest] = lines;
  const more = moreLines(row);
  return (
    <td className="pb-col-text">
      {line === undefined ? 'None yet' : linked(placeName(measure, line), placePath(measure, line))}
      {more === null ? null : (
        <details className="pb-details">
          <summary>{more}</summary>
          <ul
            className="pb-item-list pb-left-parts pb-limit-lines"
            aria-label={`${limitWords(row)}: the others`}
          >
            {rest.map((one) => {
              const { word, tone } = standingWords(one.standing);
              return (
                <li key={one.id ?? one.name}>
                  <span className="pb-left-part">
                    {linked(placeName(measure, one), placePath(measure, one))}
                    {one.standing === 'within' ? null : (
                      <span className="pb-cell-sub">
                        <Badge tone={tone}>{word}</Badge>
                      </span>
                    )}
                  </span>
                  <span className="pb-left-amount">
                    {countsText(one, currency)}
                    <span className="pb-cell-sub">{shareText(one, limit)}</span>
                  </span>
                </li>
              );
            })}
            {others === 0 ? null : <li>and {plural(others, 'smaller one')}</li>}
          </ul>
        </details>
      )}
    </td>
  );
}

function LimitCells({ row }: { row: LimitRow }): ReactNode {
  const { currency, lines, note, limit, standing } = row;
  const [line] = lines;
  const why = whyOpen(row) ?? 'Nothing counts against it yet.';
  const allowed = allowedText(row);
  const { word, tone } = standingWords(standing);
  return (
    <>
      <td className="pb-col-text">
        {limitWords(row)}
        {allowed === null ? null : <span className="pb-cell-sub">{allowed}</span>}
        <span className="pb-cell-sub">
          <SaysSo limit={row} />
        </span>
        {note === null ? null : <span className="pb-cell-sub">{note}</span>}
      </td>
      <td>
        <Badge tone={tone}>{word}</Badge>
        {standing === null ? <span className="pb-cell-sub">{why}</span> : null}
      </td>
      <LargestCell row={row} />
      {line === undefined ? (
        <ReasonCell why={why} />
      ) : (
        <ReasonCell text={countsText(line, currency)} why={why} sub={shareText(line, limit)} />
      )}
      <ReasonCell text={inMillions(roomOf(row), currency)} why={why} />
    </>
  );
}

/** One row a limit, at the line that is fullest; the others open under it. */
function LimitsTable({
  rows,
  label,
  file,
  ofAll = false,
  onSaid,
}: {
  rows: readonly LimitRow[];
  label: string;
  file: TableFile;
  /** Several have a limit here, and each row says whose it is. */
  ofAll?: boolean;
  /** Where a limit is put right here, what came of it. */
  onSaid?: Said | undefined;
}): ReactNode {
  const mayEnter = useMayEnter('limit') && onSaid !== undefined;
  return (
    <TableWrap label={label} file={file}>
      <table className="pb-table" aria-label={label}>
        <thead>
          <tr>
            {ofAll ? <th>Vehicle or client</th> : null}
            <th>Limit</th>
            <th>Standing</th>
            <th>Largest</th>
            <th className="num">Counts</th>
            <th className="num">Room left</th>
            {mayEnter ? (
              <th>
                <span className="pb-visually-hidden">Change it</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              {ofAll ? <td>{linked(row.holder.name, holderPath(row.holder))}</td> : null}
              <LimitCells row={row} />
              {mayEnter ? (
                <td>
                  <EditLimit limit={row} onSaid={onSaid} />
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

function EditLimit({ limit, onSaid }: { limit: LimitOnRecord; onSaid: Said }): ReactNode {
  return (
    <EditRecordButton
      kind="limit"
      id={limit.id}
      name={limit.holder.name}
      label={`Edit: ${limitWords(limit)}, since ${formatDate(limit.asOf)}`}
      quiet
      onSaid={onSaid}
    />
  );
}

/** What the limits cannot be told of, each with the records to put right. */
function Notes({ rows }: { rows: readonly LimitRow[] }): ReactNode {
  return notesOf(rows).map((note) => (
    <Notice key={note.key} tone="watch">
      {note.before}
      <Named of={note.of} />
      {note.after}
    </Notice>
  ));
}

/* ---- On the page of a vehicle or a client ---- */

function Standings({
  list,
  holder,
  onSaid,
}: {
  list: LimitList;
  holder: Holder;
  onSaid: Said;
}): ReactNode {
  const { items, ended, later, asOf } = list;
  const aside = standsAside(ended, later);
  const isVehicle = holder.kind === 'vehicle';
  if (items.length === 0 && aside.length === 0)
    return (
      <EmptyLine
        title={`No limit is on record for this ${holder.kind}`}
        detail={`Set what its ${isVehicle ? 'partnership agreement' : 'agreement or side letter'} says, such as at most 15% of commitments in one company, and it stands here beside what ${isVehicle ? 'the vehicle holds' : 'is held for it'}.`}
      />
    );
  return (
    <>
      {items.length === 0 ? null : (
        <LimitsTable
          rows={items}
          label="Limits"
          file={tableFile(isVehicle ? 'vehicle.limits' : 'client.limits', LIMITS, items, { asOf })}
          onSaid={onSaid}
        />
      )}
      <Notes rows={items} />
      {aside.length === 0 ? null : (
        <ul className="pb-item-list pb-left-parts" aria-label="Limits not in force">
          {aside.map(({ limit, words }) => (
            <li key={limit.id}>
              <span className="pb-left-part">
                {words}
                <span className="pb-cell-sub">
                  <Written limit={limit} />
                </span>
              </span>
              <EditLimit limit={limit} onSaid={onSaid} />
            </li>
          ))}
        </ul>
      )}
      {items.length === 0 ? null : (
        <p className="pb-meta pb-left-note">
          {isVehicle
            ? COUNTS
            : `${COUNTS} Of what a vehicle holds, the share of this client counts, and all of what is held for it alone.`}{' '}
          {RESTS_ON}
        </p>
      )}
    </>
  );
}

/** Each limit of this vehicle or this client, what counts against it and the room it leaves. */
export function ExposureLimits({ holder, onSaid }: { holder: Holder; onSaid: Said }): ReactNode {
  const { kind, id, name } = holder;
  const readsAll = useReadsEveryClient();
  const reads = kind === 'client' || readsAll;
  const q = useQuery({
    ...limitsQuery(kind === 'vehicle' ? { vehicleId: id } : { clientId: id }),
    enabled: reads,
  });
  if (!reads) return null;
  return (
    <Card testId={`${kind}-limits`}>
      <SectionHeader
        actions={
          <RecordButton
            kind="limit"
            label="Set a limit"
            title="Set a limit"
            fixed={
              kind === 'vehicle' ? { vehicle: name, client: null } : { client: name, vehicle: null }
            }
            about={name}
            onSaid={onSaid}
          />
        }
      >
        Limits
      </SectionHeader>
      {q.isPending ? (
        <RowsSkeleton rows={3} />
      ) : q.isError ? (
        <UnavailableState inline error={q.error} subject="The limits" />
      ) : (
        <Standings list={q.data} holder={holder} onSaid={onSaid} />
      )}
    </Card>
  );
}

/* ---- On the watchlist ---- */

function ToWatch({ list }: { list: LimitList }): ReactNode {
  const { items, nearAt, asOf } = list;
  const pressing = items.filter(({ standing }) => standing !== 'within');
  const near = `Near is from ${limitShare(nearAt)} of what a limit allows`;
  if (pressing.length === 0)
    return (
      <EmptyLine
        title={
          items.length === 1
            ? 'The one limit on record is neither near nor over'
            : `None of the ${String(items.length)} limits on record is near or over`
        }
        detail={`${near}.`}
      />
    );
  return (
    <>
      <LimitsTable
        rows={pressing}
        label="Limits near or over"
        file={tableFile('limits', LIMITS_OF_ALL, pressing, { asOf })}
        ofAll
      />
      <p className="pb-meta pb-left-note">
        {near}. {RESTS_ON} Open a vehicle or a client for what is missing.
      </p>
    </>
  );
}

/**
 * The limits that are near or over, and those of which nothing can be said yet, whoever has them.
 * With none on record it says so to those who read every client; nobody else is told of limits
 * they could not see.
 */
export function LimitsToWatch(): ReactNode {
  const readsAll = useReadsEveryClient();
  const q = useQuery(limitsQuery());
  const count = q.data?.items.length ?? 0;
  if (count === 0 && !readsAll) return null;
  const pressing = q.data?.items.filter(({ standing }) => standing !== 'within').length ?? 0;
  return (
    <Card testId="watchlist-limits">
      <SectionHeader
        aside={count === 0 ? undefined : `${String(pressing)} of ${plural(count, 'limit')}`}
      >
        Limits near or over
      </SectionHeader>
      {q.isPending ? (
        <RowsSkeleton rows={2} />
      ) : q.isError ? (
        <UnavailableState inline error={q.error} subject="The limits" />
      ) : count === 0 ? (
        <EmptyLine
          title="No limit is on record"
          detail="Set one on the page of a vehicle or of a client, such as at most 15% of commitments in one company, and it stands here once it is near or over."
        />
      ) : (
        <ToWatch list={q.data} />
      )}
    </Card>
  );
}
