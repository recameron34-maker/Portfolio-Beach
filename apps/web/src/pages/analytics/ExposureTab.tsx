import type { ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Dropdown, Label, Option } from '@fluentui/react-components';
import type { AnalyticsSummary, ExposureBucket } from '@pb/contracts';
import { analyticsQuery } from '../../app/queries.js';
import { KeepView, KeptViews } from '../../components/KeptViews.js';
import { HorizontalBars, SharedScale, StackedBars } from '../../components/charts/index.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Card,
  EmptyState,
  Field,
  PageContext,
  PageSkeleton,
  ReasonCell,
  SectionHeader,
} from '../../components/ui.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { POSITIONS } from '../book/nothing-on-record.js';
import { inBookCurrency } from '../../lib/currency-words.js';
import { formatDate, formatMoneyM, formatPct, plural } from '../../lib/format.js';
import { useListAddress } from '../../lib/list-address.js';
import { useNarrowScreen } from '../../lib/media.js';
import { tableFile } from '../../lib/table-file.js';
import {
  leftOutNote,
  NAV_BASIS,
  NO_LOCKED_VALUATION,
  NO_CONTRIBUTION,
  PAYMENTS_MISSING,
  salesInNav,
} from '../../lib/value-words.js';
import { bucketColumns } from './analytics-files.js';
import { bucketHeading, DIMENSION_LABELS, dimensionsOf } from './constants.js';
import type { DimensionKey } from './constants.js';
import { bucketBars, largestByNav, vehicleDealTypeStack } from './helpers.js';

/** Beside a sum over some of a bucket's positions: how many. Nothing beside one over them all. */
const sumOver = (count: number, without: number): string | undefined =>
  without === 0 ? undefined : `${count - without} of ${plural(count, 'position')}`;

/** Under a sum that nothing went into, every amount of the bucket being in another currency. */
const NO_RATE = 'No exchange rate on record for these amounts';

function BucketTable({
  buckets,
  cut,
  asOf,
}: {
  buckets: ExposureBucket[];
  cut: DimensionKey;
  asOf: string;
}): ReactNode {
  const label = DIMENSION_LABELS[cut];
  const heading = bucketHeading(cut);
  const title = `Exposure by ${label.toLowerCase()}`;
  return (
    <TableWrap
      label={title}
      file={tableFile('exposure', bucketColumns(heading), buckets, {
        title,
        filters: { by: cut },
        narrowed: [['Grouped by', label]],
        asOf,
      })}
    >
      <table className="pb-table" aria-label={title}>
        <thead>
          <tr>
            <th>{heading}</th>
            <th className="num">Positions</th>
            <th className="num">Invested</th>
            <th className="num">NAV</th>
            <th className="num">Share of NAV</th>
          </tr>
        </thead>
        <tbody>
          {buckets.map((b) => {
            const { withoutRate: unvalued = 0, investedWithoutRate: unpaid = 0 } = b;
            const noRate = (n: number): string | undefined => (n > 0 ? NO_RATE : undefined);
            const noValue = b.withoutValue > 0 ? NO_LOCKED_VALUATION : noRate(unvalued);
            return (
              <tr key={b.key}>
                <td>{b.label}</td>
                <td className="num">{b.count}</td>
                <ReasonCell
                  text={formatMoneyM(b.invested)}
                  why={
                    b.withoutPayments > 0 ? PAYMENTS_MISSING : (noRate(unpaid) ?? NO_CONTRIBUTION)
                  }
                  sub={sumOver(b.count, b.withoutPayments + unpaid)}
                />
                <ReasonCell
                  text={formatMoneyM(b.nav)}
                  why={noValue}
                  sub={sumOver(b.count, b.withoutValue + unvalued)}
                />
                <ReasonCell text={formatPct(b.navShare)} why={noValue} />
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableWrap>
  );
}

/** What the positions the bars leave out lack: a value, the exchange rate to add it at, or either. */
function leftOutFor(vehicles: readonly ExposureBucket[], excluded: number): string {
  const some = (of: 'withoutValue' | 'withoutRate'): boolean => vehicles.some((v) => v[of]);
  if (!some('withoutRate')) return 'Locked valuation';
  return some('withoutValue')
    ? 'Locked valuation or exchange rate'
    : `exchange rate for ${excluded === 1 ? 'its' : 'their'} value`;
}

/** NAV per vehicle split by deal type: the API sums and orders it, the card only draws it. */
function VehicleDealTypeCard({ summary }: { summary: AnalyticsSummary }): ReactNode {
  const breakdown = vehicleDealTypeStack(
    summary.exposures.vehicleByDealType,
    summary.exposures.dealType,
    summary.exposures.vehicle,
    summary.activeInvestments,
  );
  const first = breakdown.data[0];
  return (
    <Card>
      {/* The chart is all the section holds, so its title is the section's. */}
      <SectionHeader>NAV by vehicle and deal type</SectionHeader>
      {first === undefined ? (
        <EmptyState
          title="No Locked valuations"
          detail="The breakdown needs active positions with a Locked valuation."
        />
      ) : (
        <>
          <StackedBars
            title="NAV by vehicle and deal type"
            hideCaption
            data={breakdown.data}
            segmentNames={breakdown.segmentNames}
            kind="money"
            summary={`NAV by vehicle split by deal type across ${plural(breakdown.data.length, 'vehicle')} and ${plural(breakdown.segmentNames.length, 'deal type')}; the largest vehicle is ${first.label}.`}
            testId="exposure-vehicle-deal-type"
          />
          {breakdown.excluded > 0 ? (
            <p className="pb-meta">
              {breakdown.excluded} active{' '}
              {breakdown.excluded === 1 ? 'position has' : 'positions have'} no{' '}
              {leftOutFor(summary.exposures.vehicle, breakdown.excluded)} and{' '}
              {breakdown.excluded === 1 ? 'is' : 'are'} not included.
            </p>
          ) : null}
        </>
      )}
    </Card>
  );
}

/**
 * How the exposure is grouped: one choice of six, or of seven where more than one currency is held,
 * side by side from a laptop up; on a phone, where they would not fit on a line, the same choice
 * from a list.
 */
function GroupBy({
  dimension,
  choices,
  onChange,
}: {
  dimension: DimensionKey;
  choices: readonly DimensionKey[];
  onChange: (next: DimensionKey) => void;
}): ReactNode {
  const narrow = useNarrowScreen();
  if (narrow) {
    return (
      <Field>
        <Label htmlFor="exposure-dimension">Group by</Label>
        <Dropdown
          id="exposure-dimension"
          value={DIMENSION_LABELS[dimension]}
          selectedOptions={[dimension]}
          onOptionSelect={(_e, d) => {
            const chosen = choices.find((k) => k === d.optionValue);
            if (chosen !== undefined) onChange(chosen);
          }}
        >
          {choices.map((k) => (
            <Option key={k} value={k}>
              {DIMENSION_LABELS[k]}
            </Option>
          ))}
        </Dropdown>
      </Field>
    );
  }
  return (
    <span className="pb-analytics-group-by">
      <span className="pb-analytics-control-label" id="exposure-group-by">
        Group by
      </span>
      <span className="pb-segmented" role="group" aria-labelledby="exposure-group-by">
        {choices.map((k) => (
          <button key={k} type="button" aria-pressed={k === dimension} onClick={() => onChange(k)}>
            {DIMENSION_LABELS[k]}
          </button>
        ))}
      </span>
    </span>
  );
}

export function ExposureTab(): ReactNode {
  const [{ by: chosen = 'sector' }, narrowBy] = useListAddress('exposure');
  const analytics = useQuery({ ...analyticsQuery, placeholderData: keepPreviousData });
  if (analytics.isPending) return <PageSkeleton rows={6} />;
  if (analytics.isError) {
    return <UnavailableState error={analytics.error} subject="Portfolio analytics" />;
  }
  const summary = analytics.data;
  const choices = dimensionsOf(summary.exposures);
  // Another date may hold everything in one currency, and then there is no cut by it.
  const dimension = choices.includes(chosen) ? chosen : 'sector';
  const label = DIMENSION_LABELS[dimension];
  const buckets = summary.exposures[dimension] ?? [];
  const navBars = bucketBars(buckets, 'nav');
  const investedBars = bucketBars(buckets, 'invested');
  const sales = salesInNav(summary);
  const leftOut = leftOutNote(buckets);
  return (
    <>
      <PageContext
        heading="Exposure"
        items={[
          `As of ${formatDate(summary.asOf)}`,
          plural(summary.activeInvestments, 'active position'),
          NAV_BASIS,
          ...inBookCurrency(summary.exposures.currency !== undefined),
        ]}
        controls={
          <>
            <KeepView page="/analytics" />
            <GroupBy dimension={dimension} choices={choices} onChange={(by) => narrowBy({ by })} />
          </>
        }
        note={
          sales === null
            ? undefined
            : `NAV includes ${sales}. Positions and invested capital are of the active positions.`
        }
      />
      <KeptViews page="/analytics" />
      <Card>
        {buckets.length === 0 ? (
          <>
            <EmptyState
              title="No active positions"
              detail="Exposure is measured over active positions and their Locked valuations."
            />
            <AddFilesLine without={POSITIONS} />
          </>
        ) : (
          <>
            <div className="pb-two-col pb-analytics-pair">
              <SharedScale>
                <HorizontalBars
                  title={`NAV by ${label.toLowerCase()}`}
                  heading
                  data={navBars}
                  kind="money"
                  valueColumn="NAV"
                  summary={`NAV by ${label.toLowerCase()} across ${plural(navBars.length, 'bucket')}; ${largestByNav(buckets)}.`}
                  testId="exposure-nav"
                />
                <HorizontalBars
                  title={`Invested by ${label.toLowerCase()}`}
                  heading
                  subtitle="Contributions to date"
                  data={investedBars}
                  kind="money"
                  valueColumn="Invested"
                  summary={`Invested capital by ${label.toLowerCase()} across ${plural(investedBars.length, 'bucket')}.`}
                  testId="exposure-invested"
                />
              </SharedScale>
            </div>
            {leftOut !== null ? (
              <p className="pb-meta" data-testid="exposure-left-out">
                {leftOut}
              </p>
            ) : null}
            <BucketTable buckets={buckets} cut={dimension} asOf={summary.asOf} />
          </>
        )}
      </Card>
      <VehicleDealTypeCard summary={summary} />
    </>
  );
}
