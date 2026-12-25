import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LOOKS,
  STANDARD_LOOK,
  brandRamp,
  contrastRatio,
  createTheme,
  cssName,
  cssVariables,
  derived,
  paletteOf,
  rgbTriplet,
  tokens,
} from '../app/theme.js';
import { STANDARD } from './units.js';

const channels = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** `over` laid on `ground` at `alpha`, as a hex. */
const laid = (over: string, ground: string, alpha: number): string =>
  `#${channels(ground)
    .map((c, i) =>
      Math.round(c + ((channels(over)[i] ?? 0) - c) * alpha)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

describe('the looks (decision 0046)', () => {
  it('are named for a person to choose from, the standard one first', () => {
    expect(LOOKS.map(({ key, name }) => [key, name])).toEqual([
      ['navy', 'Navy and ivory'],
      ['linen', 'Light linen'],
      ['evening', 'Evening'],
    ]);
    expect(STANDARD_LOOK).toBe('navy');
    for (const { about } of LOOKS) expect(about).toMatch(/^[A-Z].{20,110}\.$/);
  });

  it('gives the standard look for a name it does not know', () => {
    expect(paletteOf('no such look')).toBe(paletteOf(STANDARD_LOOK));
    expect(paletteOf(STANDARD_LOOK).tokens).toBe(tokens);
  });

  it('are each written as the same variables, so that a rule never meets a missing one', () => {
    const names = (css: string): string[] =>
      [...css.matchAll(/(--pb-[a-z0-9-]+):/g)].map(([, name = '']) => name);
    const standard = names(cssVariables());
    expect(standard.length).toBeGreaterThan(60);
    for (const { key } of LOOKS)
      expect(new Set(names(cssVariables(key))), key).toEqual(new Set(standard));
  });

  it('is printed as the standard look: a page in ivory words leaves nothing on white paper', () => {
    for (const { key } of LOOKS) {
      const css = cssVariables(key);
      if (key === STANDARD_LOOK) expect(css).not.toContain('@media');
      else {
        expect(css.startsWith(cssVariables(STANDARD_LOOK)), key).toBe(true);
        const [screen = '', paper = ''] = css
          .slice(cssVariables(STANDARD_LOOK).length)
          .split('@media print');
        expect(screen, key).toMatch(/^@media screen\{:root\{[^{}]*\}\}$/);
        // The kit's own colours stand on an element of the page, whatever the page's own are.
        expect(paper, key).toMatch(/^\{\[class\*='fui-FluentProvider'\]\{[^{}]*\}\}$/);
        const { colorNeutralBackground1, colorNeutralForeground1 } = createTheme();
        expect(paper).toContain(`--colorNeutralBackground1:${colorNeutralBackground1} !important;`);
        expect(paper).toContain(`--colorNeutralForeground1:${colorNeutralForeground1} !important;`);
      }
    }
  });
});

describe.each(LOOKS)('the look "$name"', ({ key }) => {
  const { tokens, derived, menu, dark } = paletteOf(key);
  const { bg, card, text, muted } = tokens.ui;

  it('builds a 16-step ramp with the primary at step 80, lighter toward the page above it', () => {
    const ramp = brandRamp(tokens.brand.primary, key);
    expect(Object.keys(ramp)).toHaveLength(16);
    expect(ramp[80]).toBe(tokens.brand.primary);
    expect(ramp[10]).toMatch(/^#[0-9a-f]{6}$/);
    // The lightest step is the primary at 8% over the page. White would lift the blue above the
    // page's own, which is how a cool grey comes back (decision 0036).
    expect(ramp[160]).toBe(laid(tokens.brand.primary, bg, 0.08));
    if (dark) return;
    for (const step of [90, 100, 110, 120, 130, 140, 150, 160] as const)
      channels(ramp[step]).forEach((c, i) =>
        expect(c, `step ${step}`).toBeLessThanOrEqual(channels(bg)[i] ?? 0),
      );
  });

  it('derives every extra token as a six-digit hex and emits it as a CSS variable', () => {
    const css = cssVariables(key);
    expect(css).toContain(`--pb-brand-primary:${tokens.brand.primary}`);
    expect(css).toContain(`--pb-bad:${tokens.status.bad}`);
    expect(css).toContain('--pb-font-mono:');
    expect(css).toContain(`--pb-primary-rgb:`);
    for (const [k, v] of Object.entries(derived)) {
      expect(v).toMatch(/^#[0-9a-f]{6}$/);
      expect(css).toContain(`--pb-${cssName(k)}:${v}`);
    }
  });

  it('keeps every word easy to read: 7:1 on the page and the card, 6:1 on a tint (docs/06, decision 0045)', () => {
    // 7:1 is the enhanced level of the guidelines, meant for eyes that see less contrast.
    const inks = {
      text,
      muted,
      primary: tokens.brand.primary,
      mutedStrong: derived.mutedStrong,
      // A link is the accent's ink; the brass ink is the state word under the current step.
      accentInk: derived.accentInk,
      brassInk: derived.brassInk,
      goodInk: derived.goodInk,
      watchInk: derived.watchInk,
      badInk: derived.badInk,
    };
    for (const [name, ink] of Object.entries(inks))
      for (const ground of [bg, card])
        expect(contrastRatio(ink, ground), `${name} on ${ground}`).toBeGreaterThanOrEqual(7);
    // Words on the brand's own colour, as on the main button.
    expect(contrastRatio(bg, tokens.brand.primary)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(bg, derived.primaryDeep)).toBeGreaterThanOrEqual(7);
    const tinted: [string, string, string][] = [
      ['good on its tint', derived.goodInk, derived.goodTint],
      ['watch on its tint', derived.watchInk, derived.watchTint],
      ['bad on its tint', derived.badInk, derived.badTint],
      // A row under the pointer, and the row that is chosen.
      ...[derived.primaryTint4, derived.primaryTint8].flatMap(
        (ground): [string, string, string][] =>
          (['text', 'primary', 'accentInk', 'goodInk', 'watchInk', 'badInk'] as const).map(
            (ink) => [`${ink} on a row`, inks[ink], ground],
          ),
      ),
    ];
    for (const [what, ink, ground] of tinted)
      expect(contrastRatio(ink, ground), `${what}: ${ink} on ${ground}`).toBeGreaterThanOrEqual(6);
    // On a tint, secondary text is the stronger muted.
    for (const ground of [
      derived.primaryTint4,
      derived.primaryTint8,
      derived.primaryTint12,
      derived.goodTint,
      derived.watchTint,
      derived.badTint,
      derived.surface2,
    ])
      expect(contrastRatio(derived.mutedStrong, ground), ground).toBeGreaterThanOrEqual(7);
  });

  it('shows a mark that carries a meaning at 3:1: the focus ring, the current tab, a state', () => {
    for (const mark of [
      tokens.brand.accent,
      derived.brassLine,
      tokens.status.good,
      tokens.status.watch,
      tokens.status.bad,
      ...tokens.chartSeries,
    ])
      for (const ground of [bg, card])
        expect(contrastRatio(mark, ground), `${mark} on ${ground}`).toBeGreaterThanOrEqual(3);
  });

  it('draws lines that can be seen, and a disabled word that can still be read (decision 0045)', () => {
    expect(contrastRatio(tokens.ui.border, bg)).toBeGreaterThanOrEqual(1.7);
    expect(contrastRatio(derived.borderStrong, bg)).toBeGreaterThanOrEqual(2);
    // The rules inside a table and a list, which stand on a card.
    expect(contrastRatio(derived.hairline, card)).toBeGreaterThanOrEqual(1.35);
    const quiet = createTheme(key).colorNeutralForegroundDisabled;
    expect(contrastRatio(quiet, card)).toBeGreaterThanOrEqual(4);
    // Quieter than a word that can be used.
    expect(contrastRatio(quiet, card)).toBeLessThan(contrastRatio(muted, card) - 2);
  });

  it('tells a row under the pointer, a chosen row and a disabled field from the card', () => {
    expect(contrastRatio(derived.primaryTint4, card)).toBeGreaterThanOrEqual(1.1);
    expect(contrastRatio(derived.primaryTint8, card)).toBeGreaterThanOrEqual(1.2);
    expect(contrastRatio(derived.surface2, card)).toBeGreaterThanOrEqual(1.08);
  });

  it('writes the menu as plainly as the page, from its head to its foot', () => {
    for (const ground of [menu.top, menu.foot]) {
      for (const [name, ink] of Object.entries({
        name: menu.name,
        words: menu.words,
        label: menu.label,
        icon: menu.icon,
      }))
        expect(contrastRatio(ink, ground), `${name} on ${ground}`).toBeGreaterThanOrEqual(
          name === 'icon' ? 4.5 : 6,
        );
      // The item under the pointer, and the one that is open: their washes as styles.css lays them.
      const open = laid(menu.wash, ground, menu.open);
      const under = laid(menu.words, ground, menu.under);
      expect(contrastRatio(menu.current, open)).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(menu.words, under)).toBeGreaterThanOrEqual(6);
      expect(contrastRatio(open, ground)).toBeGreaterThanOrEqual(1.1);
      // The bar it scrolls under: to be seen, and quieter than the icons beside it.
      const bar = contrastRatio(laid(menu.icon, ground, menu.bar), ground);
      expect(bar).toBeGreaterThanOrEqual(2);
      expect(bar).toBeLessThanOrEqual(4);
      // Its focus ring is the open item's icon colour, on each of the three.
      for (const behind of [ground, open, under])
        expect(contrastRatio(menu.currentIcon, behind)).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('what the looks have in common', () => {
  it('names a token as the styles write it', () => {
    expect(cssName('primaryTint4')).toBe('primary-tint-4');
    expect(cssName('surface2')).toBe('surface-2');
  });

  it('documents the pairs the stylesheet forbids', () => {
    expect(contrastRatio(tokens.brand.accent, tokens.ui.bg)).toBeLessThan(4.5); // accent is never text
    expect(contrastRatio(tokens.status.watch, tokens.ui.bg)).toBeLessThan(4.5); // raw watch is never text
    // Raw brass is neither text nor a line of state: the line and the ink are deepened from it.
    expect(contrastRatio(tokens.brand.brass, tokens.ui.bg)).toBeLessThan(3);
    expect(contrastRatio(tokens.brand.brass, tokens.ui.card)).toBeLessThan(3);
    expect(contrastRatio(derived.brassLine, tokens.ui.bg)).toBeLessThan(4.5); // the line is never text
    // A value inside a stacked bar: on some series colours neither the page nor the text colour
    // reaches 4.5:1, so no figure stands inside a bar (StackedBars prints the total past its tip).
    const bestOnSeries = Math.min(
      ...tokens.chartSeries.map((c) =>
        Math.max(contrastRatio(tokens.ui.bg, c), contrastRatio(tokens.ui.text, c)),
      ),
    );
    expect(bestOnSeries).toBeLessThan(4.5);
  });

  it('keeps a paper and an ink of its own for a logo, whose ground no look may change', () => {
    for (const { key } of LOOKS) {
      expect(cssVariables(key)).toContain(`--pb-paper:${tokens.ui.bg};`);
      expect(cssVariables(key)).toContain(`--pb-ink:${tokens.ui.text};`);
    }
  });
});

describe('the menu in the styles (decision 0046)', () => {
  /** The web app's src folder, whether the tests run from the repository root or from apps/web. */
  const src = [resolve('apps/web/src'), resolve('src')].find((dir) =>
    existsSync(join(dir, 'styles.css')),
  );
  const css = readFileSync(join(src ?? '', 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

  it('takes its washes and its focus ring from the look', () => {
    expect(css).toMatch(/\.pb-nav-item:hover \{\s*background: var\(--pb-menu-under\);/);
    expect(css).toMatch(
      /\.pb-nav-item\[aria-current='page'\] \{\s*background: var\(--pb-menu-open\);/,
    );
    expect(css).toMatch(
      /\.pb-nav-item:focus-visible \{[^}]*outline-color: var\(--pb-menu-current-icon\);/,
    );
  });

  const rule = (selector: string): string | undefined =>
    [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)].find(([, it]) => it?.trim() === selector)?.[2];

  it("stands whole in a laptop's window: its rows and gaps give way before anything scrolls", () => {
    const give = 'var(--pb-nav-give)';
    expect(rule('.pb-rail')).toMatch(
      /--pb-nav-give: clamp\(0px, calc\(\(100vh - \d+px\) \/ \d+\), /,
    );
    expect(rule('.pb-rail .pb-nav-item')).toContain(`height: calc(24px + ${give});`);
    expect(rule('.pb-rail .pb-nav-group + .pb-nav-group')).toContain(give);
    // A menu that ends on a whole line looks complete: what lies below its foot has to show.
    expect(rule('.pb-rail .pb-nav-areas[data-more-below]')).toMatch(/mask-image: linear-gradient/);
  });

  it('scrolls its areas under a bar of its own colour, never one of the page', () => {
    // On Windows a bar takes its place beside the words, and is light where the page is.
    expect(rule('.pb-rail .pb-nav-areas')).toMatch(/overflow-y: auto;/);
    expect(rule('.pb-rail .pb-nav-areas')).toMatch(/scrollbar-width: thin;/);
    expect(rule('.pb-rail .pb-nav-areas')).toMatch(
      /scrollbar-color: var\(--pb-menu-bar\) transparent;/,
    );
    // Nothing around them scrolls as well.
    expect(rule('.pb-rail-inner')).toMatch(/max-height: 100dvh;/);
    expect(rule('.pb-rail-inner')).not.toMatch(/overflow/);
  });

  it('keeps its colours to itself', () => {
    // A record's panel is a drawer too, on the page's ground: in the menu's ivory its title and its
    // Cancel button could not be read.
    const menu = /\.pb-rail|\.pb-drawer\.is-menu|\.pb-nav-|\.pb-drawer-(?:note|identity)/;
    const strays = [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)]
      .filter(([, , body]) => (body ?? '').includes('var(--pb-menu-'))
      .flatMap(([, selector]) => (selector ?? '').split(/,(?![^(]*\))/))
      .map((selector) => selector.trim())
      .filter((selector) => !menu.test(selector));
    expect(strays).toEqual([]);
  });
});

describe('what stands in for a list while it loads', () => {
  it('has rows as high as the rows that replace them, whatever the spacing', () => {
    const css = readFileSync(resolve(__dirname, '../styles.css'), 'utf8');
    expect(css).toMatch(
      /\.pb-table td,\s*\.pb-table th\[scope='row'\] \{\s*padding: var\(--pb-cell-py\) /,
    );
    expect(css).toMatch(
      /\.pb-skeleton-row \{[^}]*height: calc\(var\(--pb-text-md-lh\) \+ 2 \* var\(--pb-cell-py\)\);/,
    );
  });
});

describe("the firm's own logo in the styles (decision 0046)", () => {
  const src = [resolve('apps/web/src'), resolve('src')].find((dir) =>
    existsSync(join(dir, 'styles.css')),
  );
  const css = readFileSync(join(src ?? '', 'private/private.css'), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  );

  it('stands on a tile of paper: dark letters cannot be read on a navy menu or an evening page', () => {
    // Multiplied, the picture takes the colour of what stands right behind it: the tile, which is
    // an element of its own, with nothing of the menu showing through.
    expect(css).toMatch(/\.pb-private-mark \{[^}]*background: var\(--pb-paper\);/);
    expect(css).toMatch(/\.pb-private-mark \{[^}]*isolation: isolate;/);
    expect(css).toMatch(/\.pb-private-logo \{[^}]*mix-blend-mode: multiply;/);
  });
});

describe.each(LOOKS)('Fluent\'s theme in the look "$name" (decision 0036)', ({ key }) => {
  const { tokens, derived, dark } = paletteOf(key);
  const theme = createTheme(key) as unknown as Record<string, string>;
  const ours = new Set(
    [
      ...Object.values(tokens.brand),
      ...Object.values(tokens.ui),
      ...Object.values(tokens.status),
      ...Object.values(derived),
      ...Object.values(brandRamp(tokens.brand.primary, key)),
    ].map((hex) => hex.toLowerCase()),
  );
  const triplets = [
    ...[tokens.ui.text, tokens.ui.bg, tokens.ui.card].map(rgbTriplet),
    ...(dark ? ['0, 0, 0'] : []),
  ];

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
    // The main button under the pointer, held down and chosen: its words stay the page's colour.
    for (const slot of ['', 'Hover', 'Pressed', 'Selected'])
      expect(
        contrastRatio(tokens.ui.bg, theme[`colorBrandBackground${slot}`] ?? ''),
        slot,
      ).toBeGreaterThanOrEqual(7);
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

  it("gives the brand's light slots a token of the look: a spinner's track, a brand tint, the inverted ground", () => {
    // Fluent fills these from the light end of the ramp. A spinner draws its track with the
    // contrast stroke and its tail with the primary.
    expect(theme.colorBrandStroke2Contrast).toBe(derived.borderStrong);
    expect(theme.colorBrandStroke2).toBe(derived.borderStrong);
    expect(theme.colorBrandStroke1).toBe(tokens.brand.primary);
    expect(theme.colorBrandBackground2).toBe(derived.primaryTint4);
    expect(theme.colorBrandBackground2Hover).toBe(derived.primaryTint8);
    expect(theme.colorBrandBackground2Pressed).toBe(derived.primaryTint12);
    expect(theme.colorBrandBackgroundInverted).toBe(tokens.ui.card);
    // A brand word on the inverted ground is the page colour, as every word there is.
    for (const slot of ['', 'Hover', 'Pressed'])
      expect(theme[`colorBrandForegroundInverted${slot}`]).toBe(tokens.ui.bg);
    expect(
      contrastRatio(
        theme.colorBrandForegroundInverted ?? '',
        theme.colorNeutralBackgroundInverted ?? '',
      ),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('dims the page behind a dialog, and never lights it up', () => {
    const veil = /^rgba\((\d+), (\d+), (\d+), 0\.\d+\)$/.exec(theme.colorBackgroundOverlay ?? '');
    expect(veil).not.toBeNull();
    expect(Math.max(...(veil ?? []).slice(1, 4).map(Number))).toBeLessThan(80);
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

describe('the page in the styles (decision 0046)', () => {
  const src = [resolve('apps/web/src'), resolve('src')].find((dir) =>
    existsSync(join(dir, 'styles.css')),
  );
  const css = readFileSync(join(src ?? '', 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const body = (selector: string): string =>
    [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)].find(([, it]) => it?.trim() === selector)?.[2] ??
    '';

  /** A length that follows the window, in the design's px, at a width of the window. */
  const at = (width: number, of: string, name: string): number => {
    const [, least, share, less, most] =
      new RegExp(`${name}: clamp\\((\\d+)px, calc\\(([\\d.]+)vw - (\\d+)px\\), (\\d+)px\\);`)
        .exec(of)
        ?.map(Number) ?? [];
    if (least === undefined || share === undefined || less === undefined || most === undefined)
      throw new Error(`${name} does not follow the window`);
    return Math.min(Math.max((share * width) / 100 / STANDARD - less, least), most);
  };

  it('gives a list on a laptop the room it had, and a desk more air', () => {
    const roomy = body(':root');
    const compact = body(":root[data-spacing='compact']");
    // At the sides of the page and of a card, taken together.
    const sides = (width: number, of: string): number =>
      at(width, of, '--pb-page-x') + at(width, of, '--pb-card-x');
    expect(sides(1366, roomy)).toBeLessThan(42);
    expect(sides(1920, roomy)).toBe(70);
    for (let width = 1024; width <= 2560; width += 64)
      expect(sides(width, compact), String(width)).toBeLessThan(sides(width, roomy));
  });

  it('keeps a small card on one sheet of paper, and lets a list run on from its title', () => {
    const paper = css.slice(css.indexOf('@media print'));
    // Air on a screen is a sheet more on paper: its rows stand as close as before the roomier look.
    expect(paper).toMatch(/^@media print \{\s*:root \{[^}]*--pb-cell-py: 6px;[^}]*--pb-gap: 16px;/);
    expect(paper).toMatch(
      /\.pb-card:not\(:has\(\.pb-table-wrap, \.pb-grid, \.fui-Field\)\),\s*\.pb-stat-tile \{\s*break-inside: avoid;/,
    );
    // Whoever prints grounds too gets one, and it is white: not ivory with a card's ground in it.
    expect(paper).toMatch(
      /\n\s*body \{\s*--pb-bg: white;\s*--pb-card: white;\s*--pb-ground: white;/,
    );
    expect(paper).toMatch(/html,\s*body,\s*#root \{\s*background: none;/);
    // A sheet is as narrow as a phone, whose tables hold their first column over the rows' rules.
    expect(paper).toMatch(
      /\.pb-table :is\(th, td\):first-child,\s*\.pb-table\.pb-hold-2 :is\(th, td\):nth-child\(2\) \{\s*position: static;\s*background: none;/,
    );
    expect(paper).toMatch(/\.pb-section-header,\s*\.pb-section-head \{\s*break-after: avoid;/);
  });

  it('keeps the shade of a table that scrolls inside the cover over it', () => {
    // A frame that begins between two pixels draws both at half strength in the first of them: a
    // line of shade stood at the edge of tables that do not scroll at all.
    for (const [frame, shades] of [
      ['.pb-table-wrap', ['left 1px top 1px', 'right 1px top 1px']],
      ['.pb-table-wrap.is-tall', ['left 1px top 1px', 'right 1px top 1px', 'left 1px bottom 1px']],
    ] as const) {
      const layers = body(frame)
        .split(/,\s*(?=linear-gradient)/)
        .filter((layer) => /\bscroll\b/.test(layer));
      expect(layers, frame).toHaveLength(shades.length);
      shades.forEach((at, i) => {
        expect(layers[i], frame).toContain(`transparent) ${at} /`);
        expect(layers[i], frame).toContain('calc(100% - 2px)');
      });
    }
  });

  it('writes no figure in the small old style, where a 1 is an I', () => {
    // The display face has such figures, and a rule that asks for even widths alone brings them back.
    const styles = readdirSync(src ?? '', { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.css'))
      .flatMap((file) => [
        ...readFileSync(join(src ?? '', file), 'utf8').matchAll(/font-variant-numeric: ([^;]+);/g),
      ])
      .map(([, value = '']) => value);
    expect(styles.length).toBeGreaterThan(10);
    expect(styles.filter((value) => !/lining-nums|inherit/.test(value))).toEqual([]);
  });
});
