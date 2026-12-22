import { useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Switch } from '@fluentui/react-components';
import type {
  InvestmentValueCreation,
  ValueCreationBridge,
  ValueCreationPosition,
} from '@pb/contracts';
import { ApiError } from '../../api/client.js';
import { BridgeChart, LineChart } from '../../components/charts/index.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import {
  EmptyState,
  NumCell,
  RowsSkeleton,
  StatTile,
  Subhead,
  TableWrap,
  Toolbar,
} from '../../components/ui.js';
import {
  formatDate,
  formatMoneyM,
  formatMonthYearShort,
  formatMultiple,
  formatPct,
  lowerFirst,
} from '../../lib/format.js';
import { balanceTiles } from '../../lib/tiles.js';
import { openReasons } from '../../lib/value-words.js';
import { investmentValueCreationQuery } from '../analytics/value-creation-queries.js';
import {
  canOpenEbitda,
  companyBridgeSteps,
  formatSignedMoneyM,
  formatSignedTurns,
  gainReason,
  REASON_TEXT,
} from '../analytics/value-creation.js';
import { toNumber } from './data.js';
import './deal.css';

/** The headline of the card: the change in the company's equity value and the three drivers with their shares. */
function BridgeTiles({ bridge }: { bridge: ValueCreationBridge }): ReactNode {
  const share = (value: string | undefined): string =>
    value === undefined ? 'No share: the total is zero' : `${formatPct(value)} of the change`;
  return (
    <div
      ref={balanceTiles}
      className="pb-tiles pb-deal-tiles pb-deal-aligned"
      data-testid="deal-value-creation-tiles"
    >
      <StatTile
        label="Equity value change"
        value={formatSignedMoneyM(bridge.total)}
        hint={`${formatMoneyM(bridge.equityAtEntry)} at entry to ${formatMoneyM(bridge.equityCurrent)} now`}
      />
      <StatTile
        label="EBITDA growth"
        value={formatSignedMoneyM(bridge.ebitdaGrowth)}
        hint={share(bridge.shares?.ebitdaGrowth)}
      />
      <StatTile
        label="Multiple expansion"
        value={formatSignedMoneyM(bridge.multipleExpansion)}
        hint={share(bridge.shares?.multipleExpansion)}
      />
      <StatTile
        label="Debt paydown"
        value={formatSignedMoneyM(bridge.debtPaydown)}
        hint={share(bridge.shares?.debtPaydown)}
      />
    </div>
  );
}

/**
 * Our own gain on the position in one sentence: our share of each company driver at our entry
 * stake, and mark and timing, the rest of the gain.
 */
function OursLine({ p }: { p: ValueCreationPosition }): ReactNode {
  const g = p.gainByDriver;
  const reason = gainReason(p);
  return (
    <p className="pb-deal-narrative" data-testid="deal-value-creation-ours">
      {g !== null
        ? `Our gain on this position is ${formatMoneyM(p.gain)}: at our entry stake of ${formatPct(p.stake)}, ${formatSignedMoneyM(g.ebitdaGrowth)} from EBITDA growth, ${formatSignedMoneyM(g.multipleExpansion)} from multiple expansion and ${formatSignedMoneyM(g.debtPaydown)} from debt paydown, and ${formatSignedMoneyM(g.other)} from mark and timing (our mark against the company's value, fees, the timing of cash flows, follow-on investments and realizations).`
        : p.gain === null
          ? `Our gain on this position is not calculable${reason === null ? '.' : `: ${reason}.`}`
          : `Our gain on this position is ${formatMoneyM(p.gain)}. It is not split by driver${reason === null ? '.' : `: ${reason}.`}`}
    </p>
  );
}

function BridgeBlock({ p, company }: { p: ValueCreationPosition; company: string }): ReactNode {
  const [open, setOpen] = useState(false);
  const bridge = p.bridge;
  if (bridge === null) {
    return (
      <EmptyState
        title="The value creation bridge is not calculable"
        detail={p.notCalculable === null ? undefined : `${REASON_TEXT[p.notCalculable]}.`}
        testId="deal-value-creation-not-calculable"
      />
    );
  }
  return (
    <>
      <BridgeTiles bridge={bridge} />
      <Toolbar>
        <Switch
          checked={open}
          disabled={!canOpenEbitda(bridge)}
          onChange={(_e, data) => setOpen(data.checked)}
          label="Split EBITDA growth into revenue and margin"
        />
      </Toolbar>
      <BridgeChart
        title="Value creation bridge"
        subtitle="The company's equity value, entry to current quarter"
        steps={companyBridgeSteps(bridge, open)}
        kind="money"
        summary={`Equity value of ${company} from ${formatMoneyM(bridge.equityAtEntry)} at entry to ${formatMoneyM(bridge.equityCurrent)} now: EBITDA growth ${formatSignedMoneyM(bridge.ebitdaGrowth)}, multiple expansion ${formatSignedMoneyM(bridge.multipleExpansion)} and debt paydown ${formatSignedMoneyM(bridge.debtPaydown)}.`}
        testId="deal-value-creation-bridge"
      />
    </>
  );
}

const indexLabel = (value: number): string => value.toFixed(1);

/**
 * The lines by quarter: the company's EBITDA, EV and equity value at 100 on entry, and our mark per
 * 100 invested. A position with no mark, or whose paid-in is not on record (docs/08 section 18),
 * has no line of ours in any quarter, and the chart says why instead.
 */
function IndexedLines({
  points,
  p,
  company,
}: {
  points: InvestmentValueCreation['series'];
  p: ValueCreationPosition;
  company: string;
}): ReactNode {
  const last = points[points.length - 1];
  if (last === undefined || points.every((point) => point.isEntry)) {
    return (
      <EmptyState
        title="No approved quarter to chart"
        detail="The lines are drawn from approved quarters on or before the as-of date."
      />
    );
  }
  const shown = (value: string | null): string =>
    value === null ? 'not on record' : indexLabel(Number(value));
  const ours = points.some((point) => point.markIndex !== null);
  const open = openReasons(p);
  const why = lowerFirst(open.invested ?? open.nav ?? 'No Locked valuation in these quarters');
  const noLine = `No line for our mark: ${why}`;
  return (
    <LineChart
      title="Indexed since entry"
      subtitle={`Company figures at 100 on entry${ours ? '; our mark per 100 invested' : `. ${noLine}`}`}
      x={points.map((point) => (point.isEntry ? 'Entry' : formatMonthYearShort(point.periodEnd)))}
      series={[
        { name: 'EBITDA', values: points.map((point) => toNumber(point.ebitdaIndex)) },
        { name: 'EV', values: points.map((point) => toNumber(point.evIndex)) },
        { name: 'Equity value', values: points.map((point) => toNumber(point.equityValueIndex)) },
        ...(ours
          ? [{ name: 'Our mark', values: points.map((point) => toNumber(point.markIndex)) }]
          : []),
      ]}
      kind="count"
      format={indexLabel}
      baselineZero={false}
      breakAfter={points[0]?.isEntry === true ? 0 : undefined}
      summary={`Indexed lines for ${company} over ${points.length} points to ${formatDate(last.periodEnd)}: EBITDA ${shown(last.ebitdaIndex)}, EV ${shown(last.evIndex)}, equity value ${shown(last.equityValueIndex)} against 100 at entry${ours ? `, and our mark ${shown(last.markIndex)} per 100 invested` : `. ${noLine}`}.`}
      testId="deal-value-creation-index"
    />
  );
}

/** Entry against current: the figures of the two quarters and what changed between them. */
function EntryCurrentTable({ p }: { p: ValueCreationPosition }): ReactNode {
  const { entry, current, growth } = p;
  const rows: { label: string; entry: string; current: string; change: string }[] = [
    {
      label: 'EBITDA, LTM',
      entry: formatMoneyM(entry?.ebitdaLtm ?? null),
      current: formatMoneyM(current?.ebitdaLtm ?? null),
      change: formatPct(growth.ebitdaGrowth),
    },
    {
      label: 'Enterprise value',
      entry: formatMoneyM(entry?.ev ?? null),
      current: formatMoneyM(current?.ev ?? null),
      change: formatPct(growth.evGrowth),
    },
    {
      label: 'Net debt',
      entry: formatMoneyM(entry?.netDebt ?? null),
      current: formatMoneyM(current?.netDebt ?? null),
      change: formatSignedMoneyM(growth.netDebtChange),
    },
    {
      label: 'Equity value',
      entry: formatMoneyM(entry?.equityValue ?? null),
      current: formatMoneyM(current?.equityValue ?? null),
      change: formatPct(growth.equityValueGrowth),
    },
    {
      label: 'EV / EBITDA',
      entry: formatMultiple(entry?.evToEbitda ?? null),
      current: formatMultiple(current?.evToEbitda ?? null),
      change: formatSignedTurns(growth.multipleChange),
    },
    {
      label: 'Net debt / EBITDA',
      entry: formatMultiple(entry?.netDebtToEbitda ?? null),
      current: formatMultiple(current?.netDebtToEbitda ?? null),
      change: formatSignedTurns(growth.netLeverageChange),
    },
  ];
  return (
    <TableWrap label="Entry against current">
      <table className="pb-table" aria-label="Entry against current">
        <thead>
          <tr>
            <th>Metric</th>
            <th className="num">
              {entry === null ? 'Entry' : `Entry, ${formatDate(entry.periodEnd)}`}
            </th>
            <th className="num">
              {current === null ? 'Current' : `Current, ${formatDate(current.periodEnd)}`}
            </th>
            <th className="num">Change since entry</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <td>{r.label}</td>
              <NumCell>{r.entry}</NumCell>
              <NumCell>{r.current}</NumCell>
              <NumCell>{r.change}</NumCell>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/**
 * Value creation of one position (docs/04 M13 and M20, docs/08 section 8), inside the Performance
 * tab's "Since entry" section: the company's bridge from the entry snapshot to the latest approved
 * quarter (or to the exit of a realized position), our gain in a sentence, the indexed lines by
 * quarter and entry against current metrics. Equity and continuation vehicle positions only: for
 * any other deal type the API answers no row and nothing shows. The section's title carries the
 * range of the snapshots; the block names its own range only when it differs (`shownSpan`). A
 * figure that is not calculable is the missing placeholder with its reason, never a zero.
 */
export function ValueCreationBlock({
  id,
  company,
  shownSpan,
}: {
  id: string;
  company: string;
  /** The range the section's title already shows; the block repeats its own only if it differs. */
  shownSpan?: string | undefined;
}): ReactNode {
  const q = useQuery(investmentValueCreationQuery(id));
  if (q.isPending) {
    return (
      <div className="pb-deal-vc" data-testid="deal-value-creation-loading">
        <RowsSkeleton rows={3} label="Loading value creation" />
      </div>
    );
  }
  if (q.isError) {
    // Not found here means there is nothing of this position to show; the workspace says so itself.
    if (q.error instanceof ApiError && q.error.status === 404) return null;
    return (
      <div className="pb-deal-vc" data-testid="deal-value-creation">
        <Subhead>Value creation</Subhead>
        <UnavailableState inline error={q.error} subject="Value creation" />
      </div>
    );
  }
  const p = q.data.position;
  if (p === null) return null;
  const span =
    p.entry !== null && p.current !== null
      ? `Entry snapshot ${formatDate(p.entry.periodEnd)} to ${formatDate(p.current.periodEnd)}`
      : `As of ${formatDate(q.data.asOf)}`;
  return (
    <div className="pb-deal-vc" data-testid="deal-value-creation">
      <Subhead>Value creation</Subhead>
      {span === shownSpan ? null : <p className="pb-meta pb-deal-vc-span">{span}</p>}
      <BridgeBlock p={p} company={company} />
      <OursLine p={p} />
      <IndexedLines points={q.data.series} p={p} company={company} />
      <EntryCurrentTable p={p} />
    </div>
  );
}
