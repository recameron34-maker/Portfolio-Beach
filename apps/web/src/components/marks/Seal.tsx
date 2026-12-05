import { useId } from 'react';
import type { ReactNode } from 'react';
import {
  bandParams,
  bandStrands,
  isSha256,
  rimTicks,
  ringPath,
  ringStart,
  teethPath,
} from './geometry.js';
import { MARK } from './palette.js';
import './marks.css';

const RING = 'LOCKED · SEALED · PORTFOLIO BEACH · ';
const FONT = { fontFamily: 'var(--pb-font-ui)' } as const;

function SandDollar({
  c,
  r,
  disc,
  cut,
}: {
  c: number;
  r: number;
  disc: string;
  cut: string;
}): ReactNode {
  const s = r / 30;
  const star = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = (i % 2 === 0 ? 2.8 : 1.18) * s;
    return `${i === 0 ? 'M' : 'L'}${(c + rr * Math.cos(a)).toFixed(2)} ${(c + rr * Math.sin(a)).toFixed(2)}`;
  }).join('');
  return (
    <>
      <circle cx={c} cy={c} r={r} fill={disc} />
      <circle cx={c} cy={c} r={r * 0.91} fill="none" stroke={cut} strokeWidth={0.9 * s} />
      {[0, 1, 2, 3, 4].map((i) => (
        <g
          key={i}
          transform={`translate(${c} ${c}) scale(${s.toFixed(4)}) rotate(${72 * i})`}
          fill={cut}
        >
          <path d="M-.55 -5.2C-5.1 -8.8 -5.5 -16.4 -2.3 -21.4L-1.05 -20.9C-2.2 -16.6 -1.95 -10.6 -.55 -8.1Z" />
          <path d="M.55 -5.2C5.1 -8.8 5.5 -16.4 2.3 -21.4L1.05 -20.9C2.2 -16.6 1.95 -10.6 .55 -8.1Z" />
        </g>
      ))}
      <path d={`${star}Z`} fill={cut} />
    </>
  );
}

export interface LockedSealProps {
  /** The lock's SHA-256 as 64 hexadecimal characters. Anything else draws nothing. */
  hash: string | null;
  size?: number;
  /** Press in once: only right after the reader's own Lock command succeeded on this page. */
  press?: boolean;
}

/**
 * The seal of a Locked valuation, engraved from its own lock hash: the band and the rim ticks come from
 * the hash and the whole hash runs in microtext on the inner ring. The same lock always draws the same
 * seal; any change to what the lock covers draws a different one. The system compares the hashes; the
 * seal only makes a difference visible at a glance.
 */
export function LockedSeal({ hash, size = 112, press = false }: LockedSealProps): ReactNode {
  const id = `pb-seal${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  if (!isSha256(hash)) return null;
  const hex = hash.toLowerCase();
  const strands = bandStrands(100, 100, 80.5, 6.1, bandParams(hex));
  const micro = `SHA-256 · ${(hex.toUpperCase().match(/.{8}/g) ?? []).join(' ')} · `;
  return (
    <svg
      className={press ? 'pb-mark pb-mark-press' : 'pb-mark'}
      viewBox="0 0 200 200"
      width={size}
      height={size}
      role="img"
      aria-label={`Seal of the lock, drawn from its hash, which begins ${hex.slice(0, 8)}`}
      focusable="false"
    >
      <defs>
        <path id={`${id}-micro`} d={ringPath(100, 100, 69.4, -90)} />
        <path id={`${id}-ring`} d={ringPath(100, 100, 57.2, ringStart(RING, 6))} />
      </defs>
      <path d={teethPath(100, 98, 94.5, 72)} fill={MARK.brass} />
      <circle cx={100} cy={100} r={88.5} fill="none" stroke={MARK.ink} strokeWidth={0.9} />
      <g fill="none" stroke={MARK.ink} strokeWidth={0.55}>
        {strands.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
      <path d={rimTicks(hex, 100, 89.4)} stroke={MARK.ink} strokeWidth={1.15} />
      <circle cx={100} cy={100} r={72.5} fill="none" stroke={MARK.ink} strokeWidth={0.9} />
      <text fill={MARK.ink} fontSize={2.85} fontWeight={500} style={FONT}>
        <textPath href={`#${id}-micro`} textLength={2 * Math.PI * 69.4 - 3} lengthAdjust="spacing">
          {micro}
        </textPath>
      </text>
      <circle cx={100} cy={100} r={66} fill={MARK.ink} />
      <text fill={MARK.brass} fontSize={8.2} fontWeight={600} style={FONT}>
        <textPath href={`#${id}-ring`} textLength={2 * Math.PI * 57.2 - 8} lengthAdjust="spacing">
          {RING}
        </textPath>
      </text>
      <SandDollar c={100} r={40} disc={MARK.brass} cut={MARK.ink} />
    </svg>
  );
}
