import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  brandRamp,
  contrastRatio,
  createTheme,
  cssName,
  cssVariables,
  derived,
  rgbTriplet,
  tokens,
} from '../app/theme.js';

describe('theme tokens (docs/06)', () => {
  it('builds a 16-step ramp with the primary at step 80 and lighter steps above it', () => {
    const ramp = brandRamp(tokens.brand.primary);
    expect(Object.keys(ramp)).toHaveLength(16);
    expect(ramp[80]).toBe(tokens.brand.primary);
    expect(ramp[160]).not.toBe(ramp[10]);
    expect(ramp[10]).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('lightens the ramp toward the page, never toward a literal white (decision 0036)', () => {
    const ramp = brandRamp(tokens.brand.primary);
    // The lightest step is the primary at 8% over the page: the selected row's tint.
    expect(ramp[160]).toBe(derived.primaryTint8);
    const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const page = channels(tokens.ui.bg);
    // White lifts the blue above the page's own, which is how a cool grey comes back.
    for (const step of [90, 100, 110, 120, 130, 140, 150, 160] as const)
      channels(ramp[step]).forEach((c, i) =>
        expect(c, `step ${step}`).toBeLessThanOrEqual(page[i] ?? 0),
      );
  });
  it('exposes every brand token as a CSS variable', () => {
    const css = cssVariables();
    expect(css).toContain(`--pb-brand-primary:${tokens.brand.primary}`);
    expect(css).toContain(`--pb-bad:${tokens.status.bad}`);
    expect(css).toContain('--pb-font-mono:');
  });
});

describe('derived tokens and contrast (docs/06 addendum)', () => {
  it('derives every extra token as a six-digit hex and emits it as a CSS variable', () => {
    const css = cssVariables();
    for (const [k, v] of Object.entries(derived)) {
      expect(v).toMatch(/^#[0-9a-f]{6}$/);
      expect(css).toContain(`--pb-${cssName(k)}:${v}`);
    }
    expect(css).toContain(`--pb-primary-rgb:`);
    expect(cssName('primaryTint4')).toBe('primary-tint-4');
    expect(cssName('surface2')).toBe('surface-2');
  });

  it('keeps every word easy to read: 7:1 on the page and the card, 6:1 on a tint (docs/06, decision 0045)', () => {
    const bg = tokens.ui.bg;
    const card = tokens.ui.card;
    const sand = tokens.brand.sand;
    const text: [string, string][] = [
      [tokens.ui.text, bg],
      [tokens.ui.muted, bg],
      [tokens.brand.primary, bg],
      [bg, tokens.brand.primary],
      [bg, derived.primaryDeep],
      [derived.accentInk, bg],
      [derived.accentInk, derived.accentTint10],
      [derived.goodInk, derived.goodTint],
      [derived.watchInk, derived.watchTint],
      [derived.badInk, derived.badTint],
      [derived.goodInk, bg],
      [derived.watchInk, bg],
      [derived.badInk, bg],
      [tokens.brand.primary, derived.primaryTint8],
      [derived.mutedStrong, derived.primaryTint4],
      [tokens.ui.text, derived.sandPale],
      [tokens.brand.primary, derived.sandPale],
      [derived.mutedStrong, derived.sandPale],
      [tokens.brand.primary, tokens.brand.sand],
      [derived.mutedStrong, derived.surface2],
      [tokens.brand.primary, derived.sky],
      [tokens.brand.primary, derived.sea],
      [tokens.brand.primary, derived.seaDeep],
      // The card (dialogs, menus, inputs, the current navigation item) and the sand (the rail).
      [tokens.ui.text, card],
      [tokens.ui.muted, card],
      [derived.mutedStrong, card],
      [derived.accentInk, card],
      [tokens.ui.text, sand],
      [tokens.ui.muted, sand],
      [derived.mutedStrong, sand],
      [derived.accentInk, sand],
      // A link is the accent's ink, on a hovered and on a selected row too.
      [derived.accentInk, derived.primaryTint4],
      [derived.accentInk, derived.primaryTint8],
      // A status word in a row under the pointer, and in the selected row.
      [derived.goodInk, derived.primaryTint4],
      [derived.watchInk, derived.primaryTint4],
      [derived.badInk, derived.primaryTint4],
      [derived.goodInk, derived.primaryTint8],
      [derived.watchInk, derived.primaryTint8],
      [derived.badInk, derived.primaryTint8],
      [tokens.ui.text, derived.primaryTint8],
      // The brass ink: the state word under the current step.
      [derived.brassInk, bg],
      [derived.brassInk, sand],
      [derived.brassInk, card],
      // A status word on the sand.
      [derived.goodInk, sand],
      [derived.watchInk, sand],
      [derived.badInk, sand],
    ];
    // 7:1 is the enhanced level of the guidelines, meant for eyes that see less contrast.
    for (const [a, b] of text)
      expect(contrastRatio(a, b), `${a} on ${b}`).toBeGreaterThanOrEqual(
        b === bg || b === card ? 7 : 6,
      );
    const nonText: [string, string][] = [
      [tokens.brand.accent, bg],
      [tokens.brand.accent, card],
      [tokens.brand.accent, sand], // the focus ring on the rail
      [bg, tokens.brand.primary],
      // The brass line under the current tab and the current step.
      [derived.brassLine, bg],
      [derived.brassLine, card],
    ];
    for (const [a, b] of nonText)
      expect(contrastRatio(a, b), `${a} on ${b}`).toBeGreaterThanOrEqual(3);
  });

  it('documents the pairs the stylesheet forbids', () => {
    expect(contrastRatio(tokens.brand.accent, tokens.ui.bg)).toBeLessThan(4.5); // accent is never text
    expect(contrastRatio(tokens.status.watch, tokens.ui.bg)).toBeLessThan(4.5); // raw watch is never text
    // Raw brass is neither text nor a line of state: the line and the ink are deepened from it,
    // and the line stays off the sand.
    expect(contrastRatio(tokens.brand.brass, tokens.ui.bg)).toBeLessThan(3);
    expect(contrastRatio(tokens.brand.brass, tokens.ui.card)).toBeLessThan(3);
    expect(contrastRatio(derived.brassLine, tokens.ui.bg)).toBeLessThan(4.5); // the line is never text
    expect(contrastRatio(derived.brassLine, tokens.brand.sand)).toBeLessThan(3);
    // A value inside a stacked bar: on some series colours neither the page nor the text colour
    // reaches 4.5:1, so no figure stands inside a bar (StackedBars prints the total past its tip).
    const bestOnSeries = Math.min(
      ...tokens.chartSeries.map((c) =>
        Math.max(contrastRatio(tokens.ui.bg, c), contrastRatio(tokens.ui.text, c)),
      ),
    );
    expect(bestOnSeries).toBeLessThan(4.5);
    expect(contrastRatio(tokens.ui.text, tokens.ui.bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('lets muted text stand on the page, the sand and the card, and the stronger muted on every tint (docs/06)', () => {
    // The app reads the brand's muted a step darker (decision 0045); on a tint, secondary text
    // stays the stronger muted.
    for (const surface of [tokens.ui.bg, tokens.brand.sand, tokens.ui.card])
      expect(contrastRatio(tokens.ui.muted, surface), surface).toBeGreaterThanOrEqual(6);
    for (const tinted of [
      derived.primaryTint4,
      derived.primaryTint8,
      derived.primaryTint12,
      derived.accentTint10,
      derived.goodTint,
      derived.watchTint,
      derived.badTint,
      derived.surface2,
    ])
      expect(contrastRatio(derived.mutedStrong, tinted), tinted).toBeGreaterThanOrEqual(7);
  });

  it('draws lines that can be seen, and a disabled word that can still be read (decision 0045)', () => {
    expect(contrastRatio(tokens.ui.border, tokens.ui.bg)).toBeGreaterThanOrEqual(1.7);
    expect(contrastRatio(derived.hairline, tokens.ui.bg)).toBeGreaterThanOrEqual(1.35);
    expect(contrastRatio(derived.borderStrong, tokens.ui.bg)).toBeGreaterThanOrEqual(2);
    const quiet = createTheme().colorNeutralForegroundDisabled;
    expect(contrastRatio(quiet, tokens.ui.card)).toBeGreaterThanOrEqual(4);
    // Quieter than a word that can be used.
    expect(contrastRatio(quiet, tokens.ui.card)).toBeLessThan(
      contrastRatio(tokens.ui.muted, tokens.ui.card) - 2,
    );
  });

  it('gives every chart series 3:1 against the page, the sand and the card', () => {
    for (const series of tokens.chartSeries)
      for (const surface of [tokens.ui.bg, tokens.brand.sand, tokens.ui.card])
        expect(contrastRatio(series, surface), `${series} on ${surface}`).toBeGreaterThanOrEqual(3);
  });
});

describe('the focus ring on a navigation item (decision 0036)', () => {
  /** The web app's src folder, whether the tests run from the repository root or from apps/web. */
  const src = [resolve('apps/web/src'), resolve('src')].find((dir) =>
    existsSync(join(dir, 'styles.css')),
  );
  const css = readFileSync(join(src ?? '', 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  /** `over` laid on `ground` at `alpha`, as a hex. */
  const laid = (over: string, ground: string, alpha: number): string => {
    const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
    return `#${[0, 1, 2]
      .map((i) =>
        Math.round(channel(ground, i) + (channel(over, i) - channel(ground, i)) * alpha)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')}`;
  };

  it('is never drawn on the hover fill: a focused item keeps the sand under its ring', () => {
    // The hover is the primary laid over the sand at 8%, and the ring sits on the item's own edge.
    const hover =
      /\.pb-nav-item:hover \{\s*background: rgba\(var\(--pb-primary-rgb\), ([\d.]+)\);/.exec(css);
    const alpha = Number(hover?.[1]);
    expect(alpha).toBeGreaterThan(0);
    const fill = laid(tokens.brand.primary, tokens.brand.sand, alpha);
    // On that fill the ring is under the 3:1 a focus ring needs, so the fill leaves while the
    // keyboard is on the item; the current item stands on the card and keeps it.
    expect(contrastRatio(tokens.brand.accent, fill)).toBeLessThan(3);
    expect(css).toMatch(
      /\.pb-nav-item:focus-visible:not\(\[aria-current='page'\]\) \{\s*background: transparent;/,
    );
    expect(contrastRatio(tokens.brand.accent, tokens.brand.sand)).toBeGreaterThanOrEqual(3);
    expect(css).toMatch(/\.pb-nav-item\[aria-current='page'\] \{\s*background: var\(--pb-card\);/);
    expect(contrastRatio(tokens.brand.accent, tokens.ui.card)).toBeGreaterThanOrEqual(3);
  });
});

describe("Fluent's theme (decision 0036)", () => {
  const theme = createTheme() as unknown as Record<string, string>;
  const ours = new Set(
    [
      ...Object.values(tokens.brand),
      ...Object.values(tokens.ui),
      ...Object.values(tokens.status),
      ...Object.values(derived),
      ...Object.values(brandRamp(tokens.brand.primary)),
    ].map((hex) => hex.toLowerCase()),
  );
  const triplets = [tokens.ui.text, tokens.ui.bg, tokens.ui.card].map(rgbTriplet);

  it("leaves none of Fluent's own greys, whites or blacks in a neutral or a brand slot", () => {
    const neutral =
      /^color(Neutral|Subtle|Transparent|Stroke|BackgroundOverlay|ScrollbarOverlay|Brand|CompoundBrand)/;
    const slots = Object.entries(theme).filter(([slot]) => neutral.test(slot));
    expect(slots.length).toBeGreaterThan(120);
    const kept = slots.filter(([, value]) =>
      value === 'transparent' || value === '#00000000'
        ? false
        : value.startsWith('rgba(')
          ? !triplets.some((triplet) => value.startsWith(`rgba(${triplet}, `))
          : !ours.has(value.toLowerCase()),
    );
    expect(kept).toEqual([]);
  });

  it('stands a control on the card, writes on the brand in the page colour, and links in the accent ink', () => {
    expect(theme.colorNeutralBackground1).toBe(tokens.ui.card);
    expect(theme.colorNeutralForegroundOnBrand).toBe(tokens.ui.bg);
    expect(theme.colorBrandBackground).toBe(tokens.brand.primary);
    expect(contrastRatio(tokens.ui.bg, tokens.brand.primary)).toBeGreaterThanOrEqual(4.5);
    for (const slot of ['', 'Hover', 'Pressed', 'Selected'])
      expect(theme[`colorBrandForegroundLink${slot}`]).toBe(derived.accentInk);
    // An input's lower edge and a check box's frame are read against the card: 3:1 at least.
    expect(
      contrastRatio(theme.colorNeutralStrokeAccessible ?? '', tokens.ui.card),
    ).toBeGreaterThanOrEqual(3);
    // A placeholder and a field's hint are text on the card.
    for (const slot of ['colorNeutralForeground3', 'colorNeutralForeground4'])
      expect(contrastRatio(theme[slot] ?? '', tokens.ui.card), slot).toBeGreaterThanOrEqual(4.5);
    for (const slot of ['colorPaletteRedForeground1', 'colorPaletteDarkOrangeForeground1'])
      expect(contrastRatio(theme[slot] ?? '', tokens.ui.card), slot).toBeGreaterThanOrEqual(4.5);
  });

  it("gives the brand's light slots a warm token: a spinner's track, a brand tint, the inverted ground", () => {
    // Fluent fills these from the light end of the ramp. A spinner draws its track with the
    // contrast stroke and its tail with the primary.
    expect(theme.colorBrandStroke2Contrast).toBe(derived.borderStrong);
    expect(theme.colorBrandStroke2).toBe(derived.borderStrong);
    expect(theme.colorBrandStroke1).toBe(tokens.brand.primary);
    expect(theme.colorBrandBackground2).toBe(derived.primaryTint4);
    expect(theme.colorBrandBackground2Hover).toBe(derived.primaryTint8);
    expect(theme.colorBrandBackground2Pressed).toBe(derived.primaryTint12);
    expect(theme.colorBrandBackgroundInverted).toBe(tokens.ui.card);
    // A brand word on the inverted ground (the navy) is the page colour, as every word there is.
    for (const slot of ['', 'Hover', 'Pressed'])
      expect(theme[`colorBrandForegroundInverted${slot}`]).toBe(tokens.ui.bg);
    expect(
      contrastRatio(
        theme.colorBrandForegroundInverted ?? '',
        theme.colorNeutralBackgroundInverted ?? '',
      ),
    ).toBeGreaterThanOrEqual(4.5);
  });
});

describe('the styles', () => {
  /** Every file of the app with this ending, tests left out. */
  const sources = (ending: RegExp): string[] =>
    readdirSync(resolve(__dirname, '..'), { recursive: true, encoding: 'utf8' })
      .filter((name) => ending.test(name) && !name.includes('.test.'))
      .map((name) => readFileSync(resolve(__dirname, '..', name), 'utf8'));

  it('use no variable that nothing gives a value: what is drawn with one is not drawn at all', () => {
    const styles = sources(/\.css$/).join('\n');
    const given = new Set(
      [styles, cssVariables(), ...sources(/\.tsx?$/)].flatMap((text) =>
        [...text.matchAll(/(--pb-[a-z0-9-]+)(?=['"`]?\]?:)/g)].map(([, name]) => name),
      ),
    );
    // One with a second value beside it is meant to be missing at times.
    const used = [...styles.matchAll(/var\((--pb-[a-z0-9-]+)\)/g)].map(([, name]) => name);
    expect(used.length).toBeGreaterThan(500);
    expect([...new Set(used)].filter((name) => !given.has(name))).toEqual([]);
  });

  it('hold in a frame that scrolls the words only a screen reader says: outside it they widen the page', () => {
    // Such a word is placed by the nearest frame with a position. Where the frame that scrolls has
    // none, a word beyond its edge ("today", over the last column of a week) is not cut off by it.
    const rules = sources(/\.css$/).flatMap((text) =>
      [...text.replaceAll(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{([^{}]*)\}/g)].flatMap(
        ([, selectors = '', body = '']) =>
          selectors.split(',').map((selector) => ({ selector: selector.trim(), body })),
      ),
    );
    const placed = new Set(
      rules
        .filter(({ body }) => /position: (?:relative|sticky|absolute|fixed)/.test(body))
        .map(({ selector }) => selector),
    );
    const scrolling = rules
      .filter(({ body }) => /overflow(?:-[xy])?: (?:auto|scroll)/.test(body))
      .map(({ selector }) => selector);
    expect(scrolling.length).toBeGreaterThan(8);
    // A form of a frame (".pb-table-wrap.is-tall") is placed as the frame itself is.
    expect(
      scrolling.filter((it) => !placed.has(it) && !placed.has(it.replace(/\.is-[a-z-]+$/, ''))),
    ).toEqual([]);
  });

  it('make a field as high as the button and the list beside it, and as high as a finger needs', () => {
    const text = sources(/styles\.css$/).join('\n');
    expect([...text.matchAll(/--pb-field-h: ([^;]+);/g)].map(([, high]) => high)).toEqual([
      'calc(20px + 12 * 1px)',
      '44px',
    ]);
    // The kit says 32px, whatever the size of the words, and says it later than the styles of the
    // app do: a rule of one class would lose.
    expect(text).toMatch(
      /:is\(\.fui-Input, [^)]+\):not\(\.pb-table \*\) \{\s*min-height: var\(--pb-field-h\);/,
    );
  });

  it('let every mark grow with the words beside it', () => {
    // A mark has its size written on it, where the build does not reach. 20 and 132 are what a
    // stamp and a postmark are when nobody says.
    const pages = sources(/\.tsx$/).join('\n');
    const written = pages.matchAll(
      /<(?:Stamp|FundStamp|LockedSeal|Wordmark|Postmark)\b[^>]*?\b(?:size|width)=\{(\d+)\}/g,
    );
    const sizes = [...new Set(['20', '132', ...[...written].map(([, size = '']) => size)])];
    expect(sizes.length).toBeGreaterThan(3);
    const styles = sources(/marks\.css$/).join('\n');
    expect(
      sizes.filter((size) => !styles.includes(`.pb-mark[width='${size}'] {\n  width: ${size}px;`)),
    ).toEqual([]);
  });

  it('keep a file field in its frame: by itself Safari draws one wider than a dialog on a phone', () => {
    const fields = sources(/\.tsx$/).flatMap((text) =>
      [...text.matchAll(/<input\b(?:(?!\/>)[\s\S])*?type="file"(?:(?!\/>)[\s\S])*\/>/g)].map(
        ([field]) => field,
      ),
    );
    const seen = fields.filter((field) => !/\n?\s+hidden\b/.test(field));
    expect(seen.length).toBeGreaterThan(4);
    expect(seen.filter((field) => !field.includes('className="pb-file"'))).toEqual([]);
    // As wide as its frame says, which a width in percent does and a most in percent does not.
    expect(sources(/\.css$/).join('\n')).toMatch(/\.pb-team-file \.pb-file \{\s*width: 100%;/);
  });
});
