import { createDarkTheme, createLightTheme } from '@fluentui/react-components';
import type { BrandVariants, Theme } from '@fluentui/react-components';
import brand from '../../../../config/brand.json';
import { scaled } from '../lib/units.js';

/** The marks' own colours and light (decision 0029). Only components/marks paints with them. */
export const marks = brand.marks;

type Rgb = readonly [number, number, number];

function hexToRgb(hex: string): Rgb {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function mix(hex: string, towards: Rgb, amount: number): string {
  const from = hexToRgb(hex);
  return `#${from
    .map((c, i) => Math.round(c + ((towards[i] ?? c) - c) * amount))
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')}`;
}

/** "r, g, b" so styles.css can write rgba(var(--pb-x-rgb), a) and still derive from brand.json. */
export function rgbTriplet(hex: string): string {
  return hexToRgb(hex).join(', ');
}

type Colours = typeof brand.colors;

/** A look as config/brand.json writes it: what it changes of the brand's colours, and its menu. */
interface LookConfig {
  key: string;
  name: string;
  about: string;
  dark: boolean;
  colors: { [Group in keyof Colours]?: Partial<Colours[Group]> };
  /** What a row under the pointer is tinted with, where the primary would not show. */
  wash?: string;
  /** Whether a card stands above the page by its shadow, or by a ring as well. */
  cards: string;
  menu: Record<
    'top' | 'foot' | 'edge' | 'name' | 'words' | 'icon' | 'label' | 'current' | 'currentIcon',
    string
  > & { wash: string };
}

const CONFIG: readonly LookConfig[] = brand.looks;

/** The looks a person can choose from (decision 0046); the first is everybody's until they do. */
export const LOOKS = CONFIG.map(({ key, name, about }) => ({ key, name, about }));
export const STANDARD_LOOK: string = LOOKS[0]?.key ?? '';

const configOf = (key: string): LookConfig => {
  const look = CONFIG.find((it) => it.key === key) ?? CONFIG[0];
  if (look === undefined) throw new Error('no look is configured');
  return look;
};

/**
 * The colours of one look (docs/06): the brand's, with what the look changes of them. The app
 * reads two of them a step stronger than they are written, so that secondary words and lines are
 * plain to see for everybody (decision 0045); a report file keeps the brand's own.
 *
 * Every other value is a formula over those. A tint moves toward the look's page, never toward a
 * literal white, and an ink moves away from it: toward black on a light page, toward white on a
 * dark one. The hex comments are what the formulas give in the standard look, for review only.
 */
function paletteFrom(look: LookConfig) {
  const colours = {
    brand: { ...brand.colors.brand, ...look.colors.brand },
    ui: { ...brand.colors.ui, ...look.colors.ui },
    status: { ...brand.colors.status, ...look.colors.status },
    chartSeries: (look.colors.chartSeries ?? brand.colors.chartSeries) as string[],
    chartMuted: look.colors.chartMuted ?? brand.colors.chartMuted,
  };
  const page = hexToRgb(colours.ui.bg);
  const far: Rgb = look.dark ? [255, 255, 255] : [0, 0, 0];
  const tint = (hex: string, amount: number): string => mix(hex, page, amount);
  const shade = (hex: string, amount: number): string => mix(hex, far, amount);

  const tokens = {
    ...colours,
    ui: {
      ...colours.ui,
      muted: shade(colours.ui.muted, 0.16), // #484f5a  secondary words (7.3:1 on the page)
      border: shade(colours.ui.border, 0.13), // #bdb6aa  rules and frames (1.77:1 on the page)
    },
  };
  // On a dark page a tint has to be stronger to be seen beside a card that is lighter than it.
  const wash = look.wash ?? tokens.brand.primary;
  const [hover, chosen, pressed, fill] = look.dark
    ? [0.14, 0.2, 0.24, 0.12]
    : [0.04, 0.08, 0.12, 0.03];
  const tone = look.dark ? 0.18 : 0.08;
  const derived = {
    primaryDeep: shade(tokens.brand.primary, 0.2), // #152335  Fluent's pressed inverted ground, nothing else
    primaryTint4: tint(wash, 1 - hover), // #ebe8e1  a row under the pointer, a notice
    primaryTint8: tint(wash, 1 - chosen), // #e3e0db  the chosen row
    primaryTint12: tint(wash, 1 - pressed), // #dad8d4  what is held down
    accentInk: shade(tokens.brand.accent, 0.38), // #385268  links, and the only accent used as text
    surface2: tint(wash, 1 - fill), // #edeae3  empty and disabled fills, never the page
    hairline: tint(tokens.ui.border, 0.55), // #dbd6cc  the rules inside tables and lists, on a card
    borderStrong: shade(tokens.ui.border, 0.12), // #a6a096  hovered input borders
    mutedStrong: shade(tokens.ui.muted, 0.18), // #3b414a  secondary text on any tinted surface
    goodInk: shade(tokens.status.good, 0.2), // #2a5840  good as text
    goodTint: tint(tokens.status.good, 1 - tone), // #e5e6dc
    watchInk: shade(tokens.status.watch, 0.42), // #6a4612  watch as text (raw watch is 3.2:1)
    watchTint: tint(tokens.status.watch, 1 - tone), // #efe6d8
    badInk: shade(tokens.status.bad, 0.16), // #85362b  bad as text
    badTint: tint(tokens.status.bad, 1 - tone), // #ede2da
    // Brass is jewellery (decision 0036): the raw value is under 3:1 on a light page, so it is
    // never a line of state or text as it is. The line is under the current tab and the current step.
    brassLine: shade(tokens.brand.brass, 0.13), // #9c7e4d  3.36:1 on the page, 3.75 on the card
    brassInk: shade(tokens.brand.brass, 0.48), // #5d4b2e  the current step's state word
    quietInk: tint(tokens.ui.muted, 0.25), // #73777e  a word that cannot be used now (4.4:1 on the card)
  };
  // What darkens: a shadow, the page behind a dialog. On a dark page the text would light it up.
  const cast = look.dark ? '0, 0, 0' : rgbTriplet(tokens.ui.text);
  const [near, wide, veil] = look.dark ? [0.4, 0.6, 0.6] : [0.06, 0.28, 0.32];
  return {
    dark: look.dark,
    tokens,
    derived,
    cast,
    veil: `rgba(${cast}, ${veil})`,
    /**
     * The shadows of what floats over the page (menus and popovers, then dialogs), and the one a
     * card rests on: the text colour at low strength, never a black on a light page.
     */
    shadows: {
      raised: `0 2px 6px rgba(${cast}, ${near}), 0 6px 16px -8px rgba(${cast}, ${wide * 0.6})`,
      overlay: `0 12px 32px -12px rgba(${cast}, ${wide}), 0 2px 6px rgba(${cast}, ${near})`,
      card:
        look.cards === 'ringed'
          ? `0 0 0 1px ${derived.hairline}, 0 10px 30px -26px rgba(${cast}, ${wide})`
          : `0 1px 2px rgba(${cast}, ${near}), 0 18px 40px -28px rgba(${cast}, ${wide})`,
    },
    /** The menu's ground from its head to its foot, its words, the washes behind an item (under the
     *  pointer, open), and how much of an icon's colour the bar it scrolls under has. */
    menu: { ...look.menu, under: 0.08, open: look.dark ? 0.14 : 0.18, bar: 0.55 },
    ramp: { page, far },
  };
}

export type Palette = ReturnType<typeof paletteFrom>;

const PALETTES = new Map(CONFIG.map((look) => [look.key, paletteFrom(look)]));

/** The colours of a look by its key; for a key nobody knows, the standard look's. */
export function paletteOf(key: string): Palette {
  const palette = PALETTES.get(configOf(key).key);
  if (palette === undefined) throw new Error(`no palette for the look "${key}"`);
  return palette;
}

/** The standard look's, for what is drawn once for everybody: the grid's names, a workbook. */
export const { tokens, derived } = paletteOf(STANDARD_LOOK);

/**
 * A 16-step brand ramp around the primary color, away from the page at 10 and near it at 160, as
 * Fluent expects. The light steps move toward the page as every tint does: toward white, navy
 * gives the cool greys the brand's palette replaced (decision 0036).
 */
export function brandRamp(primary: string, look = STANDARD_LOOK): BrandVariants {
  const steps = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160] as const;
  const { page, far } = paletteOf(look).ramp;
  const ramp = {} as Record<(typeof steps)[number], string>;
  for (const step of steps) {
    // 80 is the primary itself.
    const t = (step - 80) / 80;
    ramp[step] =
      t === 0 ? primary : t < 0 ? mix(primary, far, -t * 0.85) : mix(primary, page, t * 0.92);
  }
  return ramp;
}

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
function neutralSlots({ tokens, derived, veil, cast }: Palette): Partial<Theme> {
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
  const s = cast;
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
    colorNeutralBackground4: fill,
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
    colorBackgroundOverlay: veil, // the dimmed page under a dialog (styles.css)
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
    colorNeutralShadowAmbient: `rgba(${s}, 0.12)`,
    colorNeutralShadowKey: `rgba(${s}, 0.14)`,
    colorNeutralShadowAmbientLighter: `rgba(${s}, 0.06)`,
    colorNeutralShadowKeyLighter: `rgba(${s}, 0.07)`,
    colorNeutralShadowAmbientDarker: `rgba(${s}, 0.2)`,
    colorNeutralShadowKeyDarker: `rgba(${s}, 0.24)`,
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

/**
 * Fluent's own theme under ours. On a dark page its other colours (a palette's reds and greens)
 * come from its dark theme; the brand's slots keep the light theme's steps, where a button under
 * the pointer goes a step away from the page.
 */
function fluentBase(look: string, { tokens, dark }: Palette): Theme {
  const ramp = brandRamp(tokens.brand.primary, look);
  const light = createLightTheme(ramp);
  if (!dark) return light;
  const brands = Object.entries(light).filter(([slot]) => slot.includes('Brand'));
  return { ...createDarkTheme(ramp), ...(Object.fromEntries(brands) as Partial<Theme>) };
}

export function createTheme(look = STANDARD_LOOK): Theme {
  const palette = paletteOf(look);
  const { tokens, derived, shadows, cast } = palette;
  const base = fluentBase(look, palette);
  return {
    ...base,
    ...neutralSlots(palette),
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
    colorBrandShadowAmbient: `rgba(${cast}, 0.3)`,
    colorBrandShadowKey: `rgba(${cast}, 0.25)`,
    // A field's message under it, in the status inks and not Fluent's own reds and greens.
    colorPaletteRedForeground1: derived.badInk,
    colorPaletteRedForeground3: derived.badInk,
    colorPaletteRedBorder2: tokens.status.bad,
    colorPaletteDarkOrangeForeground1: derived.watchInk,
    colorPaletteGreenForeground1: derived.goodInk,
    // Decision 0046: round corners, as styles.css has them; body text 13px/20px as drawn.
    borderRadiusSmall: '5px',
    borderRadiusMedium: '8px',
    borderRadiusLarge: '10px',
    borderRadiusXLarge: '14px',
    shadow2: `0 1px 2px rgba(${cast}, 0.06)`,
    shadow4: `0 1px 2px rgba(${cast}, 0.06), 0 2px 6px rgba(${cast}, 0.08)`,
    shadow8: shadows.raised,
    shadow16: shadows.overlay,
    fontFamilyBase: brand.fonts.ui.join(', '),
    fontFamilyNumeric: brand.fonts.ui.join(', '),
    fontFamilyMonospace: brand.fonts.mono.join(', '),
  };
}

/** The variables of one look, as the inside of a rule. */
function variablesOf(palette: Palette): string {
  const { tokens, derived, shadows, menu } = palette;
  const values: [name: string, value: string][] = [
    ...tokens.chartSeries.map((c, i): [string, string] => [`chart-${i + 1}`, c]),
    ['chart-muted', tokens.chartMuted],
    ['brand-primary', tokens.brand.primary],
    ['brand-accent', tokens.brand.accent],
    ['brand-brass', tokens.brand.brass],
    ['bg', tokens.ui.bg],
    ['card', tokens.ui.card],
    ['text', tokens.ui.text],
    ['muted', tokens.ui.muted],
    ['border', tokens.ui.border],
    ['good', tokens.status.good],
    ['watch', tokens.status.watch],
    ['bad', tokens.status.bad],
    ['font-ui', brand.fonts.ui.join(', ')],
    ['font-display', brand.fonts.display.join(', ')],
    ['font-mono', brand.fonts.mono.join(', ')],
    ...Object.entries(derived).map(([k, v]): [string, string] => [cssName(k), v]),
    // As channels, for a wash at the strength a rule says; the walk drawn over the demo reads them too.
    ['primary-rgb', rgbTriplet(tokens.brand.primary)],
    ['accent-rgb', rgbTriplet(tokens.brand.accent)],
    ['accent-ink-rgb', rgbTriplet(derived.accentInk)],
    ['bg-rgb', rgbTriplet(tokens.ui.bg)],
    ['text-rgb', rgbTriplet(tokens.ui.text)],
    ['good-rgb', rgbTriplet(tokens.status.good)],
    ['watch-rgb', rgbTriplet(tokens.status.watch)],
    ['bad-rgb', rgbTriplet(tokens.status.bad)],
    // What darkens, at the strength a rule says: a shadow, the edge of a table that scrolls.
    ['shade-rgb', palette.cast],
    ['veil', palette.veil],
    ['shadow-raised', shadows.raised],
    ['shadow-overlay', shadows.overlay],
    ['shadow-card', shadows.card],
    // A logo was drawn for paper or for ink, and no look changes which.
    ['paper', paletteOf(STANDARD_LOOK).tokens.ui.bg],
    ['ink', paletteOf(STANDARD_LOOK).tokens.ui.text],
    ['menu-top', menu.top],
    ['menu-foot', menu.foot],
    ['menu-edge', menu.edge],
    ['menu-name', menu.name],
    ['menu-words', menu.words],
    ['menu-icon', menu.icon],
    ['menu-label', menu.label],
    ['menu-current', menu.current],
    ['menu-current-icon', menu.currentIcon],
    ['menu-bar', `rgba(${rgbTriplet(menu.icon)}, ${menu.bar})`],
    ['menu-under', `rgba(${rgbTriplet(menu.words)}, ${menu.under})`],
    ['menu-open', `rgba(${rgbTriplet(menu.wash)}, ${menu.open})`],
  ];
  return values.map(([name, value]) => `--pb-${name}:${value};`).join('');
}

/** The inside of `:root` for one look: its variables, and what the browser draws by itself. */
const rootOf = (palette: Palette): string =>
  `color-scheme:${palette.dark ? 'dark' : 'light'};${variablesOf(palette)}`;

/**
 * CSS custom properties so feature-scoped styles can use the same tokens. Paper is white whatever
 * the screen is, so another look than the standard one is for the screen only; the kit's own
 * variables, which stand on an element of the page, go back to the standard on paper too.
 */
export function cssVariables(look = STANDARD_LOOK): string {
  const standard = `:root{${rootOf(paletteOf(STANDARD_LOOK))}}`;
  const palette = paletteOf(look);
  if (palette === paletteOf(STANDARD_LOOK)) return standard;
  const kit = Object.entries(createTheme())
    .map(([slot, value]) => `--${slot}:${String(value)} !important;`)
    .join('');
  return `${standard}@media screen{:root{${rootOf(palette)}}}@media print{[class*='fui-FluentProvider']{${kit}}}`;
}
