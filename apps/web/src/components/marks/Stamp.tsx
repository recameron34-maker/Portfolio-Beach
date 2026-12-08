import { createElement, useId } from 'react';
import type { ReactNode } from 'react';
import { perforationHoles, wavePath } from './geometry.js';
import { MARK, PICTURE_PAPER } from './palette.js';
import type { PictureKind } from './palette.js';
import { PICTURES } from './pictures.js';
import type { PictureNode } from './pictures.js';
import './marks.css';

/** "pb" in the brand's engraved serif (Cormorant Garamond 600, SIL Open Font License 1.1, decision 0029), as an outline at 10.5 units. */
const PB = `M0.29 2.89Q0.26 2.89 0.26 2.82Q0.26 2.76 0.29 2.76Q0.68 2.76 0.79 2.62Q0.9 2.49 0.9 2.04V-2.85Q0.9 -3.19 0.83 -3.35Q0.76 -3.51 0.56 -3.51Q0.46 -3.51 0.33 -3.47Q0.2 -3.43 0.05 -3.36Q0.01 -3.34 -0.02 -3.4Q-0.05 -3.45 -0.03 -3.48L1.35 -4.14Q1.38 -4.15 1.41 -4.15Q1.53 -4.15 1.64 -3.9Q1.75 -3.65 1.75 -3.19V2.04Q1.75 2.33 1.82 2.49Q1.89 2.65 2.1 2.7Q2.31 2.76 2.73 2.76Q2.75 2.76 2.75 2.82Q2.75 2.89 2.73 2.89Q2.44 2.89 2.08 2.88Q1.72 2.87 1.32 2.87Q1.04 2.87 0.77 2.88Q0.49 2.89 0.29 2.89ZM2.73 0.14Q2.32 0.14 2.03 0.06Q1.73 -0.01 1.34 -0.19L1.63 -0.83Q1.88 -0.51 2.18 -0.32Q2.48 -0.12 2.96 -0.12Q3.48 -0.12 3.79 -0.56Q4.1 -1.01 4.1 -1.93Q4.1 -2.79 3.71 -3.23Q3.32 -3.66 2.77 -3.66Q2.35 -3.66 2.05 -3.44Q1.74 -3.22 1.45 -2.91L1.35 -3.01Q1.89 -3.63 2.38 -3.91Q2.87 -4.19 3.38 -4.19Q3.81 -4.19 4.19 -3.96Q4.57 -3.74 4.8 -3.31Q5.03 -2.88 5.03 -2.26Q5.03 -1.6 4.81 -1.14Q4.59 -0.68 4.24 -0.4Q3.9 -0.12 3.5 0.01Q3.1 0.14 2.73 0.14ZM8.14 0.14Q7.7 0.14 7.28 -0.02Q6.86 -0.17 6.51 -0.48L7.12 -1.61Q7.12 -1.04 7.34 -0.7Q7.56 -0.36 7.86 -0.22Q8.17 -0.07 8.41 -0.07Q8.93 -0.07 9.2 -0.54Q9.47 -1 9.47 -1.85Q9.47 -2.8 9.13 -3.25Q8.8 -3.71 8.25 -3.71Q7.89 -3.71 7.57 -3.52Q7.25 -3.34 6.98 -3.1L6.89 -3.18Q7.11 -3.41 7.37 -3.64Q7.62 -3.87 7.95 -4.03Q8.28 -4.19 8.69 -4.19Q9.16 -4.19 9.54 -3.97Q9.93 -3.76 10.17 -3.33Q10.42 -2.9 10.42 -2.24Q10.42 -1.45 10.09 -0.92Q9.75 -0.39 9.23 -0.13Q8.7 0.14 8.14 0.14ZM5.78 0.06Q5.73 0.07 5.71 0.03Q5.69 -0.02 5.72 -0.03Q5.99 -0.2 6.13 -0.43Q6.27 -0.66 6.27 -1.08V-6.22Q6.27 -6.57 6.2 -6.74Q6.13 -6.91 5.95 -6.91Q5.8 -6.91 5.53 -6.78Q5.49 -6.77 5.47 -6.84Q5.44 -6.9 5.46 -6.91L6.92 -7.6Q6.95 -7.61 6.97 -7.61Q7.01 -7.61 7.07 -7.57Q7.12 -7.53 7.12 -7.5V-0.56Z`;

function Perforated({ id, children }: { id: string; children: ReactNode }): ReactNode {
  return (
    <>
      <defs>
        <mask id={id} maskUnits="userSpaceOnUse">
          <rect x={5.1} y={2.1} width={53.8} height={59.8} fill="#fff" />
          {perforationHoles(8, 5, 48, 54, 4.6).map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r={1.9} fill="#000" />
          ))}
        </mask>
      </defs>
      <g mask={`url(#${id})`}>{children}</g>
    </>
  );
}

const domId = (raw: string): string => `pb-mark${raw.replace(/[^a-zA-Z0-9_-]/g, '')}`;

export interface StampProps {
  /** Width and height in pixels. */
  size?: number;
  /** The drawing: small (16 to 32px) or standard (48px and up). */
  drawing?: 'small' | 'standard';
  /** A name for a screen reader; without one the stamp is decoration. */
  label?: string;
}

/** The product's mark: a perforated stamp of the sun on the water. */
export function Stamp({
  size = 20,
  drawing = size >= 48 ? 'standard' : 'small',
  label,
}: StampProps): ReactNode {
  const id = domId(useId());
  const small = drawing === 'small';
  return (
    <svg
      className="pb-mark"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      focusable="false"
      {...(label === undefined ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
    >
      <Perforated id={id}>
        <rect x={8} y={5} width={48} height={54} fill={MARK.ink} />
        <rect
          x={13}
          y={10}
          width={38}
          height={44}
          fill="none"
          stroke={MARK.brass}
          strokeWidth={small ? 1.4 : 0.9}
        />
        {small ? (
          <>
            <path d="M20.5 38A11.5 11.5 0 0 1 43.5 38Z" fill={MARK.brass} />
            <path
              d={wavePath(15, 49, 43, 1.6, 11, 0)}
              fill="none"
              stroke={MARK.paper}
              strokeWidth={2.6}
              strokeLinecap="round"
            />
            <path
              d={wavePath(15, 49, 49, 1.6, 11, 1.2)}
              fill="none"
              stroke={MARK.paper}
              strokeWidth={2.6}
              strokeLinecap="round"
            />
          </>
        ) : (
          <>
            <path d="M23 40A9 9 0 0 1 41 40Z" fill={MARK.brass} />
            <path d="M15 40H49" stroke={MARK.brass} strokeWidth={0.5} />
            {[0, 1, 2].map((i) => (
              <path
                key={i}
                d={wavePath(
                  14.5,
                  49.5,
                  [43.6, 47.6, 51.2][i] ?? 0,
                  0.6 + 0.25 * i,
                  11.5 + 2.5 * i,
                  i,
                )}
                fill="none"
                stroke={MARK.paper}
                strokeWidth={[1.5, 1.8, 2][i] ?? 1.5}
                strokeLinecap="round"
              />
            ))}
            <path d={PB} transform="translate(15.2 20.6)" fill={MARK.brass} />
          </>
        )}
      </Perforated>
    </svg>
  );
}

/** The colour a picture's role stands for ("@paper" is the stamp's own paper); any other value is a colour already. */
const roleColor = (role: string, paper: string): string =>
  role === '@paper'
    ? paper
    : role === '@surface'
      ? MARK.paper
      : role === '@brassLight'
        ? MARK.brassLight
        : role === '@lakeLight'
          ? MARK.lakeLight
          : role;

function Picture({ nodes, paper }: { nodes: readonly PictureNode[]; paper: string }): ReactNode {
  return nodes.map((n, i) => {
    const props: Record<string, string | number> = { key: i };
    for (const [k, v] of Object.entries(n.a))
      props[k] = typeof v === 'string' && v.startsWith('@') ? roleColor(v, paper) : v;
    return createElement(
      n.tag,
      props,
      n.c === undefined ? undefined : <Picture nodes={n.c} paper={paper} />,
    );
  });
}

export interface FundStampProps {
  picture: PictureKind;
  /** The vintage, printed as the stamp's value from 48px up. */
  vintage: number | null;
  size?: number;
  label?: string;
}

/** A fund's stamp: paper and picture by the vehicle's kind, its vintage as the value. */
export function FundStamp({ picture, vintage, size = 24, label }: FundStampProps): ReactNode {
  const id = domId(useId());
  const paper = PICTURE_PAPER[picture];
  const clip = `${id}-clip`;
  return (
    <svg
      className="pb-mark"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      focusable="false"
      {...(label === undefined ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
    >
      <defs>
        <clipPath id={clip}>
          <rect x={13} y={10} width={38} height={44} />
        </clipPath>
      </defs>
      <Perforated id={id}>
        <rect x={8} y={5} width={48} height={54} fill={paper} />
        {picture === 'plain' ? null : (
          <g clipPath={`url(#${clip})`}>
            <g transform="translate(15 13) scale(0.5312)">
              <Picture nodes={PICTURES[picture]} paper={paper} />
            </g>
          </g>
        )}
        <rect
          x={13}
          y={10}
          width={38}
          height={44}
          fill="none"
          stroke={MARK.brassLight}
          strokeWidth={0.9}
        />
        {/* The value fills the band under the picture: 6px at 48px (decision 0029). */}
        {vintage !== null && size >= 48 ? (
          <text
            x={49.2}
            y={53}
            textAnchor="end"
            fontSize={8}
            fontWeight={600}
            letterSpacing={0.16}
            fill={MARK.paper}
            style={{ fontFamily: 'var(--pb-font-ui)' }}
          >
            {vintage}
          </text>
        ) : null}
      </Perforated>
    </svg>
  );
}
