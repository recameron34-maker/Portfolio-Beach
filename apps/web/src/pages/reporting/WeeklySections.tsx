import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { WeeklyIssueDetail, WeeklyReport } from '@pb/contracts';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Badge,
  Card,
  EmptyLine,
  NumCell,
  ReasonCell,
  SectionHeader,
  Subhead,
} from '../../components/ui.js';
import {
  formatDate,
  formatMoic,
  formatMoneyM,
  formatMoneyMIn,
  irrDisplay,
  labelOf,
  MISSING,
  plural,
} from '../../lib/format.js';
import { keptIn, unconverted } from '../../lib/currency-words.js';
import { irrFlagHint } from '../../lib/labels.js';
import { humanizeState } from '../../lib/states.js';
import { inOneCurrency, irrValue, tableFile } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import {
  noIrrReason,
  notCalculable,
  PAYMENTS_MISSING,
  RECEIVED_NOT_ON_RECORD,
} from '../../lib/value-words.js';
import { allLines, openMultiple, openSum } from './weekly-open.js';

/*
 * The weekly report's pipeline section and its schedule of investments (decision 0031, As built:
 * S38), for the live page and an issue alike. Every figure is the report's own: the page lays
 * them out and adds nothing up. An issue made before the two sections holds neither, and the
 * issue's record says so (Reporting.tsx).
 */

type ShownReport = WeeklyReport | WeeklyIssueDetail['report'];
type Pipeline = NonNullable<ShownReport['pipeline']>;
type Stage = Pipeline['stages'][number];
type LiveDeal = Pipeline['opportunities'][number];
type Move = Pipeline['moves'][number];
type Vehicle = NonNullable<ShownReport['schedule']>[number];
type Line = Vehicle['lines'][number];

/** A stage's recorded targets, one total a currency on its own line: two currencies are never added. */
function StageTotals({ stage }: { stage: Stage }): ReactNode {
  if (stage.totals.length === 0)
    return (
      <ReasonCell
        why={
          stage.count === 0
            ? 'No deal in this stage'
            : 'No deal in this stage has a target recorded'
        }
      />
    );
  return (
    <td className="num">
      {stage.totals.map((t) => (
        <span key={t.currency} className="pb-pipeline-total">
          {formatMoneyMIn(t.total, t.currency)}
        </span>
      ))}
    </td>
  );
}

/** Days in stage; past the stage's guide (as the report read it) a watch dot, the guide in its title. */
function DaysCell({ deal }: { deal: LiveDeal }): ReactNode {
  const days = String(deal.daysInStage);
  if (!deal.aging) return <NumCell>{days}</NumCell>;
  const hint = `Over the ${deal.agingDays}-day guide for ${humanizeState(deal.stage)}`;
  return (
    <td className="num" title={hint}>
      <Badge tone="watch">{days}</Badge>
      <span className="pb-visually-hidden"> {hint}</span>
    </td>
  );
}

function DealName({ id, name }: { id: string; name: string }): ReactNode {
  return (
    <th scope="row" className="pb-nowrap">
      <Link to="/pipeline/$id" params={{ id }}>
        {name}
      </Link>
    </th>
  );
}

const PASS_REASON_MISSING = 'Pass reason not on record';

/** A close carries no pass reason; a pass with none on record says so. */
function PassReason({ move }: { move: Move }): ReactNode {
  if (move.toStage !== 'Passed') return <td />;
  if (move.passReason !== null) return <td className="pb-col-text">{move.passReason}</td>;
  return (
    <td className="is-missing" title={PASS_REASON_MISSING}>
      {MISSING}
      <span className="pb-visually-hidden"> {PASS_REASON_MISSING}</span>
    </td>
  );
}

function movedWords(move: Move): string {
  const to = humanizeState(move.toStage);
  return move.fromStage === null
    ? `Recorded as ${to}`
    : `${humanizeState(move.fromStage)} to ${to}`;
}

/** Every total of a stage: a figure where there is one currency, and else each beside its own. */
const stageTotal = ({ totals }: Stage): string | null =>
  totals.length > 1
    ? totals.map((t) => `${t.currency} ${t.total}`).join('; ')
    : (totals[0]?.total ?? null);
const STAGES: readonly FileColumn<Stage>[] = [
  ['Stage', 'text', (s) => humanizeState(s.stage)],
  ['Deals', 'count', (s) => s.count],
  ['Total target', 'money', stageTotal],
  ['Currency', 'text', (s) => s.totals.map((t) => t.currency).join('; ')],
  ['Deals without a target', 'count', (s) => s.unrecorded],
];
const LIVE_DEALS: readonly FileColumn<LiveDeal>[] = [
  ['Deal', 'text', (d) => d.name],
  ['Company', 'text', (d) => d.companyName],
  ['Sponsor', 'text', (d) => d.sponsorName],
  ['Deal type', 'text', (d) => d.dealTypeLabel],
  ['Stage', 'text', (d) => humanizeState(d.stage)],
  ['Target', 'money', (d) => d.targetCommitment],
  ['Currency', 'text', (d) => d.currency],
  ['Days in stage', 'count', (d) => d.daysInStage],
];
const MOVES: readonly FileColumn<Move>[] = [
  ['Deal', 'text', (m) => m.name],
  ['Company', 'text', (m) => m.companyName],
  ['Sponsor', 'text', (m) => m.sponsorName],
  ['Moved', 'text', movedWords],
  ['Date', 'day', (m) => m.movedOn],
  ['Pass reason', 'text', (m) => (m.toStage === 'Passed' ? m.passReason : null)],
];
/** A row of the schedule's file: a position, or the total. What a vehicle comes to is the file by vehicle. */
interface ScheduleRow extends Pick<Line, 'invested' | 'distributions' | 'nav' | 'grossMoic'> {
  what: string;
  /** Null in the total. */
  of: (Line & { vehicle: string }) | null;
  grossIrr: string | null;
}
const SCHEDULE = inOneCurrency<ScheduleRow>(
  [
    ['Position', 'text', (r) => r.what],
    ['Vehicle', 'text', (r) => r.of?.vehicle],
    ['Invested', 'money', (r) => r.invested],
    ['Distributions', 'money', (r) => r.distributions],
    ['NAV', 'money', (r) => r.nav],
    ['Gross MOIC', 'multiple', (r) => r.grossMoic],
    ['Gross IRR', 'percent', (r) => r.grossIrr],
  ],
  (r) => r.of,
);
const scheduleRows = (report: ShownReport): ScheduleRow[] => [
  ...(report.schedule ?? []).flatMap((v) =>
    v.lines.map((line) => ({
      ...line,
      what: `${line.investmentNumber} ${line.companyName}`,
      of: { ...line, vehicle: v.vehicleName },
      grossIrr: irrValue(line),
    })),
  ),
  { ...report.summary, what: 'Total', of: null, grossIrr: irrValue(report.summary) },
];

function StageTable({ pipeline, asOf }: { pipeline: Pipeline; asOf: string }): ReactNode {
  return (
    <TableWrap
      label="Pipeline by stage"
      file={tableFile('weekly.stages', STAGES, pipeline.stages, { asOf })}
    >
      <table className="pb-table pb-table-short" aria-label="Pipeline by stage">
        <thead>
          <tr>
            <th>Stage</th>
            <th className="num">Deals</th>
            <th className="num">Total target</th>
            <th className="num">Deals without a target</th>
          </tr>
        </thead>
        <tbody>
          {pipeline.stages.map((s) => (
            <tr key={s.stage}>
              <th scope="row" className="pb-nowrap">
                {humanizeState(s.stage)}
              </th>
              <NumCell>{String(s.count)}</NumCell>
              <StageTotals stage={s} />
              <NumCell>{String(s.unrecorded)}</NumCell>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

function LiveDeals({ deals, asOf }: { deals: readonly LiveDeal[]; asOf: string }): ReactNode {
  return (
    <TableWrap label="Live deals" file={tableFile('weekly.deals', LIVE_DEALS, deals, { asOf })}>
      <table className="pb-table" aria-label="Live deals">
        <thead>
          <tr>
            <th>Deal</th>
            <th>Company</th>
            <th>Sponsor</th>
            <th>Deal type</th>
            <th>Stage</th>
            <th className="num">Target</th>
            <th className="num">Days in stage</th>
          </tr>
        </thead>
        <tbody>
          {deals.map((d) => (
            <tr key={d.opportunityId}>
              <DealName id={d.opportunityId} name={d.name} />
              <td className="pb-col-text">{d.companyName}</td>
              <td className="pb-col-text">{d.sponsorName}</td>
              <td className="pb-col-text">{d.dealTypeLabel}</td>
              <td className="pb-nowrap">{humanizeState(d.stage)}</td>
              {d.targetCommitment === null ? (
                <ReasonCell why="Target not recorded" />
              ) : (
                <NumCell>{formatMoneyMIn(d.targetCommitment, d.currency)}</NumCell>
              )}
              <DaysCell deal={d} />
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

function Moves({ moves, asOf }: { moves: readonly Move[]; asOf: string }): ReactNode {
  return (
    <TableWrap label="Closed or passed" file={tableFile('weekly.moves', MOVES, moves, { asOf })}>
      <table className="pb-table" aria-label="Closed or passed">
        <thead>
          <tr>
            <th>Deal</th>
            <th>Company</th>
            <th>Sponsor</th>
            <th>Moved</th>
            <th>Date</th>
            <th>Pass reason</th>
          </tr>
        </thead>
        <tbody>
          {moves.map((m) => (
            <tr key={m.opportunityId}>
              <DealName id={m.opportunityId} name={m.name} />
              <td className="pb-col-text">{m.companyName}</td>
              <td className="pb-col-text">{m.sponsorName}</td>
              <td className="pb-nowrap">{movedWords(m)}</td>
              <td className="pb-nowrap">{formatDate(m.movedOn)}</td>
              <PassReason move={m} />
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/**
 * The pipeline as the report's reader could see it on the as-of date (an issue's, as its issuer
 * could): the deals in each live stage, every live deal on a line, then the deals closed or
 * passed in the report's window. A role that does not read the pipeline is told so in one line
 * (SEC-5.4).
 */
export function PipelineSection({ report }: { report: ShownReport }): ReactNode {
  const pipeline = report.pipeline;
  if (pipeline === undefined) return null;
  if (pipeline === null)
    return (
      <Card testId="weekly-pipeline">
        <SectionHeader>Pipeline</SectionHeader>
        <EmptyLine title="The pipeline: not visible to your role" testId="pipeline-not-visible" />
      </Card>
    );
  const first = pipeline.stages[0]?.stage;
  const last = pipeline.stages.at(-1)?.stage;
  const live =
    first === undefined || last === undefined
      ? 'a live stage'
      : `a stage from ${humanizeState(first)} to ${humanizeState(last)}`;
  const days = plural(pipeline.activityDays, 'day');
  return (
    <Card testId="weekly-pipeline">
      <SectionHeader aside="Each deal in the stage it was in on the as-of date">
        Pipeline
      </SectionHeader>
      {pipeline.opportunities.length === 0 ? (
        <EmptyLine
          title="No live deals"
          detail={`No deal was in ${live} on ${formatDate(report.asOf)}.`}
          testId="pipeline-live-empty"
        />
      ) : (
        <>
          <Subhead>By stage</Subhead>
          <StageTable pipeline={pipeline} asOf={report.asOf} />
          <Subhead>Live deals</Subhead>
          <LiveDeals deals={pipeline.opportunities} asOf={report.asOf} />
        </>
      )}
      <Subhead>{`Closed or passed in the ${days} to the as-of date`}</Subhead>
      {pipeline.moves.length === 0 ? (
        <EmptyLine
          title="Nothing closed or passed"
          detail={`No deal moved to Closed or Passed in the ${days} to ${formatDate(report.asOf)}.`}
          testId="pipeline-moves-empty"
        />
      ) : (
        <Moves moves={pipeline.moves} asOf={report.asOf} />
      )}
    </Card>
  );
}

const NO_CONTRIBUTION = 'No contribution recorded on or before the as-of date';
const NO_PAID_IN = 'No figure for what was paid in';
const NO_VALUATION = 'No Locked valuation on or before the as-of date';

/** Why invested and distributions are empty: a payment that is not on record, or none at all. */
function noPayments(line: Line): string {
  if (line.irrFlag === 'payments_missing') return PAYMENTS_MISSING;
  // The flag names a missing valuation first, so of such a line it does not say which it is.
  return line.irrFlag === 'no_valuation' ? NO_PAID_IN : NO_CONTRIBUTION;
}

/**
 * Why a held position's figure is missing, said only where the calculation proves it: no
 * contribution, or a payment that is not on record, leaves invested and distributions empty, a
 * cost with nothing said of what came back leaves the distributions empty, no Locked mark leaves
 * the NAV empty, and any of them leaves the MOIC uncalculable.
 */
function LineCells({ line }: { line: Line }): ReactNode {
  // A figure that is known in the currency the position is kept in waits for an exchange rate.
  const waits = unconverted(line.converted, 'paid_in');
  const paid = waits ?? noPayments(line);
  const received = unconverted(line.converted, 'received') ?? RECEIVED_NOT_ON_RECORD;
  const value = unconverted(line.converted, 'value') ?? NO_VALUATION;
  const input =
    line.invested === null
      ? paid
      : line.distributions === null
        ? received
        : line.nav === null
          ? value
          : undefined;
  return (
    <>
      <ReasonCell
        text={formatMoneyM(line.invested)}
        why={line.invested === null ? paid : undefined}
      />
      <ReasonCell
        text={formatMoneyM(line.distributions)}
        why={
          line.invested !== null
            ? received
            : paid === PAYMENTS_MISSING || waits !== undefined
              ? paid
              : notCalculable(paid)
        }
      />
      <ReasonCell text={formatMoneyM(line.nav)} why={line.nav === null ? value : undefined} />
      <ReasonCell
        text={formatMoic(line.grossMoic)}
        why={input === undefined ? undefined : notCalculable(input)}
      />
      <ReasonCell text={irrDisplay(line)} why={noIrrReason(line)} />
    </>
  );
}

/** The report works out a gross IRR per position and for the whole portfolio, never per vehicle. */
const NO_VEHICLE_IRR = 'Not worked out per vehicle';

/** Of a vehicle the report lists no sums for. */
const NO_SUMS = { invested: null, distributions: null, nav: null, grossMoic: null };

/** The report's own sums over some positions, each open one with how many of them leave it so. */
export function SumCells({
  sums,
  lines,
}: {
  sums: Pick<Line, 'invested' | 'distributions' | 'nav' | 'grossMoic'>;
  lines: readonly Line[];
}): ReactNode {
  return (
    <>
      <ReasonCell text={formatMoneyM(sums.invested)} why={openSum(lines, 'invested')} />
      <ReasonCell text={formatMoneyM(sums.distributions)} why={openSum(lines, 'distributions')} />
      <ReasonCell text={formatMoneyM(sums.nav)} why={openSum(lines, 'nav')} />
      <ReasonCell text={formatMoic(sums.grossMoic)} why={openMultiple(lines, sums)} />
    </>
  );
}

/** A vehicle's rows: its heading row with the report's own figures for it, then its positions. */
function VehicleRows({
  vehicle,
  row,
}: {
  vehicle: Vehicle;
  row: ShownReport['byVehicle'][number] | undefined;
}): ReactNode {
  return (
    <tbody>
      <tr className="pb-group-row">
        <th scope="rowgroup" className="pb-col-text">
          {vehicle.vehicleName}
          {row === undefined ? null : (
            <span className="pb-cell-sub">{labelOf(row.vehicleType)}</span>
          )}
        </th>
        <SumCells sums={row ?? NO_SUMS} lines={vehicle.lines} />
        <ReasonCell why={NO_VEHICLE_IRR} />
      </tr>
      {vehicle.lines.map((line) => (
        <tr key={line.investmentId}>
          <th scope="row" className="pb-col-text">
            {/* The number and the name are one link: a link beside plain text in the same cell
                would stand apart by colour alone (axe, link-in-text-block). */}
            <Link to="/portfolio/$id" params={{ id: line.investmentId }}>
              {line.investmentNumber} {line.companyName}
            </Link>
            {line.converted === undefined ? null : (
              <span className="pb-cell-sub">{keptIn(line.converted)}</span>
            )}
          </th>
          <LineCells line={line} />
        </tr>
      ))}
    </tbody>
  );
}

/**
 * Every position held on the as-of date under its vehicle, in the report's vehicle order and by
 * number within each; the vehicle's row and the total are the report's own figures.
 */
export function ScheduleSection({ report }: { report: ShownReport }): ReactNode {
  const schedule = report.schedule;
  if (schedule === undefined) return null;
  const s = report.summary;
  return (
    <Card testId="weekly-schedule">
      <SectionHeader aside="Each position held on the as-of date, under its vehicle">
        Schedule of investments
      </SectionHeader>
      {schedule.length === 0 ? (
        <EmptyLine
          title="No positions held"
          detail={`No position was held on ${formatDate(report.asOf)}.`}
          testId="schedule-empty"
        />
      ) : (
        <TableWrap
          label="Schedule of investments"
          file={tableFile('weekly.schedule', SCHEDULE, scheduleRows(report), {
            asOf: report.asOf,
          })}
        >
          <table className="pb-table pb-schedule-table" aria-label="Schedule of investments">
            <thead>
              <tr>
                <th>Position</th>
                <th className="num">Invested</th>
                <th className="num">Distributions</th>
                <th className="num">NAV</th>
                <th className="num">Gross MOIC</th>
                <th className="num">Gross IRR</th>
              </tr>
            </thead>
            {schedule.map((v) => (
              <VehicleRows
                key={v.vehicleId}
                vehicle={v}
                row={report.byVehicle.find((b) => b.vehicleId === v.vehicleId)}
              />
            ))}
            <tfoot>
              <tr>
                <th scope="row">Total</th>
                <SumCells sums={s} lines={allLines(schedule)} />
                <ReasonCell text={irrDisplay(s)} why={irrFlagHint(s.irrFlag)} />
              </tr>
            </tfoot>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}
