import { useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Switch } from '@fluentui/react-components';
import { D } from '@pb/calc';
import type {
  InvestmentValueCreation,
  ValueCreationBridge,
  ValueCreationPosition,
} from '@pb/contracts';
import { ApiError } from '../../api/client.js';
import { BridgeChart, LineChart } from '../../components/charts/index.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  EmptyState,
  NumCell,
  RowsSkeleton,
  StatTile,
  Subhead,
  Toolbar,
  WithWholeAmounts,
} from '../../components/ui.js';
import { AmountsCurrency, amountsIn } from '../../lib/amounts.js';
import { BOOK_CURRENCY, headedIn } from '../../lib/currency-words.js';
import {
  formatDate,
  formatMoneyM,
  formatMonthYearShort,
  formatMultiple,
  formatPct,
  lowerFirst,
} from '../../lib/format.js';
import { as, tableFile } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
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

/** The currency the company reports a quarter in, which is not always the one we hold it in. */
const reportedIn = (point: ValueCreationPosition['entry']): string =>
  point?.currency ?? BOOK_CURRENCY;

/** The headline of the card: the change in the company's equity value and the three drivers with their shares. */
function BridgeTiles({
  bridge,
  currency,
}: {
  bridge: ValueCreationBridge;
  currency: string;
}): ReactNode {
  const { money, words } = amountsIn(currency);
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
        value={words(formatSignedMoneyM(bridge.total))}
        hint={`${money(bridge.equityAtEntry)} at entry to ${money(bridge.equityCurrent)} now`}
      />
      <StatTile
        label="EBITDA growth"
        value={words(formatSignedMoneyM(bridge.ebitdaGrowth))}
        hint={share(bridge.shares?.ebitdaGrowth)}
      />
      <StatTile
        label="Multiple expansion"
        value={words(formatSignedMoneyM(bridge.multipleExpansion))}
        hint={share(bridge.shares?.multipleExpansion)}
      />
      <StatTile
        label="Debt paydown"
        value={words(formatSignedMoneyM(bridge.debtPaydown))}
        hint={share(bridge.shares?.debtPaydown)}
      />
    </div>
  );
}

/**
 * Our own gain on the position in one sentence: our share of each company driver at our entry
 * stake, and mark and timing, the rest of the gain. In the currency the position is kept in, so
 * that no exchange rate moves any of it.
 */
function OursLine({ p, currency }: { p: ValueCreationPosition; currency: string }): ReactNode {
  const { words } = amountsIn(currency);
  const g = p.gainByDriver;
  // A gain that is not there lacks a payment or a valuation, whatever its split lacks besides.
  const reason = p.gain === null ? openReasons(p).grossMoic : gainReason(p);
  return (
    <p className="pb-deal-narrative" data-testid="deal-value-creation-ours">
      <WithWholeAmounts
        text={words(
          g !== null
            ? `Our gain on this position is ${formatMoneyM(p.gain)}: at our entry stake of ${formatPct(p.stake)}, ${formatSignedMoneyM(g.ebitdaGrowth)} from EBITDA growth, ${formatSignedMoneyM(g.multipleExpansion)} from multiple expansion and ${formatSignedMoneyM(g.debtPaydown)} from debt paydown, and ${formatSignedMoneyM(g.other)} from mark and timing (our mark against the company's value, fees, the timing of cash flows, follow-on investments and realizations).`
            : p.gain === null
              ? `Our gain on this position is not calculable${reason ? `: ${reason}.` : '.'}`
              : `Our gain on this position is ${formatMoneyM(p.gain)}. It is not split by driver${reason ? `: ${reason}.` : '.'}`,
        )}
      />
    </p>
  );
}

function BridgeBlock({ p, company }: { p: ValueCreationPosition; company: string }): ReactNode {
  const [open, setOpen] = useState(false);
  const bridge = p.bridge;
  // A bridge stands between two quarters in one currency (docs/08 rule 19.7).
  const currency = reportedIn(p.entry);
  const { money, words, named } = amountsIn(currency);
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
      <BridgeTiles bridge={bridge} currency={currency} />
      <Toolbar>
        <Switch
          checked={open}
          disabled={!canOpenEbitda(bridge)}
          onChange={(_e, data) => setOpen(data.checked)}
          label="Split EBITDA growth into revenue and margin"
        />
      </Toolbar>
      <AmountsCurrency value={currency}>
        <BridgeChart
          title="Value creation bridge"
          subtitle={`The company's equity value, entry to current quarter${named}`}
          steps={companyBridgeSteps(bridge, open).map((step) => ({
            ...step,
            display: words(step.display),
          }))}
          kind="money"
          summary={`Equity value of ${company} from ${money(bridge.equityAtEntry)} at entry to ${money(bridge.equityCurrent)} now: ${words(`EBITDA growth ${formatSignedMoneyM(bridge.ebitdaGrowth)}, multiple expansion ${formatSignedMoneyM(bridge.multipleExpansion)} and debt paydown ${formatSignedMoneyM(bridge.debtPaydown)}`)}.`}
          testId="deal-value-creation-bridge"
        />
      </AmountsCurrency>
    </>
  );
}

/** A level with one decimal, rounded from its digits as every figure is (docs/08 section 1). */
const indexLabel = (value: number): string => D(String(value)).toFixed(1);

type SeriesPoint = InvestmentValueCreation['series'][number];
type IndexKey = 'ebitdaIndex' | 'evIndex' | 'equityValueIndex' | 'markIndex';

const COMPANY_LINES: readonly { name: string; key: IndexKey }[] = [
  { name: 'EBITDA', key: 'ebitdaIndex' },
  { name: 'EV', key: 'evIndex' },
  { name: 'Equity value', key: 'equityValueIndex' },
];

/**
 * Why the company's figures, or our mark, have no line in any quarter: there is no entry to index
 * from, no mark, or what was paid in is not on record (docs/08 section 18).
 */
function missingLines(p: ValueCreationPosition): { company: string; ours: string } {
  const open = openReasons(p);
  const entry =
    p.entry === null
      ? REASON_TEXT[p.notCalculable ?? 'no_entry_snapshot']
      : 'The entry snapshot has no figure to index from';
  const mark = open.invested ?? open.nav ?? 'No Locked valuation in these quarters';
  return {
    company: `No line for the company's figures: ${lowerFirst(entry)}`,
    ours: `No line for our mark: ${lowerFirst(mark)}`,
  };
}

/**
 * The lines by quarter: the company's EBITDA, EV and equity value at 100 on entry, and our mark per
 * 100 invested. The chart names only the lines it has, and says why it lacks the others.
 */
function IndexedLines({
  points,
  p,
  company,
}: {
  points: readonly SeriesPoint[];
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
  const has = ({ key }: { key: IndexKey }): boolean => points.some((point) => point[key] !== null);
  const indexed = COMPANY_LINES.some(has);
  const ours = has({ key: 'markIndex' });
  const no = missingLines(p);
  if (!indexed && !ours)
    return (
      <EmptyState title="Nothing to index since entry" detail={`${no.company}. ${no.ours}.`} />
    );
  const lines = [
    ...(indexed ? COMPANY_LINES : []),
    ...(ours ? [{ name: 'Our mark', key: 'markIndex' as const }] : []),
  ];
  /** What a line stands at: its last figure, with its day where a later quarter has none. */
  const end = (key: IndexKey, unit = ''): string => {
    const at = points.findLast((point) => point[key] !== null);
    if (at === undefined) return 'not on record';
    const day = at === last ? '' : ` on ${formatDate(at.periodEnd)}`;
    return `${indexLabel(Number(at[key]))}${unit}${day}`;
  };
  const ends = [
    ...(indexed
      ? [
          `EBITDA ${end('ebitdaIndex')}, EV ${end('evIndex')}, equity value ${end('equityValueIndex')} against 100 at entry`,
        ]
      : []),
    ...(ours ? [`our mark ${end('markIndex', ' per 100 invested')}`] : []),
  ].join(', and ');
  const basis =
    indexed && ours
      ? 'Company figures at 100 on entry; our mark per 100 invested'
      : indexed
        ? `Company figures at 100 on entry. ${no.ours}`
        : `Our mark per 100 invested. ${no.company}`;
  const lacks = indexed && ours ? '' : ` ${indexed ? no.ours : no.company}.`;
  return (
    <LineChart
      title="Indexed since entry"
      subtitle={basis}
      x={points.map((point) => (point.isEntry ? 'Entry' : formatMonthYearShort(point.periodEnd)))}
      series={lines.map(({ name, key }) => ({
        name,
        values: points.map((point) => toNumber(point[key])),
      }))}
      kind="count"
      format={indexLabel}
      baselineZero={false}
      breakAfter={points[0]?.isEntry === true ? 0 : undefined}
      summary={`Indexed lines for ${company} over ${points.length} points to ${formatDate(last.periodEnd)}: ${ends}.${lacks}`}
      testId="deal-value-creation-index"
    />
  );
}

const SHOWN = { money: formatMoneyM, multiple: formatMultiple };
const SHOWN_CHANGE = {
  percent: formatPct,
  money: formatSignedMoneyM,
  multiple: formatSignedTurns,
};
type Snapshot = NonNullable<ValueCreationPosition['entry']>;
/** What stands beside its change since entry: a figure, how it is shown, and how the change is. */
const ENTRY_LINES: readonly (readonly [
  label: string,
  kind: keyof typeof SHOWN,
  figure: Extract<
    keyof Snapshot,
    'ebitdaLtm' | 'ev' | 'netDebt' | 'equityValue' | 'evToEbitda' | 'netDebtToEbitda'
  >,
  changeKind: keyof typeof SHOWN_CHANGE,
  change: keyof ValueCreationPosition['growth'],
])[] = [
  ['EBITDA, LTM', 'money', 'ebitdaLtm', 'percent', 'ebitdaGrowth'],
  ['Enterprise value', 'money', 'ev', 'percent', 'evGrowth'],
  ['Net debt', 'money', 'netDebt', 'money', 'netDebtChange'],
  ['Equity value', 'money', 'equityValue', 'percent', 'equityValueGrowth'],
  ['EV / EBITDA', 'multiple', 'evToEbitda', 'multiple', 'multipleChange'],
  ['Net debt / EBITDA', 'multiple', 'netDebtToEbitda', 'multiple', 'netLeverageChange'],
];

/** Entry against current: the figures of the two quarters and what changed between them. */
function EntryCurrentTable({ p }: { p: ValueCreationPosition }): ReactNode {
  const { entry, current, growth } = p;
  // The company's own figures, each quarter in the currency the company reported it in.
  const atEntry = amountsIn(reportedIn(entry));
  const now = amountsIn(reportedIn(current ?? entry));
  const rows = ENTRY_LINES.map(([label, kind, figure, changeKind, change]) => ({
    label,
    kind,
    entry: entry?.[figure],
    current: current?.[figure],
    changeKind,
    change: growth[change],
  }));
  const entryHead =
    entry === null
      ? 'Entry'
      : headedIn(`Entry, ${formatDate(entry.periodEnd)}`, atEntry.currency, now.currency);
  const currentHead = current === null ? 'Current' : `Current, ${formatDate(current.periodEnd)}`;
  const columns: readonly FileColumn<(typeof rows)[number]>[] = [
    ['Metric', 'text', (r) => r.label],
    [entryHead, 'money', (r) => as(r.kind, r.entry)],
    [currentHead, 'money', (r) => as(r.kind, r.current)],
    ['Change since entry', 'percent', (r) => as(r.changeKind, r.change)],
  ];
  return (
    <AmountsCurrency value={now.currency}>
      <TableWrap
        label="Entry against current"
        file={tableFile('deal.since_entry', columns, rows, { asOf: current?.periodEnd })}
      >
        <table className="pb-table" aria-label="Entry against current">
          <thead>
            <tr>
              <th>Metric</th>
              <th className="num">{entryHead}</th>
              <th className="num">{currentHead}</th>
              <th className="num">Change since entry</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <td>{r.label}</td>
                <NumCell>{atEntry.words(SHOWN[r.kind](r.entry))}</NumCell>
                <NumCell>{now.words(SHOWN[r.kind](r.current))}</NumCell>
                <NumCell>{now.words(SHOWN_CHANGE[r.changeKind](r.change))}</NumCell>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </AmountsCurrency>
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
      <OursLine p={p} currency={q.data.currency ?? BOOK_CURRENCY} />
      <IndexedLines points={q.data.series} p={p} company={company} />
      <EntryCurrentTable p={p} />
    </div>
  );
}
