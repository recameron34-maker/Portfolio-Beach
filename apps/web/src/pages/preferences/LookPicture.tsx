import { useId } from 'react';
import type { ReactNode } from 'react';
import { paletteOf } from '../../app/theme.js';

/** The rows of the menu in the picture: how long each word is. The first is the page one is on. */
const MENU = [26, 34, 22, 30, 24, 28];
/** The bars of its chart: how long each is, in the first colours of the look's charts. */
const BARS = [58, 44, 31];

/** A page of the portal in small, in the colours of a look: what a person chooses it by. */
export function LookPicture({ look }: { look: string }): ReactNode {
  const { tokens, derived, menu } = paletteOf(look);
  const { ui, brand, chartSeries } = tokens;
  const ground = useId();
  return (
    <svg className="pb-look-picture" viewBox="0 0 240 144" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={ground} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={menu.top} />
          <stop offset="1" stopColor={menu.foot} />
        </linearGradient>
      </defs>
      <rect width="240" height="144" fill={ui.bg} />
      <rect width="62" height="144" fill={`url(#${ground})`} />
      <rect x="62" width="1" height="144" fill={menu.edge} />
      <rect x="10" y="12" width="32" height="4" rx="2" fill={menu.name} />
      <rect x="5" y="27" width="52" height="13" rx="4" fill={menu.wash} opacity={menu.open} />
      {MENU.map((width, i) => (
        <rect
          key={width}
          x="11"
          y={32 + i * 15}
          width={width}
          height="3"
          rx="1.5"
          fill={i === 0 ? menu.current : menu.words}
        />
      ))}
      <rect x="76" y="14" width="64" height="7" rx="2" fill={ui.text} />
      <rect x="76" y="26" width="92" height="3" rx="1.5" fill={ui.muted} />
      <rect
        x="76"
        y="38"
        width="150"
        height="32"
        rx="6"
        fill={ui.card}
        stroke={derived.hairline}
        strokeWidth="1"
      />
      {[84, 134, 184].map((x) => (
        <g key={x}>
          <rect x={x} y="45" width="20" height="3" rx="1.5" fill={ui.muted} />
          <rect x={x} y="54" width="32" height="7" rx="2" fill={ui.text} />
        </g>
      ))}
      <rect
        x="76"
        y="78"
        width="150"
        height="56"
        rx="6"
        fill={ui.card}
        stroke={derived.hairline}
        strokeWidth="1"
      />
      {BARS.map((width, i) => (
        <g key={width}>
          <rect x="84" y={90 + i * 14} width="34" height="3" rx="1.5" fill={ui.muted} />
          <rect
            x="126"
            y={88 + i * 14}
            width={width}
            height="7"
            rx="1.5"
            fill={chartSeries[i] ?? brand.primary}
          />
        </g>
      ))}
    </svg>
  );
}
