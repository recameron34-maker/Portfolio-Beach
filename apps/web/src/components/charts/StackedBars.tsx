import { useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { useAmounts } from '../../lib/amounts.js';
import { ChartFigure } from './ChartFigure.js';
import type { TooltipState } from './ChartFigure.js';
import {
  BAR,
  barRows,
  chartLabels,
  axisLabels,
  labelBudget,
  labelStride,
  linearScale,
  niceTicks,
  seriesColor,
  tickAnchor,
  valueLabelPosition,
} from './scale.js';
import type { ValueKind } from './scale.js';
import { useWidth } from './useWidth.js';

export interface StackSegment {
  name: string;
  value: number;
  display: string;
}

export interface StackDatum {
  label: string;
  segments: StackSegment[];
  /** What the segments come to, in words, printed past the bar's tip. */
  total: string;
}

/** Room right of the plot for the figure past a bar's tip. */
const PAD_R = 72;
/** The plot never shrinks below this. */
const MIN_PLOT = 40;

/**
 * Part-to-whole per category: horizontal stacked bars, 12px tall with square ends, a 1px page
 * coloured rule between segments (six segments at most). Each bar prints what it comes to past its
 * tip, as single bars do; its parts are named under the pointer, for a screen reader and in the
 * table. No figure stands inside a bar: neither text colour reads on every series colour, and a
 * plate behind it cuts the bar in pieces. Labels follow the bar charts' layout: whole above each
 * bar under 480px of chart width, cut to fit beside it from there.
 */
export function StackedBars({
  title,
  subtitle,
  hideCaption,
  data,
  segmentNames,
  kind,
  summary,
  testId,
}: {
  title: string;
  subtitle?: string | undefined;
  /** The section's title names the chart: the title is kept for screen readers and the table. */
  hideCaption?: boolean | undefined;
  data: StackDatum[];
  segmentNames: string[];
  kind: ValueKind;
  summary: string;
  testId?: string | undefined;
}): ReactNode {
  const { axis } = useAmounts();
  const [ref, width, measured] = useWidth();
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const totals = data.map((d) => d.segments.reduce((s, seg) => s + Math.max(0, seg.value), 0));
  const ticks = niceTicks(0, Math.max(0, ...totals), 4);
  const tickText = axis(axisLabels(ticks, kind));
  const hi = ticks[ticks.length - 1] ?? 1;
  const names = data.map((d) => d.label);
  const rows = barRows(width, names);
  const ROW = rows.row;
  const labels =
    rows.layout === 'side'
      ? chartLabels(names, (label) => labelBudget(rows.labelWidth, label))
      : names;
  const plotW = Math.max(MIN_PLOT, width - rows.plotLeft - PAD_R);
  const x = linearScale(0, hi, rows.plotLeft, rows.plotLeft + plotW);
  const stride = labelStride(ticks.length - 1, plotW);
  const height = data.length * ROW + 28;
  const series = segmentNames.map((name, i) => ({ name, color: seriesColor(i + 1) }));
  const colorOf = (name: string) => seriesColor(segmentNames.indexOf(name) + 1);
  const show = (d: StackDatum, i: number) =>
    setTooltip({
      left: Math.max(0, Math.min(rows.plotLeft + 12, width - 200)),
      top: i * ROW,
      title: d.label,
      rows: d.segments.map((s) => ({ name: s.name, value: s.display, color: colorOf(s.name) })),
    });
  return (
    <ChartFigure
      title={title}
      subtitle={subtitle}
      hideCaption={hideCaption}
      series={series}
      table={{
        columns: ['Category', ...segmentNames, 'Total'],
        rows: data.map((d) => [
          d.label,
          ...segmentNames.map((n) => d.segments.find((s) => s.name === n)?.display ?? '-'),
          d.total,
        ]),
      }}
      summary={summary}
      tooltip={tooltip}
      testId={testId}
      measured={measured}
    >
      <div ref={ref} className="pb-chart-canvas">
        <svg
          className="pb-chart-svg"
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="group"
          aria-label={title}
        >
          {ticks.map((t, i) => (
            <g key={t}>
              <line
                x1={x(t)}
                x2={x(t)}
                y1={0}
                y2={data.length * ROW}
                className={t === 0 ? 'pb-chart-axis' : 'pb-chart-grid'}
              />
              {i % stride === 0 ? (
                <text
                  x={x(t)}
                  y={data.length * ROW + 18}
                  className="pb-chart-tick"
                  textAnchor={tickAnchor(x(t))}
                >
                  {tickText[i]}
                </text>
              ) : null}
            </g>
          ))}
          {data.map((d, i) => {
            const y = i * ROW + rows.barTop;
            let cursor = 0;
            const positives = d.segments.filter((s) => s.value > 0);
            const alone = positives.length === 1;
            const parts = d.segments.map((s) => `${s.name} ${s.display}`).join(', ');
            const tip = valueLabelPosition(x(totals[i] ?? 0), width);
            return (
              <g
                key={d.label}
                tabIndex={0}
                role="img"
                aria-label={`${d.label}: ${alone ? parts : `${d.total} in total, ${parts}`}`}
                className="pb-chart-mark"
                style={{ '--i': i } as CSSProperties}
                onPointerEnter={() => show(d, i)}
                onPointerLeave={() => setTooltip(null)}
                onFocus={() => show(d, i)}
                onBlur={() => setTooltip(null)}
              >
                <rect x={0} y={i * ROW} width={width} height={ROW} className="pb-chart-hit" />
                <text
                  x={rows.labelX}
                  y={i * ROW + rows.labelBaseline}
                  className="pb-chart-label"
                  textAnchor={rows.labelAnchor}
                >
                  {labels[i]}
                </text>
                {positives.map((s, si) => {
                  const start = x(cursor);
                  cursor += s.value;
                  const end = x(cursor);
                  const w = Math.max(0, end - start);
                  const last = si === positives.length - 1;
                  const r = last ? Math.min(1, w) : 0;
                  const path = `M${start} ${y}H${end - r}a${r} ${r} 0 0 1 ${r} ${r}V${y + BAR - r}a${r} ${r} 0 0 1 ${-r} ${r}H${start}Z`;
                  return (
                    <path
                      key={s.name}
                      d={path}
                      fill={colorOf(s.name)}
                      {...(alone ? {} : { stroke: 'var(--pb-bg)', strokeWidth: 1 })}
                      className="pb-chart-bar"
                    />
                  );
                })}
                <text
                  x={tip.x}
                  y={y + BAR / 2 + 4}
                  className="pb-chart-value"
                  textAnchor={tip.anchor}
                >
                  {d.total}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </ChartFigure>
  );
}
