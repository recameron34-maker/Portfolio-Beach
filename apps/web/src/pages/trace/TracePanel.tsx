import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import { ArrowLeft16Regular } from '@fluentui/react-icons';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { FigureTrace, TracedPosition } from '@pb/contracts';
import { mayCall } from '@pb/contracts';
import { previewMode } from '../../app/env.js';
import { traceQuery, meQuery } from '../../app/queries.js';
import { TablesOf } from '../../components/DownloadTable.js';
import { TableWrap } from '../../components/TableWrap.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import {
  EmptyLine,
  Notice,
  NumCell,
  ReasonCell,
  RowsSkeleton,
  Subhead,
} from '../../components/ui.js';
import { formatDate, irrDisplay, labelOf, MISSING, plural } from '../../lib/format.js';
import { irrFlagHint } from '../../lib/labels.js';
import { openReasons } from '../../lib/value-words.js';
import { SidePanel } from '../book/SidePanel.js';
import type { FigureOf } from '../../lib/left-open.js';
import {
  amountsOf,
  figureShown,
  FIGURE_NAMES,
  FORMULAS,
  howWorkedOut,
  inFull,
  lineName,
  lineNote,
  linesOf,
  linesTitle,
  nothingIn,
  ofTheSale,
  recordLines,
  saysWhere,
  soldOn,
  traceFile,
  wholeName,
  whyOpen,
} from './trace-words.js';
import type { LineOf, RecordLine } from './trace-words.js';
import './trace.css';

/** Positions a list shows before it is asked for all of them. */
const FIRST_POSITIONS = 40;

/**
 * What a figure is made of (decision 0041, D28): for a pool the positions and what each has in it,
 * for a multiple the figures it is worked out from, and for those of a position each payment, each
 * stated total and the value, every one with the row of the file, the page of the paper or the
 * notice it came from.
 */
export function TracePanel({
  way,
  onFollow,
  onBack,
  onClosed,
}: {
  /** The figures followed so far; the last one is shown. */
  way: readonly FigureOf[];
  onFollow: (next: FigureOf) => void;
  onBack: () => void;
  onClosed: () => void;
}): ReactNode {
  const asked = way[way.length - 1]!;
  const before = way[way.length - 2];
  const trace = useQuery(traceQuery(asked));
  const body = useRef<HTMLDivElement>(null);
  const [opened] = useState(way);
  useEffect(() => {
    // What was pressed is gone with the list it stood in: the reader goes on at the top of the next.
    if (way !== opened) body.current?.focus();
  }, [way, opened]);
  return (
    <SidePanel
      wide
      title={FIGURE_NAMES[asked.figure]}
      meta={trace.data === undefined ? undefined : <OfWhat trace={trace.data} way={way} />}
      head={
        before === undefined ? undefined : (
          <Button appearance="subtle" icon={<ArrowLeft16Regular />} onClick={onBack}>
            Back to {FIGURE_NAMES[before.figure]}
          </Button>
        )
      }
      onClosed={onClosed}
      // On the way back from a link nothing on the page opened it.
      onFocusLost={() => document.getElementById('main')?.focus()}
    >
      <div ref={body} tabIndex={-1} className="pb-trace" data-testid="figure-trace">
        {trace.isPending ? <RowsSkeleton rows={4} label="Loading what it is made of" /> : null}
        {trace.isError ? (
          <UnavailableState inline error={trace.error} subject="What the figure is made of" />
        ) : null}
        {trace.data === undefined ? null : <Traced trace={trace.data} onFollow={onFollow} />}
      </div>
    </SidePanel>
  );
}

/** Whose figure it is, and on which day. A position that was come to from a pool leads to its page. */
function OfWhat({ trace, way }: { trace: FigureTrace; way: readonly FigureOf[] }): ReactNode {
  const { of, asOf } = trace;
  const fromPool = way.some((one) => one.of !== 'position');
  return (
    <span className="pb-meta-list">
      {of.kind === 'position' ? (
        <>
          <span>
            {fromPool ? (
              <Link to="/portfolio/$id" params={{ id: of.position.id }}>
                {of.position.companyName}
              </Link>
            ) : (
              of.position.companyName
            )}
          </span>
          <span>{of.position.investmentNumber}</span>
        </>
      ) : (
        <span>{of.kind === 'vehicle' ? of.name : wholeName(of.positions, of.metrics.count)}</span>
      )}
      <span>{formatDate(asOf)}</span>
    </span>
  );
}

function Traced({
  trace,
  onFollow,
}: {
  trace: FigureTrace;
  onFollow: (next: FigureOf) => void;
}): ReactNode {
  const why = whyOpen(trace);
  const sale = ofTheSale(trace);
  const shown = figureShown(trace);
  const nothing = nothingIn(trace);
  const { of } = trace;
  const follow = (next: Omit<FigureOf, 'positions'>): void =>
    onFollow(of.kind === 'position' ? next : { ...next, positions: of.positions });
  const table = (
    <TraceTable trace={trace} onFollow={follow} write={inFull(amountsOf(trace))} shown={shown} />
  );
  return (
    <>
      <p className={shown === MISSING ? 'pb-stat-value is-missing' : 'pb-stat-value'}>{shown}</p>
      {why === undefined ? null : (
        <Notice testId="trace-open">
          {why}. {trace.value === null ? <Link to="/data/missing">See what is missing</Link> : null}
        </Notice>
      )}
      {sale === null ? null : <p className="pb-note">{sale}</p>}
      <p className="pb-note">{howWorkedOut(trace.figure)}</p>
      {trace.lines.length === 0 ? (
        <EmptyLine title={nothing ?? 'Nothing is on record for it yet.'} testId="trace-nothing" />
      ) : (
        <>
          <Subhead>{linesTitle(trace)}</Subhead>
          {of.kind === 'portfolio' ? (
            table
          ) : (
            <TablesOf
              id={of.kind === 'vehicle' ? of.id : of.position.id}
              name={
                of.kind === 'vehicle'
                  ? of.name
                  : `${of.position.investmentNumber} ${of.position.companyName}`
              }
            >
              {table}
            </TablesOf>
          )}
          {nothing === null ? null : <p className="pb-note">{nothing}</p>}
          <WhereFrom lines={recordLines(trace)} />
        </>
      )}
    </>
  );
}

interface Table {
  trace: FigureTrace;
  onFollow: (next: Omit<FigureOf, 'positions'>) => void;
  /** An amount, written as every other one of the list. */
  write: (amount: string | null) => string;
  /** The figure the lines come to, as it stands over them. */
  shown: string;
}

function TraceTable(table: Table): ReactNode {
  const { trace } = table;
  const [first] = trace.lines;
  if (first?.kind === 'figure') return <SumsTable {...table} lines={linesOf(trace, 'figure')} />;
  if (first?.kind === 'position')
    return <PartsTable {...table} lines={linesOf(trace, 'position')} />;
  if (first?.kind === 'return') return <ReturnsTable {...table} lines={linesOf(trace, 'return')} />;
  return <RecordsTable {...table} lines={recordLines(trace)} />;
}

/** The figure under its lines; while it is open the lines are only what there is of it. */
function Foot({
  trace: { figure, value },
  shown,
  over = 1,
  words = FIGURE_NAMES[figure],
}: Pick<Table, 'trace' | 'shown'> & {
  over?: number;
  words?: string | undefined;
}): ReactNode {
  if (value === null) return null;
  return (
    <tfoot>
      <tr>
        <th scope="row" colSpan={over}>
          {words}
        </th>
        <NumCell>{shown}</NumCell>
      </tr>
    </tfoot>
  );
}

/** A name in a list that opens what it stands for, in this panel. */
function Follow({ children, onClick }: { children: string; onClick: () => void }): ReactNode {
  return (
    <button type="button" className="pb-trace-follow" onClick={onClick}>
      {children}
    </button>
  );
}

/** The figures a multiple is worked out from. */
function SumsTable({
  trace,
  lines,
  onFollow,
  write,
  shown,
}: Table & { lines: LineOf<'figure'>[] }): ReactNode {
  const { of } = trace;
  const id = of.kind === 'portfolio' ? undefined : of.kind === 'vehicle' ? of.id : of.position.id;
  return (
    <TableWrap label={linesTitle(trace)} file={traceFile(trace)}>
      <table className="pb-table" aria-label={linesTitle(trace)}>
        <thead>
          <tr>
            <th>Figure</th>
            <th className="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {lines.map(({ figure, amount }) => (
            <tr key={figure}>
              <td>
                <Follow onClick={() => onFollow({ of: of.kind, id, figure })}>
                  {FIGURE_NAMES[figure]}
                </Follow>
              </td>
              <NumCell>{write(amount)}</NumCell>
            </tr>
          ))}
        </tbody>
        <Foot
          trace={trace}
          shown={shown}
          words={`${FIGURE_NAMES[trace.figure]}: ${FORMULAS[trace.figure] ?? ''}`}
        />
      </table>
    </TableWrap>
  );
}

/** What each position of a pool has in a sum, the first of them at once and all on demand. */
function PartsTable({
  trace,
  lines,
  onFollow,
  write,
  shown,
}: Table & { lines: LineOf<'position'>[] }): ReactNode {
  const { rows, more } = useFirst(lines);
  const { figure } = trace;
  return (
    <>
      <TableWrap label={linesTitle(trace)} file={traceFile(trace)}>
        <table className="pb-table" aria-label={linesTitle(trace)}>
          <thead>
            <tr>
              <th>Position</th>
              <th className="num">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ position, amount }) => (
              <tr key={position.id}>
                <PositionCell
                  trace={trace}
                  position={position}
                  onClick={() => onFollow({ of: 'position', id: position.id, figure })}
                />
                <ReasonCell
                  text={write(amount)}
                  why={openReasons({ ...position, irrFlag: null })[figure as 'nav']}
                />
              </tr>
            ))}
          </tbody>
          <Foot trace={trace} shown={shown} />
        </table>
      </TableWrap>
      {more}
    </>
  );
}

/** What each position of a pool puts into its return. */
function ReturnsTable({
  trace,
  lines,
  onFollow,
  write,
  shown,
}: Table & { lines: LineOf<'return'>[] }): ReactNode {
  const { rows, more } = useFirst(lines);
  return (
    <>
      <TableWrap label={linesTitle(trace)} file={traceFile(trace)}>
        <table className="pb-table" aria-label={linesTitle(trace)}>
          <thead>
            <tr>
              <th>Position</th>
              <th className="num">Paid in, with fees</th>
              <th className="num">Received</th>
              <th className="num">Value at the end</th>
              <th className="num">Gross IRR</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((line) => (
              <tr key={line.position.id}>
                <PositionCell
                  trace={trace}
                  position={line.position}
                  onClick={() =>
                    onFollow({ of: 'position', id: line.position.id, figure: 'grossIrr' })
                  }
                />
                <NumCell>{write(line.paid)}</NumCell>
                <NumCell>{write(line.received)}</NumCell>
                {line.end === null ? (
                  <NumCell>{MISSING}</NumCell>
                ) : (
                  <ReasonCell text={write(line.end.amount)} sub={formatDate(line.end.on)} />
                )}
                <ReasonCell text={irrDisplay(line)} why={irrFlagHint(line.irrFlag)} />
              </tr>
            ))}
          </tbody>
          <Foot trace={trace} shown={shown} over={4} words="All of these together" />
        </table>
      </TableWrap>
      {more}
    </>
  );
}

/** The first of many, and the button for the rest. */
function useFirst<T>(lines: readonly T[]): { rows: readonly T[]; more: ReactNode } {
  const [all, setAll] = useState(false);
  if (all || lines.length <= FIRST_POSITIONS) return { rows: lines, more: null };
  return {
    rows: lines.slice(0, FIRST_POSITIONS),
    more: (
      <p className="pb-note pb-actions">
        <span>
          {FIRST_POSITIONS} of {lines.length} positions are shown.
        </span>
        <button type="button" className="pb-btn-quiet" onClick={() => setAll(true)}>
          Show all {lines.length}
        </button>
      </p>
    ),
  };
}

function PositionCell({
  trace: { of },
  position,
  onClick,
}: {
  trace: FigureTrace;
  position: TracedPosition;
  onClick: () => void;
}): ReactNode {
  return (
    <td>
      <Follow onClick={onClick}>{position.companyName}</Follow>
      <span className="pb-cell-sub">
        <span>{of.kind === 'portfolio' ? position.vehicleName : position.investmentNumber}</span>
        {position.isActive ? null : <span>{soldOn(position)}</span>}
      </span>
    </td>
  );
}

/** Each payment, stated total and value of a position, by day, with where it came from. */
function RecordsTable({ trace, lines, write, shown }: Table & { lines: RecordLine[] }): ReactNode {
  const isReturn = trace.figure === 'grossIrr';
  return (
    <TableWrap label={linesTitle(trace)} file={traceFile(trace)}>
      <table className="pb-table" aria-label={linesTitle(trace)}>
        <thead>
          <tr>
            <th>What</th>
            <th>Day</th>
            <th className="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line, i) => (
            <tr key={i}>
              <td>
                <LineName line={line} trace={trace} />
                <Origin line={line} />
              </td>
              <td className="pb-nowrap">{formatDate(line.on)}</td>
              <NumCell>{write(line.amount)}</NumCell>
            </tr>
          ))}
        </tbody>
        <Foot
          trace={trace}
          shown={shown}
          over={2}
          words={isReturn ? 'The yearly rate that brings these to nothing' : undefined}
        />
      </table>
    </TableWrap>
  );
}

function LineName({ line, trace }: { line: RecordLine; trace: FigureTrace }): ReactNode {
  const me = useQuery(meQuery);
  const name = lineName(line, trace.figure);
  const opens = mayCall(me.data?.roles ?? [], 'GET', '/valuations/{id}');
  if (line.kind !== 'mark' || !opens) return name;
  return (
    <Link to="/valuations/$id" params={{ id: line.id }}>
      {name}
    </Link>
  );
}

/** Where a line came from, each part of it a link to where it is read. */
function Origin({ line }: { line: RecordLine }): ReactNode {
  const note = lineNote(line);
  const notice = line.kind === 'payment' ? line.notice : null;
  const source = line.kind === 'floor' ? null : <SourceLink line={line} />;
  const isSaid = line.kind !== 'floor' && line.source !== null;
  if (note === null && notice === null && !isSaid) return null;
  return (
    <span className="pb-cell-sub">
      {isSaid ? <span>{source}</span> : null}
      {notice === null ? null : (
        <Link to="/capital-activity/$id" params={{ id: notice.id }}>
          {labelOf(notice.noticeType)} due {formatDate(notice.dueDate)}
        </Link>
      )}
      {note === null ? null : <span>{note}</span>}
    </span>
  );
}

function SourceLink({
  line: { source, document, row },
}: {
  line: Exclude<RecordLine, { kind: 'floor' }>;
}): ReactNode {
  if (document !== undefined)
    return (
      <Link
        to="/documents/$id"
        params={{ id: document.id }}
        search={document.page === null ? {} : { page: document.page }}
      >
        {source}
      </Link>
    );
  if (row !== undefined)
    return (
      <Link to="/data/files/$id" params={{ id: row.fileId }} search={{ row: row.rowId }}>
        {source}
      </Link>
    );
  return source;
}

/** Said once under the list: that some of it names no source, or who is shown the file behind it. */
function WhereFrom({ lines }: { lines: readonly RecordLine[] }): ReactNode {
  const me = useQuery(meQuery);
  const without = lines.filter((line) => !saysWhere(line)).length;
  if (without === 0 || me.data === undefined) return null;
  if (previewMode)
    return (
      <p className="pb-note">
        The figures of this demo are made up and came from no file, so a line names one only where a
        notice was settled.
      </p>
    );
  if (!mayCall(me.data.roles, 'GET', '/book/files/{id}'))
    return (
      <p className="pb-note">
        The file and the row behind each line are shown to operations, the deal team, approvers and
        auditors.
      </p>
    );
  return (
    <p className="pb-note">
      {without === lines.length
        ? 'None of these names a file, a form or a document.'
        : `${plural(without, 'line')} ${without === 1 ? 'names' : 'name'} no file, form or document.`}
    </p>
  );
}
