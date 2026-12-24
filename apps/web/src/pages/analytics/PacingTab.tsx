import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { PacingExposureLine, PacingVehicle, PacingView } from '@pb/contracts';
import { pacingQuery } from '../../app/queries.js';
import { TablesOf } from '../../components/DownloadTable.js';
import { HorizontalBars } from '../../components/charts/index.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Badge,
  Card,
  EmptyState,
  NumCell,
  PageContext,
  PageSkeleton,
  SectionHeader,
} from '../../components/ui.js';
import type { Tone } from '../../components/ui.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { useMay, useMayEnter } from '../book/may.js';
import { RecordButton, RecordResult } from '../book/RecordButton.js';
import { noRateWords, rateUsedWords } from '../../lib/currency-words.js';
import {
  MISSING,
  formatDate,
  formatMoneyM,
  formatMoneyMIn,
  formatPct,
  joinList,
  lowerFirst,
  plural,
  withSign,
} from '../../lib/format.js';
import { tableFile } from '../../lib/table-file.js';
import { retryUnlessUnavailable } from '../../lib/unavailable.js';
import { leftOutNote, NAV_BASIS } from '../../lib/value-words.js';
import { useActionLog } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { planColumns, rangeColumns } from './analytics-files.js';
import type { PlanLine } from './analytics-files.js';

/*
 * Pacing and targets (docs/04 M17, docs/08 section 14, decision 0033): the commitments of each
 * vehicle by vintage beside its plan, and the shares of held NAV beside their target ranges.
 * Every figure, share and status is the API's; the page formats and words them, and works out
 * nothing. Actuals against a plan, never a forecast.
 */

/** A state in words: with a dot in its tone when it is a finding, plain when it only says why. */
interface Flag {
  text: string;
  tone: Tone | null;
}

type Dimension = PacingView['exposure']['dimensions'][number];
type PacingYear = PacingVehicle['years'][number];
type PlanFigures = Pick<PacingYear, 'planned' | 'difference' | 'reason'>;

const isZero = (figure: string): boolean => !/[1-9]/.test(figure);

/** Where the committed figure stands against the plan, read from the sign of the API's difference. */
function planFlag(figures: PlanFigures, vehicle: PacingVehicle): Flag {
  if (figures.reason === 'plan_in_another_currency')
    return { text: 'Plan in another currency', tone: null };
  if (figures.reason === 'no_plan')
    return {
      text: vehicle.hasPlan ? 'No plan for this year' : 'No plan for this vehicle',
      tone: null,
    };
  // A plan year that has not begun: the API answers no comparison for it (decision 0033).
  if (figures.reason === 'plan_year_ahead') return { text: 'Plan year ahead', tone: null };
  const difference = figures.difference ?? '0';
  if (isZero(difference))
    return figures.reason === 'zero_plan'
      ? { text: 'Nothing planned', tone: null }
      : { text: 'On plan', tone: 'good' };
  return difference.startsWith('-')
    ? { text: 'Under plan', tone: 'neutral' }
    : { text: 'Over plan', tone: 'watch' };
}

function rangeFlag(line: PacingExposureLine): Flag {
  switch (line.status) {
    case 'above':
      return { text: 'Above range', tone: 'watch' };
    case 'below':
      return { text: 'Below range', tone: 'watch' };
    case 'within':
      return { text: 'Within range', tone: 'good' };
    case null:
      break;
  }
  if (line.reason === 'no_range') return { text: 'No range set', tone: null };
  // The line over the table says what could change it.
  if (line.reason === 'unplaced') return { text: 'Not known', tone: null };
  return { text: line.reason === 'no_amount' ? 'No NAV on record' : 'No held NAV', tone: null };
}

function FlagCell({ flag }: { flag: Flag }): ReactNode {
  return (
    <td>
      <Badge tone={flag.tone ?? 'neutral'} plain={flag.tone === null}>
        {flag.text}
      </Badge>
    </td>
  );
}

/** A target range in words; a bound config leaves out is none, and no bound at all is the placeholder. */
function rangeText(line: PacingExposureLine): string {
  if (line.low !== null && line.high !== null)
    return `${formatPct(line.low)} to ${formatPct(line.high)}`;
  if (line.high !== null) return `Up to ${formatPct(line.high)}`;
  if (line.low !== null) return `At least ${formatPct(line.low)}`;
  return MISSING;
}

/** What the figures of a vehicle leave apart, and why a vehicle has nothing to compare. */
function vehicleNotes(vehicle: PacingVehicle): string[] {
  const notes: string[] = [];
  const money = (value: string): string => formatMoneyMIn(value, vehicle.currency);
  if (!vehicle.hasPlan)
    notes.push('No plan is set for this vehicle, so its commitments are shown alone.');
  else if (vehicle.total.reason === 'plan_in_another_currency')
    notes.push(
      'The plan of this vehicle is in another currency than the vehicle, so nothing is compared.',
    );
  else if (vehicle.total.plannedYears === 0)
    notes.push('No plan year has begun by this date, so there is no total yet.');
  else
    notes.push(
      `The total covers the ${plural(vehicle.total.plannedYears, 'plan year')} up to this date: a commitment in a year with no plan, and a plan year still ahead, are outside it.`,
    );
  const { noVintage, otherCurrency } = vehicle.apart;
  const { converted } = vehicle;
  if (converted !== undefined && converted.openAt.length > 0)
    notes.push(
      `Commitments in another currency are counted at ${joinList(converted.openAt.map(rateUsedWords))}.`,
    );
  if (noVintage.count > 0)
    notes.push(
      noVintage.count === 1
        ? `1 commitment of ${money(noVintage.amount)} is to a fund with no vintage on record and sits in no year.`
        : `${noVintage.count} commitments of ${money(noVintage.amount)} are to funds with no vintage on record and sit in no year.`,
    );
  if (otherCurrency.count > 0) {
    const why =
      converted?.ratesMissing === undefined
        ? ''
        : `: ${lowerFirst(noRateWords(converted.ratesMissing))}`;
    notes.push(
      otherCurrency.count === 1
        ? `1 commitment in another currency than the vehicle is not added${why}.`
        : `${otherCurrency.count} commitments in another currency than the vehicle are not added${why}.`,
    );
  }
  return notes;
}

const TO_DATE = 'Total to date';

function PlanRow({
  label,
  figures,
  vehicle,
}: {
  label: string;
  figures: Omit<PacingYear, 'year' | 'ahead' | 'committed'> & { committed: string | null };
  vehicle: PacingVehicle;
}): ReactNode {
  const money = (value: string | null): string => formatMoneyMIn(value, vehicle.currency);
  return (
    <tr>
      <th scope="row">{label}</th>
      <NumCell>{money(figures.committed)}</NumCell>
      <NumCell>{money(figures.planned)}</NumCell>
      <NumCell>{withSign(money(figures.difference))}</NumCell>
      <NumCell>{formatPct(figures.shareOfPlan)}</NumCell>
      <FlagCell flag={planFlag(figures, vehicle)} />
    </tr>
  );
}

/** The rows of a vehicle's table as a file has them: its years, and its total to date under them. */
const planLines = (vehicle: PacingVehicle): PlanLine[] =>
  [
    ...vehicle.years.map((year) => ({ label: String(year.year), figures: year })),
    ...(vehicle.total.plannedYears > 0 ? [{ label: TO_DATE, figures: vehicle.total }] : []),
  ].map((line) => ({ ...line, against: planFlag(line.figures, vehicle).text }));

/** Where the plan of a vehicle is kept, and the form of one year of it. */
function PlanActions({ vehicle, log }: { vehicle: PacingVehicle; log: ActionLog }): ReactNode {
  const mayEnter = useMayEnter('commitment_plan');
  const mayRead = useMay('read');
  if (!mayRead) return null;
  return (
    <div className="pb-pacing-actions">
      {vehicle.planOnRecord ? (
        <p className="pb-meta">
          This plan is on record.{' '}
          <Link to="/data/records/$kind" params={{ kind: 'commitment_plan' }}>
            {mayEnter ? 'Change it under Records' : 'See it under Records'}
          </Link>
        </p>
      ) : vehicle.hasPlan && mayEnter ? (
        <p className="pb-meta">
          This plan comes with the portal. The first year recorded here takes the place of all of
          it.
        </p>
      ) : null}
      <RecordButton
        kind="commitment_plan"
        label="Add a planned year"
        title="Add a planned year"
        fixed={{ vehicle: vehicle.vehicleName }}
        about={vehicle.vehicleName}
        onSaid={log.record}
      />
    </div>
  );
}

function VehicleCard({
  vehicle,
  asOf,
  log,
}: {
  vehicle: PacingVehicle;
  asOf: string;
  log: ActionLog;
}): ReactNode {
  const label = `Commitments by vintage against plan, ${vehicle.vehicleName}`;
  const notes = vehicleNotes(vehicle);
  const total = vehicle.total;
  // The amount is of the commitments that sit in a year, so they are the ones counted beside it.
  const { noVintage, otherCurrency } = vehicle.apart;
  const placed = vehicle.commitments - noVintage.count - otherCurrency.count;
  return (
    <Card testId="pacing-vehicle">
      <SectionHeader
        aside={
          placed === 0
            ? 'No commitment placed by fund vintage'
            : `${formatMoneyMIn(vehicle.committedAllYears, vehicle.currency)} in ${plural(placed, 'commitment')} by fund vintage`
        }
      >
        {vehicle.vehicleName}
      </SectionHeader>
      {vehicle.years.length === 0 ? (
        <EmptyState
          title="No commitment in a vintage year"
          detail="Nothing of this vehicle that you may read is placed in a year, and no plan year is set."
        />
      ) : (
        <TableWrap
          label={label}
          file={tableFile('vehicle.plan', planColumns(vehicle.currency), planLines(vehicle), {
            asOf,
          })}
        >
          <table className="pb-table pb-pacing-plan" aria-label={label}>
            <thead>
              <tr>
                <th>Vintage</th>
                <th className="num">Committed</th>
                <th className="num">Planned</th>
                <th className="num">Difference</th>
                <th className="num">Share of plan</th>
                <th>Against plan</th>
              </tr>
            </thead>
            <tbody>
              {vehicle.years.map((year) => (
                <PlanRow
                  key={year.year}
                  label={String(year.year)}
                  figures={year}
                  vehicle={vehicle}
                />
              ))}
            </tbody>
            {total.plannedYears > 0 ? (
              <tfoot>
                <PlanRow label={TO_DATE} figures={total} vehicle={vehicle} />
              </tfoot>
            ) : null}
          </table>
        </TableWrap>
      )}
      {notes.length > 0 ? <p className="pb-meta">{notes.join(' ')}</p> : null}
      <PlanActions vehicle={vehicle} log={log} />
    </Card>
  );
}

const DIMENSION_WORDS: Record<
  Dimension['dimension'],
  { title: string; one: string; many: string }
> = {
  sector: { title: 'Sector', one: 'sector', many: 'sectors' },
  geography: { title: 'Geography', one: 'geography', many: 'geographies' },
};

/** How many lines with a range sit outside it, and of how many it cannot be said, in words. */
function outsideLine(cut: Dimension): string {
  const { one, many } = DIMENSION_WORDS[cut.dimension];
  const known = cut.lines.filter((line) => line.status !== null).length;
  const open = cut.lines.filter((line) => line.reason === 'unplaced').length;
  const ranged = known + open;
  if (ranged === 0) return `No target range is set for any ${one}.`;
  const some = (n: number, where: string): string =>
    `${n} of ${ranged} ${ranged === 1 ? one : many} with a range ${n === 1 ? 'is' : 'are'} ${where} it.`;
  const outside = cut.outOfRange > 0 ? some(cut.outOfRange, 'outside') : null;
  if (open === 0) return outside ?? `Every ${one} with a range is inside it.`;
  const why = `${formatPct(cut.unplaced)} of held NAV is in positions with no ${one} on record. Add their ${one} to see where each stands.`;
  return known === 0
    ? `It is not known which ${many} are inside their range: ${why}`
    : `${outside ?? some(known, 'inside')} For ${open} of them it is not known: ${why}`;
}

function DimensionCard({ cut, asOf }: { cut: Dimension; asOf: string }): ReactNode {
  const words = DIMENSION_WORDS[cut.dimension];
  const label = `${words.title} against target ranges`;
  const bars = cut.lines.flatMap((line) =>
    line.share === null
      ? []
      : [
          {
            label: line.label,
            // Number is for the bar's length only; the figure shown is the API's share.
            value: Number(line.share),
            display: formatPct(line.share),
            emphasis: line.status === 'above' || line.status === 'below',
          },
        ],
  );
  const flagged = bars.filter((bar) => bar.emphasis).map((bar) => bar.label);
  const isOpen = cut.lines.some((line) => line.reason === 'unplaced');
  const hasRange = isOpen || cut.lines.some((line) => line.status !== null);
  const unmarked = isOpen
    ? 'No share is known to be outside its range'
    : hasRange
      ? 'Every share with a range is inside it'
      : 'No range is set to compare them with';
  return (
    <Card testId={`pacing-${cut.dimension}`}>
      <SectionHeader>{label}</SectionHeader>
      <p className="pb-meta" data-testid={`pacing-${cut.dimension}-outside`}>
        {outsideLine(cut)}
      </p>
      {bars.length > 0 ? (
        <HorizontalBars
          title={`Share of held NAV by ${words.one}`}
          subtitle={
            flagged.length > 0
              ? 'The marked bars are outside their target range; the table says which way'
              : unmarked
          }
          data={bars}
          kind="pct"
          valueColumn="Share of NAV"
          summary={`Share of held NAV by ${words.one} across ${plural(bars.length, 'bucket')}. ${outsideLine(cut)}${flagged.length > 0 ? ` Outside: ${flagged.join(', ')}.` : ''}`}
          testId={`pacing-${cut.dimension}-chart`}
        />
      ) : null}
      <TableWrap
        label={label}
        file={tableFile(
          'pacing.ranges',
          rangeColumns(words.title, (line) => rangeFlag(line).text),
          cut.lines,
          {
            title: label,
            filters: { by: cut.dimension },
            narrowed: [['Grouped by', words.title]],
            asOf,
          },
        )}
      >
        <table className="pb-table pb-pacing-ranges" aria-label={label}>
          <thead>
            <tr>
              <th>{words.title}</th>
              <th className="num">NAV</th>
              <th className="num">Share of NAV</th>
              <th className="num">Target range</th>
              <th>Against range</th>
            </tr>
          </thead>
          <tbody>
            {cut.lines.map((line) => (
              <tr key={line.key}>
                <th scope="row">{line.label}</th>
                <NumCell>{formatMoneyM(line.amount)}</NumCell>
                <NumCell>{formatPct(line.share)}</NumCell>
                <NumCell>{rangeText(line)}</NumCell>
                <FlagCell flag={rangeFlag(line)} />
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Card>
  );
}

export function PacingTab(): ReactNode {
  const log = useActionLog();
  const pacing = useQuery({
    ...pacingQuery,
    placeholderData: keepPreviousData,
    retry: retryUnlessUnavailable,
  });
  if (pacing.isPending) return <PageSkeleton rows={8} />;
  if (pacing.isError) {
    return <UnavailableState error={pacing.error} subject="Pacing and targets" />;
  }
  const view = pacing.data;
  const { exposure } = view;
  return (
    <>
      <PageContext
        heading="Pacing and targets"
        testId="pacing-context"
        items={[
          `As of ${formatDate(view.asOf)}`,
          plural(view.vehicles.length, 'vehicle'),
          `Held NAV ${formatMoneyM(exposure.heldNav)}`,
          NAV_BASIS,
        ]}
        note={[
          'Actuals against plan, not a forecast: what is committed and held on this date, beside the plan and the target ranges. Nothing here projects a call, a distribution or a NAV. Every figure counts only the commitments and positions you may read.',
          leftOutNote(
            [
              {
                withoutValue: exposure.withoutValue,
                withoutPayments: 0,
                withoutRate: exposure.withoutRate,
              },
            ],
            false,
          ),
        ]
          .filter((words) => words !== null)
          .join(' ')}
      />
      <RecordResult log={log} />
      {view.vehicles.length === 0 ? (
        <Card>
          <EmptyState
            title="No fund commitments to show"
            detail="No vehicle has a fund commitment you may read by this date, and no plan is set for one."
          />
          <AddFilesLine />
        </Card>
      ) : (
        view.vehicles.map((vehicle) => (
          <TablesOf key={vehicle.vehicleId} id={vehicle.vehicleId} name={vehicle.vehicleName}>
            <VehicleCard vehicle={vehicle} asOf={view.asOf} log={log} />
          </TablesOf>
        ))
      )}
      {exposure.heldNav === null || exposure.dimensions.length === 0 ? (
        <Card>
          <EmptyState
            title="No held NAV to take shares of"
            detail="A share needs an active position with a Locked valuation that you may read."
          />
        </Card>
      ) : (
        exposure.dimensions.map((cut) => (
          <DimensionCard key={cut.dimension} cut={cut} asOf={view.asOf} />
        ))
      )}
    </>
  );
}
