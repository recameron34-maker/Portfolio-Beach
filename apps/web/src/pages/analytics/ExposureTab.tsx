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
import { DIMENSION_KEYS, DIMENSION_LABELS, isDimensionKey } from './constants.js';
import type { DimensionKey } from './constants.js';
import { bucketBars, largestByNav, vehicleDealTypeStack } from './helpers.js';

/** Beside a sum over some of a bucket's positions: how many. Nothing beside one over them all. */
const sumOver = (count: number, without: number): string | undefined =>
  without === 0 ? undefined : `${count - without} of ${plural(count, 'position')}`;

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
  const title = `Exposure by ${label.toLowerCase()}`;
  return (
    <TableWrap
      label={title}
      file={tableFile('exposure', bucketColumns(label), buckets, {
        title,
        filters: { by: cut },
        narrowed: [['Grouped by', label]],
        asOf,
      })}
    >
      <table className="pb-table" aria-label={title}>
        <thead>
          <tr>
            <th>{label}</th>
            <th className="num">Positions</th>
            <th className="num">Invested</th>
            <th className="num">NAV</th>
            <th className="num">Share of NAV</th>
          </tr>
        </thead>
        <tbody>
          {buckets.map((b) => (
            <tr key={b.key}>
              <td>{b.label}</td>
              <td className="num">{b.count}</td>
              <ReasonCell
                text={formatMoneyM(b.invested)}
                why={b.withoutPayments > 0 ? PAYMENTS_MISSING : NO_CONTRIBUTION}
                sub={sumOver(b.count, b.withoutPayments)}
              />
              <ReasonCell
                text={formatMoneyM(b.nav)}
                why={b.withoutValue > 0 ? NO_LOCKED_VALUATION : undefined}
                sub={sumOver(b.count, b.withoutValue)}
              />
              <ReasonCell
                text={formatPct(b.navShare)}
                why={b.withoutValue > 0 ? NO_LOCKED_VALUATION : undefined}
              />
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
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
              {breakdown.excluded === 1 ? 'position has' : 'positions have'} no Locked valuation and{' '}
              {breakdown.excluded === 1 ? 'is' : 'are'} not included.
            </p>
          ) : null}
        </>
      )}
    </Card>
  );
}

/**
 * How the exposure is grouped: one choice of six, side by side from a laptop up; on a phone, where
 * six would not fit on a line, the same choice from a list.
 */
function GroupBy({
  dimension,
  onChange,
}: {
  dimension: DimensionKey;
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
            if (d.optionValue !== undefined && isDimensionKey(d.optionValue))
              onChange(d.optionValue);
          }}
        >
          {DIMENSION_KEYS.map((k) => (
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
        {DIMENSION_KEYS.map((k) => (
          <button key={k} type="button" aria-pressed={k === dimension} onClick={() => onChange(k)}>
            {DIMENSION_LABELS[k]}
          </button>
        ))}
      </span>
    </span>
  );
}

export function ExposureTab(): ReactNode {
  const [{ by: dimension = 'sector' }, narrowBy] = useListAddress('exposure');
  const analytics = useQuery({ ...analyticsQuery, placeholderData: keepPreviousData });
  if (analytics.isPending) return <PageSkeleton rows={6} />;
  if (analytics.isError) {
    return <UnavailableState error={analytics.error} subject="Portfolio analytics" />;
  }
  const summary = analytics.data;
  const label = DIMENSION_LABELS[dimension];
  const buckets = summary.exposures[dimension];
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
        ]}
        controls={
          <>
            <KeepView page="/analytics" />
            <GroupBy dimension={dimension} onChange={(by) => narrowBy({ by })} />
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
                  data={navBars}
                  kind="money"
                  valueColumn="NAV"
                  summary={`NAV by ${label.toLowerCase()} across ${plural(navBars.length, 'bucket')}; ${largestByNav(buckets)}.`}
                  testId="exposure-nav"
                />
                <HorizontalBars
                  title={`Invested by ${label.toLowerCase()}`}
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
