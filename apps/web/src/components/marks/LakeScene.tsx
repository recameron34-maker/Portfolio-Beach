import { useId } from 'react';
import type { ReactNode } from 'react';
import { lakeLight, lakePhase, sunPosition, viewerLongitude, wavePath } from './geometry.js';
import { MARK, SKY, SUN_LATITUDE } from './palette.js';
import './marks.css';

const W = 320;
const H = 200;
const HZ = 120;
const r2 = (v: number): number => Math.round(v * 100) / 100;

export interface LakeSceneProps {
  /** The moment to draw. The sign-in page passes the reader's clock; tests pass a fixed one. */
  at: Date;
  latitude?: number;
  /** Defaults to the reader's own time zone, so the light matches the time on their screen. */
  longitude?: number;
}

/**
 * The view east over open water at the reader's time of day: the sun rises over the water, climbs to
 * the south and is behind the viewer by afternoon, when the water carries the light. Drawn from the
 * sun's real position; it changes only as the real light does.
 */
export function LakeScene({
  at,
  latitude = SUN_LATITUDE,
  longitude = viewerLongitude(at),
}: LakeSceneProps): ReactNode {
  const id = `pb-lake${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const { elevation: el, azimuth: az } = sunPosition(at, latitude, longitude);
  const light = lakeLight(el, SKY);
  const phase = lakePhase(el, az);
  const dx = (az - 90) / 72;
  const sx = W / 2 + dx * 150;
  const sy = HZ - (Math.max(-30, Math.min(el, 45)) / 45) * 96;
  const inView = Math.abs(dx) <= 1.15 && el > -3;
  const glow = Math.max(0, 1 - Math.abs(el + 1) / 4) * 0.8;
  const rayStrength = Math.min(1, (el + 1.5) / 6);
  const skyLines = Array.from(
    { length: Math.floor((HZ - 1.6) / 2.4) + 1 },
    (_, i) => `M0 ${r2(1.6 + i * 2.4)}H${W}`,
  ).join('');
  const rays = Array.from({ length: 27 }, (_, i) => {
    const a = ((192 + i * 6) * Math.PI) / 180;
    return `M${r2(sx + 26 * Math.cos(a))} ${r2(sy + 26 * Math.sin(a))}L${r2(sx + 140 * Math.cos(a))} ${r2(sy + 140 * Math.sin(a))}`;
  }).join('');
  const rows = Array.from({ length: 8 }, (_, i) => {
    const t = (i + 1) / 8;
    return { i, t, y: HZ + 3 + (H - HZ - 8) * t ** 1.35 };
  });
  return (
    <svg
      className="pb-mark pb-lake"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`${phase} over the water`}
      focusable="false"
    >
      <defs>
        <clipPath id={`${id}-sky`}>
          <rect width={W} height={HZ} />
        </clipPath>
        <linearGradient id={`${id}-grad`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={light.skyTop} />
          <stop offset="1" stopColor={light.skyLow} />
        </linearGradient>
      </defs>
      <rect width={W} height={HZ} fill={`url(#${id}-grad)`} />
      <path d={skyLines} stroke={light.skyLine} strokeWidth={0.5} strokeOpacity={0.55} />
      {glow > 0
        ? Array.from({ length: 20 }, (_, j) => (
            <path
              key={j}
              d={`M0 ${r2(HZ - 1.2 - j * 2.4)}H${W}`}
              stroke={MARK.brassLight}
              strokeWidth={0.6}
              strokeOpacity={r2(glow * (1 - j / 20))}
            />
          ))
        : null}
      {inView ? (
        <g clipPath={`url(#${id}-sky)`}>
          {el > -1.5 ? (
            <path
              d={rays}
              stroke={MARK.brass}
              strokeWidth={0.55}
              strokeOpacity={r2(0.5 * rayStrength)}
            />
          ) : null}
          <circle cx={r2(sx)} cy={r2(sy)} r={19} fill={MARK.brass} />
          {[5, 9, 13, 17].map((r) => (
            <circle
              key={r}
              cx={r2(sx)}
              cy={r2(sy)}
              r={r}
              fill="none"
              stroke={light.skyTop}
              strokeWidth={0.6}
            />
          ))}
        </g>
      ) : null}
      <rect y={HZ} width={W} height={H - HZ} fill={light.sea} />
      <path d={`M0 ${HZ}H${W}`} stroke={MARK.brass} strokeWidth={0.8} />
      {rows.map(({ i, t, y }) => (
        <path
          key={i}
          d={wavePath(-6, W + 6, y, 0.4 + 1.6 * t, 18 + 24 * t, i * 0.9)}
          fill="none"
          stroke={light.seaLine}
          strokeWidth={r2(0.5 + 1.3 * t)}
          strokeLinecap="round"
          strokeOpacity={el < -6 ? 0.55 : 0.95}
        />
      ))}
      {inView && el > -2
        ? rows.map(({ i, t, y }) => {
            const half = (34 * (1 - t * 0.5)) / 2;
            return (
              <path
                key={`g${i}`}
                d={`M${r2(sx - half)} ${r2(y + 1.4 + 0.8 * t)}H${r2(sx + half)}`}
                stroke={MARK.brass}
                strokeWidth={r2(0.7 + 0.9 * t)}
                strokeLinecap="round"
                strokeDasharray={`${r2(2.5 + 3 * t)} ${r2(2 + 2 * t)}`}
              />
            );
          })
        : null}
    </svg>
  );
}
