import { createLightTheme } from '@fluentui/react-components';
import type { BrandVariants, Theme } from '@fluentui/react-components';
import brand from '../../../../config/brand.json';
import { scaled } from '../lib/units.js';

const BLACK: [number, number, number] = [0, 0, 0];

/**
 * Tokens come from config/brand.json (docs/06). Nothing in the UI hard-codes a color. The app
 * reads two of them a step darker than the brand writes them, so that secondary words and lines
 * are plain to see for everybody (decision 0045); a report file keeps the brand's own.
 */
export const tokens = {
  ...brand.colors,
  ui: {
    ...brand.colors.ui,
    muted: shade(brand.colors.ui.muted, 0.16), // #484f5a  secondary words (7.2:1 on bg)
    border: shade(brand.colors.ui.border, 0.13), // #bdb6aa  rules and frames (1.75:1 on bg)
  },
};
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

const PAGE = hexToRgb(tokens.ui.bg); // tints move toward ui.bg, never toward a literal white

/**
 * A 16-step brand ramp around the primary color, darker at 10 and lighter at 160, as Fluent
 * expects. The light steps move toward the page as every tint does: toward white, navy gives the
 * cool greys the brand's palette replaced (decision 0036). Step 160 is the selected row's tint.
 */
export function brandRamp(primary: string): BrandVariants {
  const steps = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160] as const;
  const ramp = {} as Record<(typeof steps)[number], string>;
  for (const step of steps) {
    // 80 is the primary itself; below mixes toward black, above toward the page.
    const t = (step - 80) / 80;
    ramp[step] =
      t === 0 ? primary : t < 0 ? mix(primary, BLACK, -t * 0.85) : mix(primary, PAGE, t * 0.92);
  }
  return ramp;
}

/** Mix toward the page background. */
export function tint(hex: string, amount: number): string {
  return mix(hex, PAGE, amount);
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
  primaryDeep: shade(tokens.brand.primary, 0.2), // #152335  Fluent's pressed inverted ground, nothing else
  primaryTint4: tint(tokens.brand.primary, 0.96), // #eae7e0  row and nav hover, notice wash
  primaryTint8: tint(tokens.brand.primary, 0.92), // #e2dfda  selected row, key chip, brand badge
  primaryTint12: tint(tokens.brand.primary, 0.88), // #d9d8d3  pressed states
  accentTint10: tint(tokens.brand.accent, 0.9), // #e4e4e1  accent badge background
  accentInk: shade(tokens.brand.accent, 0.38), // #385268  links, and the only accent used as text (7.11:1 on bg)
  sandPale: tint(tokens.brand.sand, 0.5), // #efe9df  nothing paints it
  sandEdge: shade(tokens.brand.sand, 0.08), // #d7d1c5  nothing paints it
  sky: tint(tokens.brand.accent, 0.86), // #dee0de  nothing paints it (the tests pin it)
  sea: tint(tokens.brand.accent, 0.72), // #c8d1d5  nothing paints it
  seaDeep: tint(tokens.brand.primary, 0.78), // #c3c4c3  nothing paints it
  surface2: tint(tokens.ui.text, 0.97), // #ece9e2  empty-state and disabled fills, never the page
  hairline: tint(tokens.ui.border, 0.4), // #d3cdc2  rules inside tables and lists
  borderStrong: shade(tokens.ui.border, 0.12), // #a6a096  hovered input borders
  mutedStrong: shade(tokens.ui.muted, 0.18), // #3b414a  secondary text on any tinted surface
  goodInk: shade(tokens.status.good, 0.2), // #2a5840  good as text
  goodTint: tint(tokens.status.good, 0.92), // #e4e5db
  watchInk: shade(tokens.status.watch, 0.42), // #6a4612  watch as text (raw watch is 3.17:1)
  watchTint: tint(tokens.status.watch, 0.92), // #eee6d7
  badInk: shade(tokens.status.bad, 0.16), // #85362b  bad as text
  badTint: tint(tokens.status.bad, 0.92), // #ece1d9
  // Brass is jewellery (decision 0036): the raw value is 2.58:1 on the page, so it is never a
  // line of state or text as it is. The line is under the current tab and the current step.
  brassLine: shade(tokens.brand.brass, 0.13), // #9c7e4d  3.33:1 on the page, 3.63 on the card
  brassInk: shade(tokens.brand.brass, 0.48), // #5d4b2e  the current step's state word (7.29:1 on bg)
  quietInk: tint(tokens.ui.muted, 0.25), // #73777d  a word that cannot be used now (4.28:1 on the card)
} as const;

/**
 * The two shadows of what floats over the page: the navy and the text colour at low strength,
 * never a black. Fluent's menus and popovers take them (createTheme), and the grid's (lib/grid.ts).
 */
export const shadows = {
  raised: `0 2px 6px rgba(${rgbTriplet(tokens.ui.text)}, 0.06), 0 6px 16px -8px rgba(${rgbTriplet(tokens.brand.primary)}, 0.16)`,
  overlay: `0 12px 32px -12px rgba(${rgbTriplet(tokens.brand.primary)}, 0.28), 0 2px 6px rgba(${rgbTriplet(tokens.ui.text)}, 0.06)`,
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

/**
 * Fluent's neutral slots, each on one of the tokens above (decision 0036). createLightTheme brings
 * cool greys on a white ground; here a control, a dialog and a menu stand on the card, their
 * states are the primary's tints, and a word on the brand's navy is the page colour. No slot keeps
 * a colour of Fluent's own: lib/theme.test.ts holds every neutral and brand slot to a token.
 */
function neutralSlots(): Partial<Theme> {
  const text = tokens.ui.text;
  const muted = tokens.ui.muted;
  const strong = derived.mutedStrong;
  const page = tokens.ui.bg;
  const card = tokens.ui.card;
  const hover = derived.primaryTint4;
  const selected = derived.primaryTint8;
  const pressed = derived.primaryTint12;
  const fill = derived.surface2; // empty and disabled fills
  const quiet = derived.quietInk; // a disabled word: quieter, and still one that can be read
  const t = rgbTriplet(text);
  const c = rgbTriplet(card);
  const g = rgbTriplet(page);
  return {
    colorNeutralForeground1: text,
    colorNeutralForeground1Hover: text,
    colorNeutralForeground1Pressed: text,
    colorNeutralForeground1Selected: text,
    colorNeutralForeground1Static: text,
    colorNeutralForeground2: strong,
    colorNeutralForeground2Hover: text,
    colorNeutralForeground2Pressed: text,
    colorNeutralForeground2Selected: text,
    colorNeutralForeground2Link: strong,
    colorNeutralForeground2LinkHover: text,
    colorNeutralForeground2LinkPressed: text,
    colorNeutralForeground2LinkSelected: text,
    colorNeutralForeground3: muted,
    colorNeutralForeground3Hover: strong,
    colorNeutralForeground3Pressed: strong,
    colorNeutralForeground3Selected: strong,
    colorNeutralForeground4: muted, // a placeholder: 7.86:1 on the card
    colorNeutralForeground5: muted,
    colorNeutralForeground5Hover: text,
    colorNeutralForeground5Pressed: text,
    colorNeutralForeground5Selected: text,
    colorNeutralForegroundDisabled: quiet,
    colorNeutralForegroundOnBrand: page, // limestone on navy, 12.35:1
    colorNeutralForegroundStaticInverted: page,
    colorNeutralForegroundInverted: page,
    colorNeutralForegroundInvertedHover: page,
    colorNeutralForegroundInvertedPressed: page,
    colorNeutralForegroundInvertedSelected: page,
    colorNeutralForegroundInverted2: page,
    colorNeutralForegroundInvertedLink: page,
    colorNeutralForegroundInvertedLinkHover: page,
    colorNeutralForegroundInvertedLinkPressed: page,
    colorNeutralForegroundInvertedLinkSelected: page,
    colorNeutralForegroundInvertedDisabled: `rgba(${g}, 0.4)`,

    colorNeutralBackground1: card,
    colorNeutralBackground1Hover: hover,
    colorNeutralBackground1Pressed: pressed,
    colorNeutralBackground1Selected: selected,
    colorNeutralBackground2: fill,
    colorNeutralBackground2Hover: selected,
    colorNeutralBackground2Pressed: pressed,
    colorNeutralBackground2Selected: selected,
    colorNeutralBackground3: fill,
    colorNeutralBackground3Hover: selected,
    colorNeutralBackground3Pressed: pressed,
    colorNeutralBackground3Selected: selected,
    colorNeutralBackground4: tokens.brand.sand,
    colorNeutralBackground4Hover: fill,
    colorNeutralBackground4Pressed: selected,
    colorNeutralBackground4Selected: card,
    colorNeutralBackground5: selected,
    colorNeutralBackground5Hover: fill,
    colorNeutralBackground5Pressed: pressed,
    colorNeutralBackground5Selected: card,
    colorNeutralBackground6: pressed,
    colorNeutralBackground7Hover: selected,
    colorNeutralBackground7Pressed: pressed,
    colorNeutralBackground8: card,
    colorNeutralBackgroundInverted: text,
    colorNeutralBackgroundInvertedHover: text,
    colorNeutralBackgroundInvertedPressed: derived.primaryDeep,
    colorNeutralBackgroundInvertedSelected: text,
    colorNeutralBackgroundStatic: text,
    colorNeutralBackgroundAlpha: `rgba(${c}, 0.5)`,
    colorNeutralBackgroundAlpha2: `rgba(${c}, 0.8)`,
    colorNeutralBackgroundDisabled: fill,
    colorNeutralBackgroundDisabled2: card,
    colorNeutralBackgroundInvertedDisabled: `rgba(${g}, 0.1)`,
    colorSubtleBackgroundHover: hover,
    colorSubtleBackgroundPressed: pressed,
    colorSubtleBackgroundSelected: selected,
    colorSubtleBackgroundLightAlphaHover: `rgba(${c}, 0.7)`,
    colorSubtleBackgroundLightAlphaPressed: `rgba(${c}, 0.5)`,
    colorSubtleBackgroundInvertedHover: `rgba(${t}, 0.1)`,
    colorSubtleBackgroundInvertedPressed: `rgba(${t}, 0.3)`,
    colorSubtleBackgroundInvertedSelected: `rgba(${t}, 0.2)`,
    colorNeutralStencil1: selected, // a loading line, and the lighter band that crosses it
    colorNeutralStencil2: hover,
    colorNeutralStencil1Alpha: `rgba(${t}, 0.1)`,
    colorNeutralStencil2Alpha: `rgba(${t}, 0.05)`,
    colorBackgroundOverlay: `rgba(${t}, 0.32)`, // the dimmed page under a dialog (styles.css)
    colorScrollbarOverlay: `rgba(${t}, 0.5)`,
    colorNeutralCardBackground: card,
    colorNeutralCardBackgroundHover: card,
    colorNeutralCardBackgroundPressed: hover,
    colorNeutralCardBackgroundSelected: selected,
    colorNeutralCardBackgroundDisabled: fill,

    colorNeutralStrokeAccessible: muted, // an input's lower edge, a check box, a switch: 7.86:1 on the card
    colorNeutralStrokeAccessibleHover: strong,
    colorNeutralStrokeAccessiblePressed: strong,
    colorNeutralStroke1: tokens.ui.border,
    colorNeutralStroke1Hover: derived.borderStrong,
    colorNeutralStroke1Pressed: derived.borderStrong,
    colorNeutralStroke1Selected: derived.borderStrong,
    colorNeutralStroke2: derived.hairline,
    colorNeutralStroke3: derived.hairline,
    colorNeutralStroke4: derived.hairline,
    colorNeutralStroke4Hover: tokens.ui.border,
    colorNeutralStroke4Pressed: derived.borderStrong,
    colorNeutralStroke4Selected: derived.hairline,
    colorNeutralStrokeSubtle: derived.hairline,
    colorNeutralStrokeDisabled: tokens.ui.border,
    colorNeutralStrokeDisabled2: derived.hairline,
    colorNeutralStrokeInvertedDisabled: `rgba(${g}, 0.4)`,
    colorNeutralStrokeOnBrand: page,
    colorNeutralStrokeOnBrand2: page,
    colorNeutralStrokeOnBrand2Hover: page,
    colorNeutralStrokeOnBrand2Pressed: page,
    colorNeutralStrokeOnBrand2Selected: page,
    colorNeutralStrokeAlpha: `rgba(${t}, 0.05)`,
    colorNeutralStrokeAlpha2: `rgba(${c}, 0.2)`,
    colorStrokeFocus1: card,
    colorNeutralShadowAmbient: `rgba(${t}, 0.12)`,
    colorNeutralShadowKey: `rgba(${t}, 0.14)`,
    colorNeutralShadowAmbientLighter: `rgba(${t}, 0.06)`,
    colorNeutralShadowKeyLighter: `rgba(${t}, 0.07)`,
    colorNeutralShadowAmbientDarker: `rgba(${t}, 0.2)`,
    colorNeutralShadowKeyDarker: `rgba(${t}, 0.24)`,
  };
}

/** The kit's words and the room around them, in the reader's measure as the styles' (lib/units.ts). */
function sizes(base: Theme): Partial<Theme> {
  return Object.fromEntries(
    Object.entries(base)
      .filter(([slot]) => /^(?:fontSize|lineHeight|spacing)/.test(slot))
      .map(([slot, value]) => [slot, scaled(String(value))]),
  );
}

export function createTheme(): Theme {
  const base = createLightTheme(brandRamp(tokens.brand.primary));
  const p = rgbTriplet(tokens.brand.primary);
  const t = rgbTriplet(tokens.ui.text);
  return {
    ...base,
    ...neutralSlots(),
    ...sizes({
      ...base,
      fontSizeBase100: '11px',
      fontSizeBase300: '13px',
      lineHeightBase300: '20px',
    }),
    // A link is the accent's ink: the text is the primary's navy, and a link must still read as
    // one. Its states change the underline, not the colour (styles.css).
    colorBrandForegroundLink: derived.accentInk,
    colorBrandForegroundLinkHover: derived.accentInk,
    colorBrandForegroundLinkPressed: derived.accentInk,
    colorBrandForegroundLinkSelected: derived.accentInk,
    colorCompoundBrandStroke: tokens.brand.accent, // input and dropdown focus underline (non-text, 3.73:1 on the card)
    colorCompoundBrandStrokeHover: tokens.brand.accent,
    colorCompoundBrandStrokePressed: tokens.brand.accent,
    colorStrokeFocus2: tokens.brand.accent, // focus ring on every surface, the rail's sand included (3.07:1)
    // The brand's light slots. Fluent fills them from the light end of the ramp and a literal
    // white; here each is a token, so a component used later brings no grey of its own.
    colorBrandStroke2: derived.borderStrong,
    colorBrandStroke2Hover: tokens.ui.muted,
    colorBrandStroke2Contrast: derived.borderStrong, // a spinner's track; its tail is the primary
    colorBrandBackground2: derived.primaryTint4,
    colorBrandBackground2Hover: derived.primaryTint8,
    colorBrandBackground2Pressed: derived.primaryTint12,
    colorBrandBackgroundInverted: tokens.ui.card,
    colorBrandBackgroundInvertedHover: derived.primaryTint4,
    colorBrandBackgroundInvertedPressed: derived.primaryTint12,
    colorBrandBackgroundInvertedSelected: derived.primaryTint8,
    colorBrandForegroundInverted: tokens.ui.bg, // a brand word on the navy, as every word there
    colorBrandForegroundInvertedHover: tokens.ui.bg,
    colorBrandForegroundInvertedPressed: tokens.ui.bg,
    colorBrandShadowAmbient: `rgba(${t}, 0.3)`,
    colorBrandShadowKey: `rgba(${t}, 0.25)`,
    // A field's message under it, in the status inks and not Fluent's own reds and greens.
    colorPaletteRedForeground1: derived.badInk,
    colorPaletteRedForeground3: derived.badInk,
    colorPaletteRedBorder2: tokens.status.bad,
    colorPaletteDarkOrangeForeground1: derived.watchInk,
    colorPaletteGreenForeground1: derived.goodInk,
    // Decision 0026: square corners on controls, a little more on dialogs; body text 13px/20px as drawn.
    borderRadiusSmall: '2px',
    borderRadiusMedium: '4px',
    borderRadiusLarge: '4px',
    borderRadiusXLarge: '6px',
    shadow2: `0 1px 2px rgba(${t}, 0.06)`,
    shadow4: `0 1px 2px rgba(${t}, 0.06), 0 2px 6px rgba(${p}, 0.08)`,
    shadow8: shadows.raised,
    shadow16: shadows.overlay,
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
    ['accent-ink', derived.accentInk],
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
