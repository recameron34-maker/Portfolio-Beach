import { createLightTheme } from '@fluentui/react-components';
import type { BrandVariants, Theme } from '@fluentui/react-components';
import brand from '../../../../config/brand.json';

/** Tokens come from config/brand.json (docs/06). Nothing in the UI hard-codes a color. */
export const tokens = brand.colors;
/** The marks' own colours and light (decision 0029). Only components/marks paints with them. */
export const marks = brand.marks;

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function mix(hex: string, towards: [number, number, number], amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const ch = (c: number, t: number) => Math.round(c + (t - c) * amount);
  return `#${[ch(r, towards[0]), ch(g, towards[1]), ch(b, towards[2])].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** A 16-step brand ramp around the primary color, darker at 10 and lighter at 160, as Fluent expects. */
export function brandRamp(primary: string): BrandVariants {
  const steps = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160] as const;
  const ramp = {} as Record<(typeof steps)[number], string>;
  for (const step of steps) {
    // 80 is the primary itself; below mixes toward black, above toward white.
    const t = (step - 80) / 80;
    ramp[step] =
      t === 0
        ? primary
        : t < 0
          ? mix(primary, [0, 0, 0], -t * 0.85)
          : mix(primary, [255, 255, 255], t * 0.92);
  }
  return ramp;
}

const WHITE = hexToRgb(tokens.ui.bg); // tints move toward ui.bg, never toward a literal white
const BLACK: [number, number, number] = [0, 0, 0];

/** Mix toward the page background. */
export function tint(hex: string, amount: number): string {
  return mix(hex, WHITE, amount);
}
/** Mix toward black. */
export function shade(hex: string, amount: number): string {
  return mix(hex, BLACK, amount);
}
/** "r, g, b" so styles.css can write rgba(var(--pb-x-rgb), a) and still derive from brand.json. */
export function rgbTriplet(hex: string): string {
  return hexToRgb(hex).join(', ');
}

/**
 * Derived tokens (docs/06 addendum): every value is a formula over config/brand.json.
 * The hex comments are what the formulas produce today, for review only; the formulas govern.
 */
export const derived = {
  primaryDeep: shade(tokens.brand.primary, 0.2), // #152335  nothing paints it (the tests pin it)
  primaryTint4: tint(tokens.brand.primary, 0.96), // #eae7e0  row and nav hover, notice wash
  primaryTint8: tint(tokens.brand.primary, 0.92), // #e2dfda  selected row, key chip, brand badge
  primaryTint12: tint(tokens.brand.primary, 0.88), // #d9d8d3  pressed states
  accentTint10: tint(tokens.brand.accent, 0.9), // #e4e4e1  accent badge background
  accentInk: shade(tokens.brand.accent, 0.3), // #3f5d76  links, and the only accent used as text (6.03:1 on bg)
  sandPale: tint(tokens.brand.sand, 0.5), // #efe9df  nothing paints it
  sandEdge: shade(tokens.brand.sand, 0.08), // #d7d1c5  nothing paints it
  sky: tint(tokens.brand.accent, 0.86), // #dee0de  nothing paints it (the tests pin it)
  sea: tint(tokens.brand.accent, 0.72), // #c8d1d5  nothing paints it
  seaDeep: tint(tokens.brand.primary, 0.78), // #c3c4c3  nothing paints it
  surface2: tint(tokens.ui.text, 0.97), // #ece9e2  empty-state and disabled fills, never the page
  hairline: tint(tokens.ui.border, 0.4), // #e3ddd1  rules inside tables and lists
  borderStrong: shade(tokens.ui.border, 0.12), // #bfb8ac  hovered input borders
  mutedStrong: shade(tokens.ui.muted, 0.18), // #474d58  secondary text on any tinted surface
  goodInk: shade(tokens.status.good, 0.15), // #2d5e44  good as text
  goodTint: tint(tokens.status.good, 0.92), // #e4e5db
  watchInk: shade(tokens.status.watch, 0.25), // #895b17  watch as text (raw watch is 3.17:1)
  watchTint: tint(tokens.status.watch, 0.92), // #eee6d7
  badInk: shade(tokens.status.bad, 0.1), // #8e3a2e  bad as text
  badTint: tint(tokens.status.bad, 0.92), // #ece1d9
  // Brass is jewellery (decision 0036): the raw value is 2.58:1 on the page, so it is never a
  // line of state or text as it is. The line is under the current tab and the current step.
  brassLine: shade(tokens.brand.brass, 0.13), // #9c7e4d  3.33:1 on the page, 3.63 on the card
  brassInk: shade(tokens.brand.brass, 0.34), // #76603b  the current step's state word (5.22:1 on bg)
} as const;

/** primaryTint4 -> primary-tint-4, surface2 -> surface-2, goodInk -> good-ink. */
export function cssName(key: string): string {
  return key
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .replace(/([a-zA-Z])(\d)/g, '$1-$2')
    .toLowerCase();
}

/** WCAG 2.x relative luminance contrast ratio between two hex colours. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string): number => {
    const [r, g, b2] = hexToRgb(hex).map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b2;
  };
  const la = lum(a);
  const lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export function createTheme(): Theme {
  const base = createLightTheme(brandRamp(tokens.brand.primary));
  const p = rgbTriplet(tokens.brand.primary);
  const t = rgbTriplet(tokens.ui.text);
  return {
    ...base,
    colorNeutralForeground1: tokens.ui.text,
    colorNeutralForeground2: derived.mutedStrong,
    colorNeutralForeground3: tokens.ui.muted,
    colorNeutralStroke1: tokens.ui.border,
    colorNeutralStroke1Hover: derived.borderStrong,
    colorNeutralStroke2: derived.hairline,
    colorNeutralBackground1: tokens.ui.bg,
    colorNeutralBackground1Hover: derived.primaryTint4,
    colorNeutralBackground2: derived.surface2,
    colorNeutralBackground3: derived.surface2,
    colorSubtleBackgroundHover: derived.primaryTint4,
    colorBrandForegroundLink: tokens.brand.primary,
    colorCompoundBrandStroke: tokens.brand.accent, // input and dropdown focus underline (non-text, 4.45:1)
    colorCompoundBrandStrokeHover: tokens.brand.accent,
    colorStrokeFocus2: tokens.brand.accent, // focus ring on every surface, the rail's grey included
    // Decision 0026: square corners on controls, a little more on dialogs; body text 13px/20px.
    borderRadiusSmall: '2px',
    borderRadiusMedium: '4px',
    borderRadiusLarge: '4px',
    borderRadiusXLarge: '6px',
    fontSizeBase300: '13px',
    lineHeightBase300: '20px',
    shadow2: `0 1px 2px rgba(${t}, 0.06)`,
    shadow4: `0 1px 2px rgba(${t}, 0.06), 0 2px 6px rgba(${p}, 0.08)`,
    shadow8: `0 2px 6px rgba(${t}, 0.06), 0 6px 16px -8px rgba(${p}, 0.16)`,
    shadow16: `0 12px 32px -12px rgba(${p}, 0.28), 0 2px 6px rgba(${t}, 0.06)`,
    fontFamilyBase: brand.fonts.ui.join(', '),
    fontFamilyNumeric: brand.fonts.ui.join(', '),
    fontFamilyMonospace: brand.fonts.mono.join(', '),
  };
}

/** CSS custom properties so feature-scoped styles can use the same tokens. */
export function cssVariables(): string {
  const chart = tokens.chartSeries.map((c, i) => `--pb-chart-${i + 1}:${c};`).join('');
  const base = `--pb-chart-muted:${tokens.chartMuted};--pb-brand-primary:${tokens.brand.primary};--pb-brand-accent:${tokens.brand.accent};--pb-brand-sand:${tokens.brand.sand};--pb-brand-brass:${tokens.brand.brass};--pb-bg:${tokens.ui.bg};--pb-card:${tokens.ui.card};--pb-text:${tokens.ui.text};--pb-muted:${tokens.ui.muted};--pb-border:${tokens.ui.border};--pb-good:${tokens.status.good};--pb-watch:${tokens.status.watch};--pb-bad:${tokens.status.bad};--pb-font-ui:${brand.fonts.ui.join(', ')};--pb-font-display:${brand.fonts.display.join(', ')};--pb-font-mono:${brand.fonts.mono.join(', ')};`;
  const extra = Object.entries(derived)
    .map(([k, v]) => `--pb-${cssName(k)}:${v};`)
    .join('');
  const rgb: [string, string][] = [
    ['primary', tokens.brand.primary],
    ['accent', tokens.brand.accent],
    ['sand', tokens.brand.sand],
    ['bg', tokens.ui.bg],
    ['text', tokens.ui.text],
    ['good', tokens.status.good],
    ['watch', tokens.status.watch],
    ['bad', tokens.status.bad],
  ];
  const triplets = rgb.map(([k, v]) => `--pb-${k}-rgb:${rgbTriplet(v)};`).join('');
  return `:root{${chart}${base}${extra}${triplets}}`;
}
