import { useId } from 'react';
import type { ReactNode } from 'react';
import { freshness, ringPath, ringStart, seeded, wavePath } from './geometry.js';
import './marks.css';

const MONTHS = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
] as const;
const RING = 'PORTFOLIO BEACH · DATA AS OF · ';
const FONT = { fontFamily: 'var(--pb-font-ui)' } as const;
const LINES = [17, 24.5, 32, 39.5, 47, 54.5] as const;
const r2 = (v: number): number => Math.round(v * 100) / 100;

export interface PostmarkProps {
  /** The data's date, YYYY-MM-DD. Never today's date by default. */
  asOf: string;
  /** The day the reader is looking from, YYYY-MM-DD (the page's own as-of day where it has one). */
  today: string;
  /** What a screen reader hears: the date and the state, in the page's own words and date format. */
  label: string;
  width?: number;
  /** Days after the next quarter end that the next report is due. */
  lagDays?: number;
  /** Press in and draw the lines once (a page's first load). Only a fresh postmark draws. */
  draw?: boolean;
  /**
   * What it is struck in. It stands on the page itself, not on a paper of its own, so on a page it
   * takes the ink of the words there; only a file of its own has to name one.
   */
  ink?: string;
}

/**
 * The postmark: the as-of date of a page's data. The date always stays sharp; the cancellation lines
 * wear in the 30 days before the next report is due and fade once it is late.
 */
export function Postmark({
  asOf,
  today,
  label,
  width = 132,
  lagDays = 60,
  draw = false,
  ink = 'currentColor',
}: PostmarkProps): ReactNode {
  const id = `pb-postmark${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const { wear } = freshness(asOf, today, lagDays);
  const [year = '', month = '1', day = '1'] = asOf.split('-');
  const seed = seeded(asOf, 12);
  const worn = wear > 0.02;
  return (
    <svg
      className={draw && !worn ? 'pb-mark pb-mark-press pb-postmark-draw' : 'pb-mark'}
      viewBox="0 0 164 72"
      width={width}
      height={r2((width * 72) / 164)}
      role="img"
      aria-label={label}
      focusable="false"
    >
      <defs>
        <path id={`${id}-ring`} d={ringPath(36, 36, 23.4, ringStart(RING, 15))} />
      </defs>
      <g opacity={0.88}>
        <circle
          cx={36}
          cy={36}
          r={32}
          fill="none"
          stroke={ink}
          strokeWidth={1.7}
          strokeOpacity={r2(1 - 0.35 * wear)}
        />
        <circle
          cx={36}
          cy={36}
          r={18.6}
          fill="none"
          stroke={ink}
          strokeWidth={1}
          strokeOpacity={r2(1 - 0.35 * wear)}
        />
        <text fill={ink} fontSize={5.6} fontWeight={600} style={FONT}>
          <textPath href={`#${id}-ring`} textLength={2 * Math.PI * 23.4 - 4} lengthAdjust="spacing">
            {RING}
          </textPath>
        </text>
        <text
          x={36}
          y={35}
          textAnchor="middle"
          fill={ink}
          fontSize={8.6}
          fontWeight={600}
          letterSpacing={0.34}
          style={FONT}
        >
          {`${Number(day)} ${MONTHS[Number(month) - 1] ?? ''}`}
        </text>
        <text
          x={36}
          y={45.4}
          textAnchor="middle"
          fill={ink}
          fontSize={8.6}
          fontWeight={600}
          letterSpacing={0.34}
          style={FONT}
        >
          {year}
        </text>
        {LINES.map((y, i) => (
          <path
            key={y}
            className="pb-postmark-line"
            d={wavePath(70, 160, y, 2.4, 13)}
            fill="none"
            stroke={ink}
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeOpacity={r2(1 - 0.72 * wear)}
            {...(worn
              ? {
                  strokeDasharray: `${r2(16 - 11 * wear + ((seed[i] ?? 0) % 4))} ${r2(0.8 + 7 * wear)}`,
                  strokeDashoffset: (seed[i + 6] ?? 0) % 9,
                }
              : {})}
          />
        ))}
      </g>
    </svg>
  );
}
