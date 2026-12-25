import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { chooseBaseCase } from '../scripts/lib/choose-shots.mjs';
import type { UnderwritingAnswer } from '../scripts/lib/choose-shots.mjs';
import { SMALLER_WIDTHS } from '../scripts/lib/shot-widths.mjs';
import {
  FILE_MARKS,
  checkPostmarkDate,
  fileMarkSvg,
  iconHrefIn,
  inlineFrom,
  inlineFromFile,
  postmarkDate,
  postmarkInline,
  stampInline,
  stampSvg,
  standardStampInline,
} from '../scripts/lib/stamp.mjs';
import { COVER } from '../scripts/lib/demo-overlay.mjs';
import {
  contrast,
  lightTokensCss,
  motionTokensCss,
  tokenSets,
  tokensCss,
} from '../scripts/lib/tokens.mjs';
import * as content from './content/site.js';
import { demoAddress, fragmentFiles, toFragment } from './render/artifact.js';
import { renderFavicon } from './render/favicon.js';
import { openingFonts, siteHead } from './render/head.js';
import { escapeHtml, html, trusted } from './render/html.js';
import { isIconName } from './render/icons.js';
import { lengthText, sizeText } from './render/media.js';
import type { Media } from './render/media.js';
import { renderNotFound } from './render/not-found.js';
import { renderPage } from './render/page.js';
import { BAR_TAGS, PAGE_BACKGROUND, followTheme } from './theme-bar.js';

const here = dirname(fileURLToPath(import.meta.url));
const site = join(here, '..');
const SITE_CSS = readFileSync(join(here, 'styles', 'site.css'), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
);

/**
 * The web app's tab icon as its index.html holds it, read here on its own: the one static copy of
 * the stamp, which apps/web/src/components/marks/tab-icon.test.tsx holds to the Stamp component.
 */
const WEB_ICON_HREF =
  /<link\s+rel="icon"\s+type="image\/svg\+xml"\s+href="([^"]+)"/.exec(
    readFileSync(join(site, '..', 'web', 'index.html'), 'utf8'),
  )?.[1] ?? '';
const WEB_ICON_SVG = decodeURIComponent(WEB_ICON_HREF.replace('data:image/svg+xml,', ''));

/** Every screenshot of the tour: each area's first one and the smaller ones under it. */
function tourShots(): { shot: string; alt: string }[] {
  const features: readonly content.Feature[] = content.TOUR.features;
  return features.flatMap((f) => [{ shot: f.shot, alt: f.alt }, ...(f.more ?? [])]);
}

/** A stand-in for the generated media: the names the page asks for, with made-up sizes. */
function media(): Media {
  const shots = [content.OVERVIEW.heroShot.name, ...tourShots().map((s) => s.shot)];
  return {
    screens: new Map(
      shots.map((name) => [
        name,
        { name, width: 1440, height: 900, file: `${name}.webp`, file2x: `${name}-2x.webp` },
      ]),
    ),
    videos: [
      {
        name: 'tour',
        title: 'A first look',
        summary: 'A walk through the tool.',
        file: 'tour.webm',
        poster: 'tour.webp',
        width: 1280,
        height: 720,
        seconds: 58.4,
        bytes: 5_100_000,
        steps: [{ at: 4, text: 'A <caption> with markup in it' }],
      },
    ],
    brochures: [
      {
        name: 'product-overview',
        title: 'Product overview',
        description: 'What it is.',
        file: 'portfolio-beach-product-overview.pdf',
        cover: 'product-overview.webp',
        pages: 3,
        bytes: 3_000_000,
      },
    ],
  };
}

/** Every string the content file holds, however deep. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(strings);
  return [];
}

describe('the HTML builder', () => {
  it('escapes interpolated text and passes nested markup through', () => {
    const inner = html`<b>${'a < b & "c"'}</b>`;
    expect(html`<p title="${'x"y'}">${inner}${['1', '2']}${null}${false}</p>`.value).toBe(
      '<p title="x&quot;y"><b>a &lt; b &amp; &quot;c&quot;</b>12</p>',
    );
    expect(escapeHtml('<script>')).toBe('&lt;script&gt;');
    expect(html`${trusted('<i>as written</i>')}`.value).toBe('<i>as written</i>');
  });
});

describe('the tokens', () => {
  const sets = tokenSets();
  const brand = (
    JSON.parse(readFileSync(join(site, '..', '..', 'config', 'brand.json'), 'utf8')) as {
      colors: {
        brand: { primary: string; accent: string; sand: string; brass: string };
        ui: { bg: string; card: string; text: string; muted: string; border: string };
      };
    }
  ).colors;

  it('defines light on :root and dark twice: for the system setting unless switched to light, and when switched to dark', () => {
    const css = tokensCss();
    expect(css).toContain(':root{color-scheme:light;');
    expect(css).toContain(
      '@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){color-scheme:dark;',
    );
    expect(css).toContain(':root[data-theme="dark"]{color-scheme:dark;');
    expect(css).toContain('--pb-bg:');
    expect(css).toContain('--pb-bg-rgb:');
  });

  it('holds the same keys in both themes, so no property is left over from the other one', () => {
    expect(Object.keys(sets.dark).sort()).toEqual(Object.keys(sets.light).sort());
  });

  it('keeps the brand colours of config/brand.json as they are in the light theme', () => {
    expect(sets.light.primary).toBe(brand.brand.primary);
    expect(sets.light.accent).toBe(brand.brand.accent);
    expect(sets.light.sand).toBe(brand.brand.sand);
    // Decision 0036: the page, the text, the secondary text and the rule are config's own, with
    // no mixing; the panel band is the sand itself, and what stands apart wears the card.
    expect(sets.light.bg).toBe(brand.ui.bg);
    expect(sets.light.text).toBe(brand.ui.text);
    expect(sets.light.muted).toBe(brand.ui.muted);
    expect(sets.light.border).toBe(brand.ui.border);
    expect(sets.light.surface).toBe(brand.brand.sand);
    expect(sets.light.card).toBe(brand.ui.card);
    expect(sets.light.shot).toBe(brand.ui.card);
    expect(sets.light.deep).toBe(brand.brand.primary);
  });

  it('reaches 4.5 to 1 for body text, secondary text, headings, links and the brass labels on every surface, light and dark', () => {
    for (const set of [sets.light, sets.dark])
      for (const surface of [set.bg, set.surface, set.card]) {
        expect(contrast(set.text, surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(set.muted, surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(set.primary, surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(set.accentInk, surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(set.brassInk, surface)).toBeGreaterThanOrEqual(4.5);
      }
  });

  it('keeps the focus ring at 3 to 1 on every ground it is drawn on, light and dark', () => {
    for (const set of [sets.light, sets.dark]) {
      // The accent, on the page, the panel band and the card.
      for (const ground of [set.bg, set.surface, set.card])
        expect(contrast(set.accent, ground)).toBeGreaterThanOrEqual(3);
      // On the navy band the ring and a notice's dot are the accent lightened.
      for (const ground of [set.deep, set.deepEnd, set.deepCard])
        expect(contrast(set.deepFocus, ground)).toBeGreaterThanOrEqual(3);
    }
  });

  it('wears brass deepened or lightened, never as config holds it', () => {
    for (const set of [sets.light, sets.dark]) {
      // Raw brass is under 3 to 1 on the limestone page: no token carries it.
      const values = Object.values(set).map((value) => value.toLowerCase());
      expect(values).not.toContain(brand.brand.brass.toLowerCase());
      // The line under the section in view is drawn in the header, on the page colour.
      expect(contrast(set.brassLine, set.bg)).toBeGreaterThanOrEqual(3);
      // The small label on the navy band is text.
      for (const ground of [set.deep, set.deepEnd])
        expect(contrast(set.deepAccent, ground)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(brand.brand.brass, brand.ui.bg)).toBeLessThan(3);
  });

  it('is the lake at night in the dark theme: navy grounds lifting off a deep page, under limestone text', () => {
    const { dark } = sets;
    expect(dark.surface).toBe(brand.brand.primary);
    expect(dark.text).toBe(brand.ui.bg);
    expect(dark.onDeep).toBe(brand.ui.bg);
    // Each ground is lighter than the one under it: the page, the panel band, the card, the
    // band of the controls, and that band's own card.
    const lift = [dark.bg, dark.surface, dark.card, dark.deep, dark.deepCard].map((ground) =>
      contrast(ground, '#000000'),
    );
    for (let i = 1; i < lift.length; i += 1)
      expect(lift[i] ?? 0, `ground ${i}`).toBeGreaterThan(lift[i - 1] ?? 0);
    // The page is navy, not the near black the old formulas gave (1.06 to 1 against black).
    expect(lift[0] ?? 0).toBeGreaterThan(1.2);
    // The frame around a screenshot is the card in both themes.
    expect(dark.shot).toBe(dark.card);
  });

  it('computes a contrast ratio the way WCAG defines it', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#777777')).toBe(1);
  });
});

describe('the words', () => {
  const sources = [
    ...strings(content),
    ...readdirSync(join(site, 'brochures'))
      .filter((file) => file.endsWith('.html'))
      .map((file) => readFileSync(join(site, 'brochures', file), 'utf8')),
  ];

  it('carry no em dash', () => {
    // Written as a code point, so this file holds no em dash itself.
    const emDash = String.fromCharCode(0x2014);
    for (const text of sources) expect(text).not.toContain(emDash);
  });

  it('name no product or brand: only kinds of system', () => {
    // The copy speaks of spreadsheets, dashboards, mail and single sign-on, never of a product.
    const products =
      /\b(Excel|PowerPoint|Power BI|Outlook|SharePoint|Teams|Azure|Entra|Microsoft|Cloudflare|GitHub|Anthropic|Claude)\b/;
    for (const text of sources) expect(text).not.toMatch(products);
  });

  it('use no sales language', () => {
    const sales =
      /\b(best[- ]in[- ]class|world[- ]class|leading|revolutionary|seamless|pricing|free trial|buy now|contact sales)\b/i;
    for (const text of strings(content)) expect(text).not.toMatch(sales);
  });

  it('are spelled as in the United States, where the team is', () => {
    const british =
      /\b(?:colour|centre|favour|behaviour|judgement|programme|catalogue|recognise|organise|analyse)/i;
    for (const text of strings(content)) expect(text).not.toMatch(british);
  });

  it('say on every page that this is a prototype on synthetic data', () => {
    expect(content.SITE.footer).toContain('Prototype');
    expect(content.SITE.footer).toContain('Synthetic data only');
    for (const file of readdirSync(join(site, 'brochures')).filter((f) => f.endsWith('.html'))) {
      const text = readFileSync(join(site, 'brochures', file), 'utf8');
      const sheets = text.split('<section class="page').length - 1;
      expect(text.split(content.SITE.footer).length - 1, file).toBe(sheets);
    }
  });

  it('mark what is not built as planned or in progress', () => {
    const statuses = content.TOUR.roadmap.items.map((item) => item.status);
    expect(statuses.length).toBeGreaterThan(0);
    for (const status of statuses) expect(['In progress', 'Planned']).toContain(status);
  });

  it('no longer list value creation or entry metrics as unbuilt: they are in the tour', () => {
    for (const item of content.TOUR.roadmap.items)
      expect(`${item.name} ${item.text}`).not.toMatch(/value creation|entry metric/i);
    expect(content.TOUR.features.map((f) => f.id)).toContain('value-creation');
    for (const text of strings(content)) expect(text).not.toMatch(/in progress/i);
  });

  it('no longer list reporting packages as unbuilt, and keep the reports from templates planned', () => {
    // The package, its checks and its release gate are built (decision 0024); the reports made
    // from templates are not (docs/09, Phase 4).
    for (const text of sources) {
      expect(text).not.toMatch(/report quality gate/i);
      expect(text).not.toMatch(/reporting packages? (?:are|is) (?:planned|on the roadmap)/i);
      expect(text).not.toMatch(/reporting packages for clients are planned/i);
      expect(text).not.toContain('<h3>Reporting packages</h3>');
    }
    const items: readonly content.RoadmapItem[] = content.TOUR.roadmap.items;
    expect(items.map((item) => item.name)).not.toContain('Reporting packages');
    const reports = items.find((item) => /template/i.test(`${item.name} ${item.text}`));
    expect(reports?.status).toBe('Planned');
    // The checks and the release gate belong to the packages, not to the weekly report.
    expect(reports?.text).toMatch(/reporting packages with their checks and release gate/);
    expect(reports?.text).not.toMatch(/, each with its checks/);
    const overview = readFileSync(join(site, 'brochures', 'product-overview.html'), 'utf8');
    expect(overview.replace(/\s+/g, ' ')).toContain(
      'Reporting packages, with their checks and release gate, are already built.',
    );
    expect(overview).not.toContain('Package checks are built.');
    // The packages are a tab under Reporting in the app; the tour's point says where to find them.
    const analytics = content.TOUR.features.find((f) => f.id === 'analytics');
    const packages = analytics?.points.find((point) => point.includes('reporting package'));
    expect(packages).toMatch(/^Under Reporting, on the Packages tab, /);
    const relations = content.OVERVIEW.roles.items.find(
      (role) => role.name === 'Investor relations',
    );
    expect(relations?.text).toMatch(/reporting package/);
  });

  it('say the team commits to outside credit funds and makes a few direct loans', () => {
    // Decision 0027: most of the team's credit work is commitments to funds run by outside
    // managers, and a direct loan is the lesser case. The credit book's own words wait for the
    // slice that turns its tab into Credit (S20 of the credit funds specification).
    for (const text of sources) {
      expect(text).not.toMatch(/lends through a private credit vehicle/i);
      expect(text).not.toMatch(/private credit positions?/i);
    }
    const team = 'commits to outside credit funds and makes a few direct loans';
    expect(content.OVERVIEW.lead).toContain(team);
    const overview = readFileSync(join(site, 'brochures', 'product-overview.html'), 'utf8');
    expect(overview.replace(/\s+/g, ' ')).toContain(team);
    const portfolio = content.TOUR.features.find((f) => f.id === 'portfolio');
    expect(portfolio?.points).toContain(
      'Co-investments, continuation vehicles and direct loans, with credit terms shown for each loan.',
    );
  });

  it('keep SHA-256 on one line in the brochures', () => {
    const css = readFileSync(join(site, 'brochures', 'brochure.css'), 'utf8');
    expect(css).toMatch(/\.nowrap \{\s*white-space: nowrap;\s*\}/);
    let seen = 0;
    for (const file of readdirSync(join(site, 'brochures')).filter((f) => f.endsWith('.html'))) {
      const text = readFileSync(join(site, 'brochures', file), 'utf8');
      const all = text.split('SHA-256').length - 1;
      seen += all;
      expect(text.split('<span class="nowrap">SHA-256</span>').length - 1, file).toBe(all);
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('keep the site unlisted by search engines until the one switch is turned', () => {
    expect(content.SITE.findable).toBe(false);
  });
});

describe('the page', () => {
  const page = renderPage(media());

  it('has every section the navigation links to, the hero and the demo', () => {
    for (const id of ['top', 'overview', 'tour', 'controls', 'videos', 'brochures', 'demo'])
      expect(page).toContain(`id="${id}"`);
    for (const item of content.NAV) expect(page).toContain(`href="${item.href}"`);
  });

  it('writes relative URLs only', () => {
    const urls = [...page.matchAll(/\s(?:href|src|poster)="([^"]*)"/g)].map((m) => m[1] ?? '');
    expect(urls.length).toBeGreaterThan(20);
    for (const url of urls) expect(url, url).toMatch(/^(#|media\/|demo\/)/);
  });

  it('opens the demo in a new tab from all three places, and says so to a screen reader', () => {
    const links = [...page.matchAll(/<a\b[^>]*href="demo\/index\.html"[^>]*>/g)].map((m) => m[0]);
    expect(links).toHaveLength(3);
    for (const link of links) {
      expect(link).toContain('target="_blank"');
      expect(link).toContain('rel="noopener"');
    }
    expect(page.split(content.SITE.newTab).length - 1).toBe(3);
    // No other link leaves the page it is on.
    expect(page.split('target="_blank"').length - 1).toBe(3);
  });

  it('links the demo to the address a build without the demo was given, or leaves the action out', () => {
    const elsewhere = renderPage(media(), { demoHref: 'https://demo.example/preview' });
    expect(elsewhere.split('href="https://demo.example/preview"').length - 1).toBe(3);
    expect(elsewhere).not.toContain('demo/index.html');
    const without = renderPage(media(), { demoHref: null });
    expect(without).not.toContain('target="_blank"');
    expect(without).not.toContain('demo/index.html');
    expect(without).toContain(content.DEMO.unlinked);
  });

  it('gives every screenshot its alt text and both widths', () => {
    expect(tourShots().length).toBeGreaterThan(content.TOUR.features.length);
    for (const feature of tourShots()) {
      expect(page).toContain(`alt="${escapeHtml(feature.alt)}"`);
      expect(page).toContain(`media/screens/${feature.shot}-2x.webp 2880w`);
    }
  });

  it('gives the first of an odd number of smaller shots the whole row, and the sizes to match', () => {
    expect(SITE_CSS).toMatch(
      /\.feature-more > :first-child:nth-last-child\(odd\) \{\s*grid-column: 1 \/ -1;/,
    );
    const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const features: readonly content.Feature[] = content.TOUR.features;
    let wide = 0;
    for (const feature of features)
      (feature.more ?? []).forEach((extra, at, all) => {
        const whole = at === 0 && all.length % 2 === 1;
        if (whole) wide += 1;
        const sizes = whole ? '(min-width: 1000px) 680px, 94vw' : '(min-width: 1000px) 330px, 46vw';
        expect(page).toMatch(
          new RegExp(`${escape(extra.shot)}-2x\\.webp 2880w"\\s+sizes="${escape(sizes)}"`),
        );
      });
    expect(wide).toBeGreaterThan(0);
  });

  it('gives a video a poster, a WebM source, its length and its steps as escaped text, and never autoplay', () => {
    expect(page).toContain('poster="media/videos/tour.webp"');
    expect(page).toContain('<source src="media/videos/tour.webm" type="video/webm" />');
    expect(page).toContain('58 seconds');
    expect(page).toContain('A &lt;caption&gt; with markup in it');
    expect(page).not.toContain('autoplay');
  });

  it('says whether the recordings have sound: a voice track is named, and so is its absence', () => {
    // The fixture's recording has no voice track.
    expect(page).toContain(content.VIDEOS.silent);
    expect(page).toMatch(/58 seconds · 4\.9 MB ·\s+no sound/);
    expect(page).not.toContain(content.VIDEOS.narrated);

    const narrated = media();
    narrated.videos = narrated.videos.map((video) => ({ ...video, narrated: true }));
    const spoken = renderPage(narrated);
    expect(spoken).toContain(content.VIDEOS.narrated);
    expect(spoken).toMatch(/58 seconds · 4\.9 MB ·\s+narrated/);
    expect(spoken).not.toContain(content.VIDEOS.silent);
    // Sound never starts by itself: the viewer presses play.
    expect(spoken).not.toContain('autoplay');

    // When the recordings differ, the lead says nothing and each one says which it is.
    const mixed = media();
    const first = mixed.videos[0];
    if (first === undefined) throw new Error('the fixture has a recording');
    mixed.videos = [
      { ...first, narrated: true },
      { ...first, name: 'second', narrated: false },
    ];
    const both = renderPage(mixed);
    expect(both).not.toContain(content.VIDEOS.narrated);
    expect(both).not.toContain(content.VIDEOS.silent);
    expect(both).toMatch(/·\s+narrated/);
    expect(both).toMatch(/·\s+no sound/);
  });

  it('links a brochure to its PDF with its page count', () => {
    expect(page).toContain('href="media/brochures/portfolio-beach-product-overview.pdf"');
    expect(page).toContain('3 pages');
  });

  it('keeps SHA-256 on one line wherever the tour says it', () => {
    const term = 'SHA-256';
    expect(strings(content.TOUR).some((text) => text.includes(term))).toBe(true);
    expect(page).toContain(`<span class="nowrap">${term}</span>`);
    expect(page.split(`<span class="nowrap">${term}</span>`).join('')).not.toContain(term);
  });

  it('keeps SHA-256 on one line in a video step too, and still escapes the step', () => {
    const term = 'SHA-256';
    const withHash = media();
    const [video] = withHash.videos;
    if (video === undefined) throw new Error('the fixture has a video');
    withHash.videos = [
      { ...video, steps: [{ at: 4, text: `A <lock> is a ${term} hash over the version.` }] },
    ];
    const rendered = renderPage(withHash);
    expect(rendered).toContain(
      `<li>A &lt;lock&gt; is a <span class="nowrap">${term}</span> hash over the version.</li>`,
    );
    expect(rendered.split(`<span class="nowrap">${term}</span>`).join('')).not.toContain(term);
  });

  it('fetches the opening picture first, and offers a phone its smaller files', () => {
    const lead = content.OVERVIEW.heroShot.name;
    expect(SMALLER_WIDTHS[lead]).toEqual([720, 960, 1200]);
    const withSmaller = media();
    const shot = withSmaller.screens.get(lead);
    if (shot === undefined) throw new Error('the fixture has the lead shot');
    withSmaller.screens.set(lead, {
      ...shot,
      smaller: [
        { width: 720, file: `${lead}-720.webp` },
        { width: 960, file: `${lead}-960.webp` },
        { width: 1200, file: `${lead}-1200.webp` },
      ],
    });
    const rendered = renderPage(withSmaller);
    const images = [...rendered.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
    const opening = images.filter((img) => img.includes(`media/screens/${lead}.webp`));
    expect(opening).toHaveLength(1);
    expect(opening[0]).toContain(
      `srcset="media/screens/${lead}-720.webp 720w, media/screens/${lead}-960.webp 960w, media/screens/${lead}-1200.webp 1200w, media/screens/${lead}.webp 1440w, media/screens/${lead}-2x.webp 2880w"`,
    );
    expect(opening[0]).toContain('loading="eager"');
    expect(opening[0]).toContain('fetchpriority="high"');
    // Every other picture waits until it is near, at no raised priority (the lightbox's empty
    // image has no file until a shot is opened).
    const others = images.filter((img) => img !== opening[0] && /\ssrc="/.test(img));
    expect(others.length).toBeGreaterThan(10);
    for (const img of others) {
      expect(img).toContain('loading="lazy"');
      expect(img).not.toContain('fetchpriority');
    }
  });

  it('has every smaller file of a shot captured, each as large as the manifest says', () => {
    // The committed media: a width added to shot-widths.mjs is not served until the capture
    // writes it.
    const screens = join(site, 'media', 'screens');
    const manifest = JSON.parse(readFileSync(join(screens, 'manifest.json'), 'utf8')) as {
      shots: { name: string; smaller?: { width: number; file: string; bytes: number }[] }[];
    };
    for (const entry of manifest.shots) {
      const smaller = entry.smaller ?? [];
      expect(
        smaller.map((s) => s.width),
        entry.name,
      ).toEqual(SMALLER_WIDTHS[entry.name] ?? []);
      for (const file of smaller) {
        expect(file.file).toBe(`${entry.name}-${file.width}.webp`);
        expect(statSync(join(screens, file.file)).size, file.file).toBe(file.bytes);
      }
    }
  });

  it('fails with the script to run when a screenshot is missing', () => {
    const without = media();
    without.screens.delete('analytics');
    expect(() => renderPage(without)).toThrow(/capture-screens/);
  });
});

describe('the calmer page (issue 33)', () => {
  const page = renderPage(media());

  /** Every rule of the stylesheet, in a media block or out of one: its selectors and its body. */
  const rules = [...SITE_CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((rule) => ({
    selectors: (rule[1] ?? '').split(',').map((part) => part.trim()),
    body: rule[2] ?? '',
  }));
  /** The declarations of every rule set on exactly this selector. */
  const declarations = (selector: string): string =>
    rules
      .filter((rule) => rule.selectors.includes(selector))
      .map((rule) => rule.body)
      .join('\n');
  /** The table with this label: its markup, column headers, rows as [name, text], and what follows it. */
  function table(label: string): {
    markup: string;
    columns: string[];
    rows: string[][];
    after: string;
  } {
    const from = page.indexOf(`<table class="ledger" role="table" aria-label="${label}">`);
    const to = from === -1 ? -1 : page.indexOf('</table>', from);
    const markup = to === -1 ? '' : page.slice(from, to);
    const cells = (pattern: RegExp): string[][] =>
      [...markup.matchAll(pattern)].map((found) => found.slice(1));
    return {
      markup,
      columns: cells(/<th role="columnheader" scope="col">([^<]*)<\/th>/g).flat(),
      rows: cells(
        /<tr role="row">\s*<th role="rowheader" scope="row">([^<]*)<\/th>\s*<td role="cell">([^<]*)<\/td>\s*<\/tr>/g,
      ),
      after: to === -1 ? '' : page.slice(to + '</table>'.length).trimStart(),
    };
  }
  const named = (items: readonly { name: string; text: string }[]): string[][] =>
    items.map((item) => [escapeHtml(item.name), escapeHtml(item.text)]);

  it('sets the opening in one centred column, the picture under the words on a flat band of the sand', () => {
    const opening = page.slice(page.indexOf('<section class="hero"'), page.indexOf('</section>'));
    // The order a reader meets: the notice, the name, what it is, the actions, the note, the shot.
    const order = [
      '<p class="chip">',
      '<h1 id="hero-title">',
      '<p class="hero-lead">',
      '<div class="actions">',
      '<p class="hero-note">',
      '<div class="hero-band">',
      '<figure class="container lead-shot"',
    ].map((part) => opening.indexOf(part));
    expect(order).not.toContain(-1);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // One column: the words are centred, and no rule of the opening sets columns or a float.
    expect(declarations('.hero-inner')).toMatch(/text-align:\s*center/);
    expect(declarations('.hero-lead')).toMatch(/margin:\s*20px auto 0/);
    for (const part of ['.chip', '.actions'])
      expect(declarations(part), part).toMatch(/justify-content:\s*center/);
    const opens = rules.filter((rule) =>
      rule.selectors.some((selector) => /\.(hero|chip|actions|lead-shot)\b/.test(selector)),
    );
    expect(opens.length).toBeGreaterThan(8);
    for (const rule of opens)
      expect(rule.body, rule.selectors.join()).not.toMatch(/grid-template-columns|float\s*:/);
    // The band: the sand under a hairline, starting below the top of the picture. Flat.
    const band = declarations('.hero-band::before');
    expect(band).toMatch(/background:\s*var\(--pb-surface\)/);
    expect(band).toMatch(/border-top:\s*1px solid var\(--pb-border\)/);
    expect(band).toMatch(/inset:\s*clamp\([^;]+\) 0 0;/);
    expect(`${band}${declarations('.hero-band')}`).not.toMatch(/shadow|gradient|border-radius/);
  });

  it('sets what it brings together as two plain lists with a hairline between, and the boundary as a quiet notice', () => {
    const block = page.slice(
      page.indexOf('<div class="together"'),
      page.indexOf('<div class="subsection"'),
    );
    const { from, to, boundary } = content.OVERVIEW.together;
    // Two lists of plain points, every item in order, with nothing drawn beside any of them.
    expect(block.split('<div class="together-list">').length - 1).toBe(2);
    expect(block.split('<ul class="points">').length - 1).toBe(2);
    expect([...block.matchAll(/<li>([^<]*)<\/li>/g)].map((item) => item[1])).toEqual(
      [...from, ...to].map(escapeHtml),
    );
    expect(block).not.toMatch(/<svg|class="(scatter|ticks)"|together-(arrow|from|to)\b/);
    // No chip, no card, no arrow: the lists carry no fill, frame or corner, only the one rule.
    expect(SITE_CSS).not.toMatch(/\.scatter\b|\.together-(arrow|from|to|boundary)\b/);
    // Side by side, the one rule between them; on a phone they stack and the rule lies flat.
    expect(declarations('.together')).toMatch(
      /grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/,
    );
    expect(declarations('.together-list + .together-list')).toMatch(
      /border-left:\s*1px solid var\(--pb-border\)/,
    );
    const narrow = (
      /@media \(max-width: 640px\)\s*\{([\s\S]*?)\n\}/.exec(SITE_CSS)?.[1] ?? ''
    ).replace(/\s+/g, ' ');
    expect(narrow).toContain('.together { grid-template-columns: minmax(0, 1fr); }');
    expect(narrow).toMatch(/\.together-list \+ \.together-list \{[^}]*border-left:\s*0/);
    expect(`${declarations('.together')}${declarations('.together-list')}`).not.toMatch(
      /background|border|shadow/,
    );
    // The notice: a 6px dot and the sentence on a quiet band with a 4px corner, no frame, no bar.
    expect(block).toContain(`<p class="notice">${escapeHtml(boundary)}</p>`);
    expect(SITE_CSS).toMatch(/--radius-sm:\s*4px;/);
    const notice = declarations('.notice');
    expect(notice).toMatch(/border-radius:\s*var\(--radius-sm\)/);
    expect(notice).toMatch(/background:\s*var\(--pb-surface\)/);
    expect(notice).not.toMatch(/border(-(left|right|top|bottom|inline|block)[\w-]*)?\s*:|shadow/);
    const dot = declarations('.notice::before');
    expect(dot).toMatch(/width:\s*6px/);
    expect(dot).toMatch(/border-radius:\s*50%/);
  });

  it('lists who uses it in a quiet table: a header for each column and each row, no icon, the last roles in a line under it', () => {
    const { roles } = content.OVERVIEW;
    const { markup, columns, rows, after } = table(roles.title);
    expect(columns).toEqual([...roles.columns]);
    expect(rows).toEqual(named(roles.items));
    // One header row, and no cell outside the rows read above.
    expect(markup.split('<tr').length - 1).toBe(roles.items.length + 1);
    expect(markup.split(/<t[hd]\b/).length - 1).toBe(2 + 2 * roles.items.length);
    expect(markup).not.toMatch(/<svg|<img|class="icon"/);
    expect(after.startsWith(`<p class="fine">${escapeHtml(roles.also)}</p>`)).toBe(true);
    expect(page).not.toMatch(/class="role(s|-icon)?"/);
    expect(SITE_CSS).not.toMatch(/\.role(s|-icon)?\b/);
  });

  it('draws a table as the tool draws a quiet one, and stacks its rows on a phone', () => {
    // Small secondary words over a stronger rule, a hairline under each row; no fill, no frame
    // around it, no rule between columns, no corner, no shadow.
    expect(declarations('.ledger thead th')).toMatch(
      /border-bottom-color:\s*var\(--pb-border-strong\)/,
    );
    expect(declarations('.ledger th')).toMatch(/border-bottom:\s*1px solid var\(--pb-border\)/);
    // Every cell says where its text starts, a header cell too: a browser centres one otherwise.
    expect(declarations('.ledger th')).toMatch(/text-align:\s*left/);
    const drawn = rules.filter((rule) => rule.selectors.some((s) => /^\.ledger\b/.test(s)));
    expect(drawn.length).toBeGreaterThan(6);
    for (const rule of drawn)
      expect(rule.body, rule.selectors.join()).not.toMatch(
        /background|border-(left|right|radius)|shadow|overflow-x|white-space/,
      );
    // On a phone every part of the table is a block, so a row reads name first, then the text,
    // and nothing scrolls sideways. The header row leaves the view but stays in the table.
    const phone = /@media \(max-width: 640px\)\s*\{([\s\S]*?)\n\}/.exec(SITE_CSS)?.[1] ?? '';
    expect(phone.replace(/\s+/g, ' ')).toContain(
      '.ledger, .ledger tbody, .ledger tr, .ledger th, .ledger td { display: block; }',
    );
    const head = /\.ledger thead\s*\{([^}]*)\}/.exec(phone)?.[1] ?? '';
    expect(head).toMatch(/clip-path:\s*inset\(50%\)/);
    expect(head).not.toMatch(/display\s*:/);
  });

  it('keeps the controls in the one dark band, as a list in two columns: a title and its text under a hairline, no icon', () => {
    expect(page.split('class="band band-deep').length - 1).toBe(1);
    const from = page.indexOf('class="band band-deep controls"');
    expect(from).not.toBe(-1);
    const band = page.slice(from, page.indexOf('</section>', from));
    const items = [
      ...band.matchAll(
        /<li class="control" data-reveal>\s*<h3>([^<]*)<\/h3>\s*<p>([^<]*)<\/p>\s*<\/li>/g,
      ),
    ].map((item) => item.slice(1));
    expect(items).toEqual(named(content.CONTROLS.items));
    expect(band.split('<li').length - 1).toBe(content.CONTROLS.items.length);
    expect(band).not.toMatch(/<svg|<img|class="(icon|control-icon)"/);
    expect(SITE_CSS).not.toMatch(/\.control-icon\b/);
    expect(declarations('.control-grid')).toMatch(
      /grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/,
    );
    expect(declarations('.control')).toMatch(/border-top:\s*1px solid var\(--pb-deep-border\)/);
    // What is not part of the prototype stays, as the same notice in the band's own colours.
    expect(band).toContain(
      `<p class="notice" data-reveal>${escapeHtml(content.CONTROLS.boundary)}</p>`,
    );
    expect(declarations('.band-deep .notice')).toMatch(/background:\s*var\(--pb-deep-card\)/);
    expect(declarations('.band-deep .notice')).toMatch(/color:\s*var\(--pb-on-deep-muted\)/);
  });

  it('lists the roadmap in a quiet table, and says once, over it, that all of it is planned', () => {
    const { roadmap } = content.TOUR;
    const { markup, columns, rows } = table(roadmap.title);
    expect(columns).toEqual([...roadmap.columns]);
    expect(rows).toEqual(named(roadmap.items));
    expect(markup.split('<tr').length - 1).toBe(roadmap.items.length + 1);
    expect(markup.split(/<t[hd]\b/).length - 1).toBe(2 + 2 * roadmap.items.length);
    expect(markup).not.toMatch(/<svg|<img|class="(icon|status)/);
    // No card and no state on each row: the lead over the table says it for every row, which
    // holds only while every item is planned.
    const from = page.indexOf('<div class="roadmap"');
    const block = page.slice(from, page.indexOf('</table>', from));
    expect(block).toContain(`<p>${escapeHtml(roadmap.lead)}</p>`);
    expect(roadmap.lead).toMatch(/^Planned work\b/);
    expect(new Set(roadmap.items.map((item) => item.status))).toEqual(new Set(['Planned']));
    expect(page).not.toMatch(/class="(roadmap-list|status)\b/);
    expect(SITE_CSS).not.toMatch(/\.roadmap-list\b|\.status\b/);
  });

  it('keeps only the icons the page still draws', () => {
    const source = readFileSync(join(here, 'render', 'icons.ts'), 'utf8');
    const kept = [...source.matchAll(/^ {2}(\w+):\s*'([^']+)',$/gm)].map((found) => ({
      name: found[1] ?? '',
      drawing: found[2] ?? '',
    }));
    expect(kept.map((icon) => icon.name)).toEqual([
      'play',
      'arrow',
      'download',
      'check',
      'sun',
      'moon',
      'menu',
      'close',
    ]);
    for (const { name, drawing } of kept) {
      expect(isIconName(name), name).toBe(true);
      expect(page, name).toContain(drawing);
    }
    // The eleven that stood over a role or a control went with the cards.
    for (const name of [
      'compass',
      'layers',
      'seal',
      'people',
      'ledger',
      'key',
      'wall',
      'lock',
      'phone',
      'review',
      'flask',
    ])
      expect(isIconName(name), name).toBe(false);
  });
});

describe('the artifact fragment', () => {
  const built = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Portfolio Beach</title>
    <meta name="robots" content="noindex" />
    <style>:root{--pb-bg:#ffffff}</style>
    <script>document.documentElement.classList.add('js');</script>
    <script type="module" crossorigin src="./assets/index-abc.js"></script>
    <link rel="stylesheet" crossorigin href="./assets/index-abc.css">
  </head>
  <body>
    <a class="skip-link" href="#main">Skip to the content</a>
    <header class="site-header"><a href="https://demo.example/x" target="_blank">Open</a></header>
    <main id="main"><img src="media/screens/home.webp" srcset="media/screens/home.webp 1440w, media/screens/home-2x.webp 2880w" /><video poster="media/videos/tour.webp"><source src="media/videos/tour.webm" /></video></main>
  </body>
</html>`;
  const fragment = toFragment(built, 'Portfolio Beach website');

  it('is no document: no doctype, no html, head or body tag, no meta and no inline script', () => {
    expect(fragment).not.toMatch(/<!doctype|<html[\s>]|<head[\s>]|<body[\s>]|<meta\b/i);
    expect(fragment).not.toContain("classList.add('js')");
    // The page's own <header> is markup, not the document's head.
    expect(fragment).toContain('<header class="site-header">');
  });

  it('holds the title, then the stylesheet and the inline style, then the markup, then the script', () => {
    expect(fragment.startsWith('<title>Portfolio Beach website</title>\n')).toBe(true);
    const order = [
      '<title>',
      '<link rel="stylesheet"',
      '<style>',
      '<a class="skip-link"',
      '</main>',
      '<script type="module"',
    ].map((part) => fragment.indexOf(part));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(fragment.trimEnd().endsWith('</script>')).toBe(true);
    expect(fragment.split('<script').length - 1).toBe(1);
  });

  it('names the stylesheet and the script by the path they are published at, with no "./"', () => {
    expect(fragment).toContain('href="assets/index-abc.css"');
    expect(fragment).toContain('src="assets/index-abc.js"');
    expect(fragment).not.toContain('"./');
  });

  it('refuses a page it cannot make a fragment from', () => {
    expect(() => toFragment('<html><head></head><body><p>x</p></body></html>', 'A page')).toThrow(
      /stylesheet/,
    );
    expect(() => toFragment('<p>no document</p>', 'A page')).toThrow(/<head>/);
  });

  it('leaves no inline script in the markup, however the page spells or nests one', () => {
    const page = (body: string): string =>
      `<html><head><link rel="stylesheet" href="./a.css"><style>b{}</style></head><body>${body}<script type="module" src="./a.js"></script ></body></html>`;
    // An end tag with a space, in capitals, and one script cut into another: taking the inner
    // one out leaves the outer one's pieces side by side, so one pass is not enough.
    const nested = toFragment(
      page('<p>kept</p><SCRIPT>one()</SCRIPT ><scr<script>two()</script>ipt>three()</script>'),
      'A page',
    );
    expect(nested).toContain('<p>kept</p>');
    expect(nested).not.toMatch(/one\(\)|two\(\)|three\(\)/);
    expect(nested.match(/<script\b/gi)).toHaveLength(1);
    expect(nested).toContain('src="a.js"');
    // A script that never ends cannot be taken out: the page is refused, not passed on.
    const unended = page('<p>x</p>').replace('</body>', '<script>open()</body>');
    expect(() => toFragment(unended, 'A page')).toThrow(/script element/);
  });

  it('names every relative file that must sit beside it, and no address elsewhere', () => {
    expect(fragmentFiles(fragment)).toEqual([
      'assets/index-abc.css',
      'assets/index-abc.js',
      'media/screens/home-2x.webp',
      'media/screens/home.webp',
      'media/videos/tour.webm',
      'media/videos/tour.webp',
    ]);
  });

  it('takes the address of the demo from the environment: http or https, or none', () => {
    expect(demoAddress(undefined)).toBeNull();
    expect(demoAddress('  ')).toBeNull();
    expect(demoAddress(' https://demo.example/preview ')).toBe('https://demo.example/preview');
    expect(() => demoAddress('demo/index.html')).toThrow(/absolute/);
    expect(() => demoAddress('javascript:alert(1)')).toThrow(/http/);
  });

  it('has a title of two to four words', () => {
    const words = content.SITE.artifactTitle.split(/\s+/).length;
    expect(words).toBeGreaterThanOrEqual(2);
    expect(words).toBeLessThanOrEqual(4);
  });
});

/** The link elements of a page that name a file at an address rather than carry it as data. */
const linkedFiles = (page: string): string[] =>
  page.match(/<link\b(?![^>]*\bhref="data:)[^>]*>/g) ?? [];

describe('the 404 page', () => {
  it('is self-contained, links to the base path it was built for and carries the notice', () => {
    const page = renderNotFound(':root{--pb-bg:#ffffff}', '/portfolio-beach');
    expect(page).toContain('href="/portfolio-beach/"');
    expect(renderNotFound('', '/')).toContain('href="/"');
    expect(page).toContain(content.SITE.footer);
    expect(page).not.toMatch(/<(script|img)\b/);
    expect(linkedFiles(page)).toEqual([]);
  });

  it('carries the tab icon as data, so the browser asks for no /favicon.ico', () => {
    // Without an icon the browser asks for /favicon.ico, the host answers with this page again,
    // and the console shows an error. The icon is the web app's own, href for href.
    const page = renderNotFound('', '/');
    const icon = /<link rel="icon" type="image\/svg\+xml" href="(data:[^"]+)" \/>/.exec(page);
    expect(WEB_ICON_HREF.startsWith('data:image/svg+xml,%3Csvg')).toBe(true);
    expect(icon?.[1]).toBe(WEB_ICON_HREF);
  });
});

describe('the head of the landing page (src/render/head.ts)', () => {
  const built = [
    'assets/index-Co9PAHr4.css',
    'assets/IBMPlexSans-Regular-Latin1-BUjEsRx4.woff2',
    'assets/IBMPlexSans-Regular-Latin2-DVrf9P05.woff2',
    'assets/IBMPlexSans-Medium-Latin1-B2CuUu4P.woff2',
    'assets/IBMPlexSans-SemiBold-Latin1-C_hZ-yK.woff2',
    'assets/IBMPlexMono-Regular-Latin1-BsnL3gsb.woff2',
    'assets/CormorantGaramond-SemiBold-Latin-Co1r35X9.woff2',
    'assets/CormorantGaramond-SemiBold-LatinExt-DaBc-lu7.woff2',
  ];

  it('preloads the two faces the opening is set in, its text and its title, and no other', () => {
    // The regular of the sans and the Latin file of the display face (decision 0036): the
    // semibold of the sans, which only the buttons wear now, loads on its own, as does the
    // display face's extended file, which the page's words do not reach.
    expect(openingFonts(built)).toEqual([
      'assets/IBMPlexSans-Regular-Latin1-BUjEsRx4.woff2',
      'assets/CormorantGaramond-SemiBold-Latin-Co1r35X9.woff2',
    ]);
    const preloads = siteHead(openingFonts(built)).match(/<link rel="preload"[^>]*>/g) ?? [];
    expect(preloads).toHaveLength(2);
    for (const link of preloads) {
      expect(link).toMatch(
        / href="\.\/assets\/(IBMPlexSans-Regular-Latin1|CormorantGaramond-SemiBold-Latin)-[\w-]+\.woff2"/,
      );
      expect(link).toContain(' as="font" type="font/woff2"');
      // A font is fetched without credentials: a preload without crossorigin is not used, and the
      // face downloads twice.
      expect(link).toMatch(/ crossorigin(?=[ />])/);
    }
  });

  it('fails a build whose stylesheet no longer sets a face it preloads', () => {
    expect(() => openingFonts(built.filter((file) => !file.includes('Cormorant')))).toThrow(
      /CormorantGaramond-SemiBold-Latin/,
    );
    // The extended file alone does not stand in for the Latin one.
    expect(() =>
      openingFonts(built.filter((file) => !file.includes('CormorantGaramond-SemiBold-Latin-'))),
    ).toThrow(/CormorantGaramond-SemiBold-Latin/);
  });

  it('keeps the tab icon and colours the browser bar with the page background of each theme', () => {
    const { light, dark } = tokenSets();
    const head = siteHead([]);
    expect(head).toContain('<link rel="icon" href="favicon.svg" type="image/svg+xml" />');
    expect(head).toContain(
      `<meta name="theme-color" content="${light.bg}" media="(prefers-color-scheme: light)" data-theme-bar />`,
    );
    expect(head).toContain(
      `<meta name="theme-color" content="${dark.bg}" media="(prefers-color-scheme: dark)" data-theme-bar />`,
    );
    // Every bar tag of the head is one the theme switch keeps with the page (theme-bar.ts).
    const tags = head.match(/<meta name="theme-color"[^>]*>/g) ?? [];
    expect(tags).toHaveLength(2);
    for (const tag of tags) expect(tag).toMatch(/ data-theme-bar(?=[ />])/);
    expect(BAR_TAGS).toBe('meta[name="theme-color"][data-theme-bar]');
  });

  it('gives the browser bar the background of the theme picked with the switch', () => {
    const { light, dark } = tokenSets();
    const tags = () => [{ content: light.bg }, { content: dark.bg }];
    const picked = tags();
    followTheme(picked, 'dark', ` ${dark.bg} `);
    expect(picked).toEqual([{ content: dark.bg }, { content: dark.bg }]);
    followTheme(picked, 'light', light.bg);
    expect(picked).toEqual([{ content: light.bg }, { content: light.bg }]);
    // No theme picked: the system setting decides, so the head's two colours stay.
    for (const theme of [null, '', 'auto']) {
      const untouched = tags();
      followTheme(untouched, theme, dark.bg);
      expect(untouched).toEqual(tags());
    }
    // No colour from the stylesheet: nothing is written.
    const blank = tags();
    followTheme(blank, 'dark', '  ');
    expect(blank).toEqual(tags());
  });

  it('reads the bar colour from the token the page background is painted with', () => {
    // The script reads this token after the switch; the body is painted with it in both themes.
    expect(PAGE_BACKGROUND).toBe('--pb-bg');
    expect(SITE_CSS).toMatch(/\nbody \{[^}]*\n {2}background: var\(--pb-bg\);/);
    const css = tokensCss();
    const { light, dark } = tokenSets();
    expect(css).toContain(`:root{color-scheme:light;`);
    expect(css).toContain(`${PAGE_BACKGROUND}:${light.bg}`);
    expect(css).toContain(`:root[data-theme="dark"]{color-scheme:dark;`);
    expect(css).toContain(`${PAGE_BACKGROUND}:${dark.bg}`);
  });

  it("gives a link preview the page's own title and description, and no address", () => {
    const document = readFileSync(join(site, 'index.html'), 'utf8').replace(/\s+/g, ' ');
    expect(document).toContain(`<title>${content.SITE.name}</title>`);
    expect(document).toContain(`name="description" content="${content.SITE.description}"`);
    const head = siteHead([]);
    expect(head).toContain('<meta property="og:type" content="website" />');
    expect(head).toContain(`<meta property="og:site_name" content="${content.SITE.name}" />`);
    expect(head).toContain(`<meta property="og:title" content="${content.SITE.name}" />`);
    expect(head).toContain(
      `<meta property="og:description" content="${escapeHtml(content.SITE.description)}" />`,
    );
    // An image or an address would have to be absolute, and the site's address is not settled.
    expect(head).not.toMatch(/og:(image|url)|https?:/);
  });
});

describe("the brand's colours (decision 0036)", () => {
  /** Every rule of the stylesheet, in a media block or out of one: its selectors and its body. */
  const rules = [...SITE_CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((rule) => ({
    selectors: (rule[1] ?? '').split(',').map((part) => part.trim()),
    body: rule[2] ?? '',
  }));
  const declarations = (selector: string): string =>
    rules
      .filter((rule) => rule.selectors.includes(selector))
      .map((rule) => rule.body)
      .join('\n');
  /** The selectors of every rule whose declarations match, in order. */
  const selectorsWith = (pattern: RegExp): string[] =>
    rules.filter((rule) => pattern.test(rule.body)).flatMap((rule) => rule.selectors);

  it('colours a link with the accent ink, since the text is now the navy the primary is', () => {
    const link = declarations('a');
    expect(link).toMatch(/(^|\s)color:\s*var\(--pb-accent-ink\)/);
    expect(link).toMatch(/text-decoration-color:\s*rgba\(var\(--pb-accent-ink-rgb\), 0\.4\)/);
    expect(declarations('a:hover')).toMatch(/text-decoration-color:\s*var\(--pb-accent-ink\)/);
    // What reads as a link without being an anchor in the text: the list of steps under a
    // video, and a link of the tour under the pointer.
    expect(declarations('.steps summary')).toMatch(/color:\s*var\(--pb-accent-ink\)/);
    expect(declarations('.tour-nav a:hover')).toMatch(/(^|\s)color:\s*var\(--pb-accent-ink\)/);
    // The primary is left to buttons: it colours no rule of a plain link.
    expect(`${link}${declarations('a:hover')}`).not.toContain('--pb-primary');
  });

  it('wears brass on the small labels over a title and under the section in view, and nowhere else', () => {
    expect(selectorsWith(/--pb-brass-ink\b/).sort()).toEqual([
      '.eyebrow',
      '.feature-kicker',
      '.feature-number',
    ]);
    for (const label of ['.eyebrow', '.feature-kicker', '.feature-number'])
      expect(declarations(label), label).toMatch(/color:\s*var\(--pb-brass-ink\)/);
    // On the navy band the label is the light brass.
    expect(selectorsWith(/--pb-deep-accent\b/)).toEqual(['.band-deep .eyebrow']);
    expect(declarations('.band-deep .eyebrow')).toMatch(/color:\s*var\(--pb-deep-accent\)/);
    // The line under the section in view, as the tool draws one under its current tab.
    expect(selectorsWith(/--pb-brass-line\b/)).toEqual([".site-nav a[aria-current='true']::after"]);
    const line = declarations(".site-nav a[aria-current='true']::after");
    expect(line).toMatch(/height:\s*2px/);
    expect(line).toMatch(/background:\s*var\(--pb-brass-line\)/);
    // Raw brass has no property of its own to read.
    expect(tokensCss()).not.toMatch(/--pb-brass:/);
  });

  it('keeps the accent for focus and for marks, and sets no word in it', () => {
    expect(declarations(':focus-visible')).toMatch(/outline:\s*2px solid var\(--pb-accent\)/);
    expect(declarations('.notice::before')).toMatch(/background:\s*var\(--pb-accent\)/);
    // On the navy band both are the accent lightened, not the band's brass.
    expect(declarations('.band-deep :focus-visible')).toMatch(
      /outline-color:\s*var\(--pb-deep-focus\)/,
    );
    expect(declarations('.band-deep .notice::before')).toMatch(
      /background:\s*var\(--pb-deep-focus\)/,
    );
    // The one rule that sets the accent as a colour draws the stroke of a tick, not a word.
    expect(selectorsWith(/(^|[;\s])color:\s*var\(--pb-(accent|deep-focus)\)/)).toEqual([
      '.ticks .icon',
    ]);
  });

  it("draws a focused video's ring on its frame, which clips the video's own", () => {
    // The frame cuts its video to the rounded corners, and with it the ring the video draws for
    // itself. The frame stands on the page, where the accent is 3 to 1 in both themes.
    expect(declarations('.video-frame')).toMatch(/overflow:\s*hidden/);
    const ring = declarations('.video-frame:has(video:focus-visible)');
    expect(ring).toMatch(/outline:\s*2px solid var\(--pb-accent\)/);
    expect(ring).toMatch(/outline-offset:\s*2px/);
  });

  it('sets the panel band, the footer and a notice on the sand, and what stands apart on the card', () => {
    expect(declarations('.band-surface')).toMatch(/--band-bg:\s*var\(--pb-surface\)/);
    expect(declarations('.site-footer')).toMatch(/--band-bg:\s*var\(--pb-surface\)/);
    expect(declarations('.notice')).toMatch(/background:\s*var\(--pb-surface\)/);
    // The tour's links and the demo's card, and the frame of each screenshot and each cover.
    for (const card of ['.tour-nav a', '.demo-card'])
      expect(declarations(card), card).toMatch(/background:\s*var\(--pb-card\)/);
    for (const frame of ['.shot', '.brochure-cover', '.lightbox'])
      expect(declarations(frame), frame).toMatch(/background:\s*var\(--pb-shot\)/);
    // The page itself and the header stay the page colour.
    for (const page of ['body', '.site-header', '.band-plain'])
      expect(declarations(page), page).toMatch(/(background|--band-bg):\s*var\(--pb-bg\)/);
  });
});

describe('the look (decision 0026)', () => {
  const page = renderPage(media());
  const lost = renderNotFound(':root{--pb-bg:#ffffff}', '/');

  it('draws no beach: no scene, no wave dividers, no wave under a label, no sand bands', () => {
    for (const markup of [page, lost]) {
      expect(markup).not.toMatch(/class="(scene|crest|ripple)\b/);
      expect(markup).not.toMatch(/band-(sand|shore)/);
      expect(markup).not.toContain('scene-sky');
    }
    expect(SITE_CSS).not.toMatch(/\.(scene|crest|ripple)\b|band-(sand|shore)|@keyframes/);
  });

  it('sets no capitals and no tracked lettering: only the headings draw their letters closer', () => {
    expect(SITE_CSS).not.toMatch(/text-transform\s*:\s*uppercase/i);
    const tracking = [...SITE_CSS.matchAll(/letter-spacing\s*:\s*([^;]+);/g)].map((m) =>
      (m[1] ?? '').trim(),
    );
    expect(tracking.length).toBeGreaterThan(0);
    for (const value of tracking) {
      const em = /^(-?[\d.]+)em$/.exec(value);
      expect(value === '0' || (em !== null && Number(em[1]) <= 0.01), value).toBe(true);
    }
  });

  it('sets the display face on the titles and the name only, in one weight with lining figures', () => {
    // Decision 0036: the face is for where the brand speaks, the name and the titles. A label, a
    // paragraph, a figure, a table, a button and a card's own heading stay in the sans.
    const display: Record<string, string> = {};
    for (const [, selector, body] of SITE_CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!(body ?? '').includes('--pb-font-display')) continue;
      display[(selector ?? '').trim().replace(/\s+/g, ' ')] = body ?? '';
    }
    expect(Object.keys(display).sort()).toEqual(
      ['.brochure h3', '.feature h3', '.subhead', '.video h3', '.wordmark', 'h1, h2'].sort(),
    );
    for (const [selector, body] of Object.entries(display)) {
      expect(body, selector).toMatch(/font-family:\s*var\(--pb-font-display\);/);
      // One weight; the face's own figures are old-style, where a 1 reads as a capital I.
      expect(body, selector).toMatch(/font-weight:\s*600;/);
      expect(body, selector).toMatch(/font-variant-numeric:\s*lining-nums;/);
      // The titles draw their letters a little closer; the name not at all.
      expect(body, selector).toMatch(
        selector === '.wordmark' ? /letter-spacing:\s*0;/ : /letter-spacing:\s*-0\.005em;/,
      );
    }
    // No other rule changes the weight of a title, so the one bundled weight is the only one asked.
    expect(SITE_CSS).not.toMatch(/font-style\s*:\s*italic/);
    // The page's text and everything that does not say otherwise is the sans.
    expect(/\nbody\s*\{([^}]*)\}/.exec(SITE_CSS)?.[1] ?? '').toMatch(
      /font-family:\s*var\(--pb-font-ui\);/,
    );
    // A stylesheet names no font: the faces are declared once, in the web app's fonts.css.
    expect(SITE_CSS.replace(/@import[^;]+;/g, '')).not.toMatch(
      /Cormorant|Georgia|IBM Plex|(?<![\w-])serif\b/,
    );
  });

  it('keeps no beach in its small marks: no shell for an icon, no accent dash for a list point', () => {
    // The scene and the waves went; the shell that marked the synthetic data went with them.
    // A role and a control now name no icon at all: each is a name and its text (issue 33).
    expect(isIconName('shell')).toBe(false);
    for (const item of [...content.CONTROLS.items, ...content.OVERVIEW.roles.items])
      expect(Object.keys(item).sort(), item.name).toEqual(['name', 'text']);
    // A list point is marked by a hairline in the rule colour, never by a dash in the accent,
    // which is the bullet of a generated landing page.
    const marker = /\.points li::before\s*\{([^}]*)\}/.exec(SITE_CSS)?.[1] ?? '';
    expect(marker).toMatch(/background\s*:\s*var\(--pb-border-strong\)/);
    expect(marker).toMatch(/height\s*:\s*1px/);
    expect(marker).not.toContain('--pb-accent');
  });

  it('sets the 404 page in the product faces, carried in the page itself', () => {
    // The page is served at any address, so it can ask for no file: the three faces it uses
    // travel inside it (the sans for its text and its button, the display face for the name and
    // the heading), and it still names no other file.
    const faces = [...lost.matchAll(/@font-face\{([^}]*)\}/g)].map((m) => m[1] ?? '');
    const first = (stack: string): string => stack.split(',')[0]?.trim().replace(/"/g, '') ?? '';
    const ui = first(tokenSets().fonts.ui);
    const display = first(tokenSets().fonts.display);
    expect(display).not.toBe(ui);
    expect(
      faces.map((face) => [
        /font-family:'([^']+)'/.exec(face)?.[1],
        /font-weight:(\d+)/.exec(face)?.[1],
      ]),
    ).toEqual([
      [ui, '400'],
      [ui, '600'],
      [display, '600'],
    ]);
    for (const face of faces)
      expect(face).toMatch(
        /src:url\(data:font\/woff2;base64,[A-Za-z0-9+/=]{20000,}\) format\('woff2'\)/,
      );
    // The name and the heading read the display stack, with lining figures; the body the sans.
    const rule = (selector: string): string =>
      new RegExp(`\\n${selector}\\{([^}]*)\\}`).exec(lost)?.[1] ?? '';
    for (const selector of ['p\\.wordmark', 'h1']) {
      expect(rule(selector), selector).toContain('font-family:var(--pb-font-display)');
      expect(rule(selector), selector).toContain('font-weight:600');
      expect(rule(selector), selector).toContain('font-variant-numeric:lining-nums');
    }
    expect(rule('p\\.wordmark')).toContain('letter-spacing:0');
    expect(rule('h1')).toContain('letter-spacing:-.005em');
    expect(rule('body')).toContain('font-family:var(--pb-font-ui)');
    expect(lost.match(/--pb-font-display/g)).toHaveLength(2);
    // No url() names a file: each carries its data, or points at the stamp's own mask, in the
    // page (#) or inside the tab icon's data (%23).
    expect(lost).not.toMatch(
      /url\((?!data:|#pb-mark-perforations-lost\)|%23pb-mark-perforations\))/,
    );
    expect(lost).not.toMatch(/<(script|img)\b/);
    expect(linkedFiles(lost)).toEqual([]);
  });

  it('hides the name only in the header on the narrowest phones, never in the footer', () => {
    // The footer's wordmark has the same mark and name, so a bare .wordmark rule would hide its
    // name too, where there is room for it.
    expect(page).toContain('<p class="wordmark wordmark-footer">');
    const narrow = /@media \(max-width: 400px\)\s*\{([\s\S]*?)\n\}/.exec(SITE_CSS)?.[1] ?? '';
    expect(narrow).toContain('.site-header .wordmark > span');
    const selectors = [...narrow.matchAll(/([^{}]+)\{/g)].map((m) => (m[1] ?? '').trim());
    expect(selectors.length).toBeGreaterThan(0);
    for (const selector of selectors) expect(selector).toMatch(/^\.site-header /);
  });

  it('rounds nothing into a pill: a full radius only on a dot', () => {
    expect(SITE_CSS).not.toMatch(/border-radius\s*:\s*999px/);
    for (const [, body] of SITE_CSS.matchAll(/\{([^{}]*border-radius\s*:\s*50%[^{}]*)\}/g))
      expect(body).toMatch(/width\s*:\s*6px/);
  });

  it('shows the product in the opening, and the prototype notice beside the name', () => {
    const opening = page.slice(page.indexOf('<section class="hero"'), page.indexOf('</section>'));
    expect(opening).toContain(`alt="${escapeHtml(content.OVERVIEW.heroShot.alt)}"`);
    expect(opening).toContain(content.SITE.notice);
    expect(opening).toContain(content.SITE.noticeDetail);
  });
});

describe("the mark: the web app's stamp (decisions 0029 and 0030)", () => {
  const page = renderPage(media());
  const lost = renderNotFound(':root{--pb-bg:#ffffff}', '/');
  /** The stamps set in a page, as written. */
  const marks = (markup: string): string[] =>
    markup.match(/<svg\b[^>]*\bclass='mark'[\s\S]*?<\/svg>/g) ?? [];
  /** A stamp set in a page, put back as the icon has it: its size, its class and its id's ending. */
  const asIcon = (svg: string | undefined, size: number, slot: string): string =>
    (svg ?? '')
      .replace(" class='mark' ", " class='pb-mark' ")
      .replace(` width='${size}' height='${size}' `, " width='64' height='64' ")
      .replaceAll(`pb-mark-perforations-${slot}`, 'pb-mark-perforations');

  it("serves the web app's tab icon as favicon.svg, decoded and otherwise as it is", () => {
    expect(WEB_ICON_SVG.startsWith("<svg xmlns='http://www.w3.org/2000/svg' ")).toBe(true);
    expect(renderFavicon()).toBe(WEB_ICON_SVG);
  });

  it('sets that stamp beside the name in the header, the footer and the 404 page, changed only in size, class and id', () => {
    const [header, footer, ...others] = marks(page);
    expect(others).toEqual([]);
    expect(asIcon(header, 24, 'header')).toBe(WEB_ICON_SVG);
    expect(asIcon(footer, 24, 'footer')).toBe(WEB_ICON_SVG);
    expect(page).toContain(`<a class="wordmark" href="#top">${header}<span>`);
    expect(page).toContain(`<p class="wordmark wordmark-footer">${footer}<span>`);
    const [only, ...more] = marks(lost);
    expect(more).toEqual([]);
    expect(asIcon(only, 24, 'lost')).toBe(WEB_ICON_SVG);
    expect(lost).toContain(`<p class="wordmark">${only}${content.SITE.name}</p>`);
    // Decoration beside the name: a reader hears the name, and the keyboard passes the drawing.
    expect(WEB_ICON_SVG).toContain(" focusable='false' aria-hidden='true'>");
  });

  it('draws the stamp out by an eighth of its box, so its paper sits on the text edge as in the tool', () => {
    // Its box keeps its 24px where the header's link holds the stamp alone (up to 400px wide): the
    // reset's max-width would otherwise squeeze the drawing to the link's 18px.
    expect(SITE_CSS).toMatch(
      /\.wordmark > \.mark \{\s*margin-inline: calc\(24px \/ -8\);\s*max-width: none;\s*\}/,
    );
    expect(lost).toContain('.wordmark>.mark{margin-inline:calc(24px / -8)}');
  });

  it('gives every id on a page to one element, and every reference an id to find', () => {
    for (const markup of [page, lost]) {
      const ids = [...markup.matchAll(/\sid=["']([^"']+)["']/g)].map((m) => m[1] ?? '');
      expect(new Set(ids).size).toBe(ids.length);
      const refs = [...markup.matchAll(/url\(#([^)]+)\)/g)].map((m) => m[1] ?? '');
      expect(refs).toHaveLength(marks(markup).length);
      for (const ref of refs) expect(ids).toContain(ref);
    }
  });

  it('keeps no three-bar mark beside the stamp, in the source or in a page', () => {
    const sources = readdirSync(here, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.(ts|css)$/.test(file) && !file.endsWith('.test.ts'))
      .map((file) => readFileSync(join(here, file), 'utf8'));
    expect(sources.length).toBeGreaterThan(10);
    for (const text of [...sources, page, lost]) expect(text).not.toMatch(/mark-(tile|bar)/);
  });

  it('sets the same stamp before the name on every brochure sheet, where no bars are drawn any more', () => {
    const css = readFileSync(join(site, 'brochures', 'brochure.css'), 'utf8');
    // The bars were three gradients on a square before the name.
    expect(css).not.toMatch(/mark-(tile|bar)|\.wordmark::before|gradient/);
    // The stamp's box is the room the bars took; the drawing is a third larger, so its paper,
    // three quarters of the box, is as wide as that room.
    expect(/\.wordmark > \.mark \{([^}]*)\}/.exec(css)?.[1]?.trim().split(/;\s*/)).toEqual([
      'flex: none',
      'width: 12pt',
      'height: 12pt',
      'transform: scale(calc(4 / 3))',
      '',
    ]);
    // The templates draw no mark themselves: the script sets one before each name, each with
    // an id of its own in the document.
    const script = readFileSync(join(site, 'scripts', 'make-brochures.mjs'), 'utf8');
    expect(script).toContain("querySelectorAll('.wordmark')");
    expect(script).toContain('stampInline(16, `brochure-${i + 1}`)');
    for (const file of readdirSync(join(site, 'brochures')).filter((f) => f.endsWith('.html'))) {
      const sheets = readFileSync(join(site, 'brochures', file), 'utf8');
      expect(sheets, file).not.toMatch(/<svg\b/);
      expect(sheets.split('<span class="wordmark">').length - 1, file).toBe(
        sheets.split('<section class="page').length - 1,
      );
    }
  });

  it('sets the brochures in the brand: the cover on the page colour with the standard stamp, the inner sheets on the card colour', () => {
    const css = readFileSync(join(site, 'brochures', 'brochure.css'), 'utf8');
    const rule = (selector: string): string[] =>
      (
        new RegExp(`\\n${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`).exec(
          css,
        )?.[1] ?? ''
      )
        .trim()
        .split(/;\s*/)
        .filter((declaration) => declaration !== '');
    // The cover keeps the page colour; every other sheet is on the card colour, near white.
    expect(rule('.page')).toContain('background: var(--pb-card)');
    expect(rule('.page.cover')).toEqual(['background: var(--pb-bg)']);
    // On the cover, the stamp's standard drawing at 48pt, its paper on the text edge.
    expect(rule('.cover-head .wordmark > .mark')).toEqual([
      'width: 48pt',
      'height: 48pt',
      'margin-inline: -6pt',
      'transform: none',
    ]);
    // The titles in the display face, with lining figures and the titles' spacing.
    for (const title of ['h1', 'h2'])
      expect(rule(title), title).toEqual(
        expect.arrayContaining([
          'font-family: var(--pb-font-display)',
          'font-weight: 600',
          'letter-spacing: -0.005em',
          'font-variant-numeric: lining-nums',
        ]),
      );
    // One short brass rule, under the cover's title, and the brass ink for the small labels only.
    expect(rule('h1::after')).toContain('background: var(--pb-brass-line)');
    expect(css.split('var(--pb-brass-line)').length - 1).toBe(1);
    for (const label of ['.kicker', '.page-head .title', '.step .mark'])
      expect(rule(label), label).toContain('color: var(--pb-brass-ink)');
    expect(css.split('var(--pb-brass-ink)').length - 1).toBe(3);
    // No tracking: a title's -0.005em at most.
    for (const [, value] of css.matchAll(/letter-spacing: ([^;]+);/g))
      expect(['0', '-0.005em'], value).toContain(value);
    // The script sets the standard drawing on each cover's name, the small one at every head.
    const script = readFileSync(join(site, 'scripts', 'make-brochures.mjs'), 'utf8');
    expect(script).toContain("standardStampInline(64, 'brochure-cover')");
    expect(script).toContain("name.closest('.cover-head') === null ? stamps[i] : cover");
    for (const file of readdirSync(join(site, 'brochures')).filter((f) => f.endsWith('.html'))) {
      const sheets = readFileSync(join(site, 'brochures', file), 'utf8');
      expect(sheets.split('<section class="page cover">').length - 1, file).toBe(1);
      expect(sheets, file).toMatch(/<header class="cover-head">\s*<span class="wordmark">/);
    }
  });

  it("sets the recordings' cover as the brand's: the lake navy card, its two marks and the display face", () => {
    const overlay = readFileSync(join(site, 'scripts', 'lib', 'demo-overlay.mjs'), 'utf8');
    // No scene behind the title and no capitals; the card is the deep token to the frame's edges,
    // the title in the display face in limestone, the label in light brass, the notice muted over
    // a hairline, and the marks on a tile of the page colour (their ink is the card's navy).
    expect(overlay).not.toMatch(/gradient|--pb-scene-|text-transform/);
    expect(overlay).toMatch(
      /#pbd-title \{ position: absolute; inset: 0;[^}]*background: var\(--pb-deep\);/,
    );
    expect(overlay).toMatch(
      /\.pbd-heading \{[^}]*font-family: var\(--pb-font-display\);[^}]*color: var\(--pb-on-deep\);/,
    );
    expect(overlay).toMatch(/\.pbd-kicker \{[^}]*color: var\(--pb-deep-accent\);/);
    expect(overlay).toMatch(
      /\.pbd-note \{[^}]*border-top: 1px solid var\(--pb-deep-border\);[^}]*color: var\(--pb-on-deep-muted\);/,
    );
    expect(overlay).toMatch(/\n\.pbd-marks \{ [^\n]*background: var\(--pb-bg\); \}\n/);
    const tracking = [...overlay.matchAll(/letter-spacing\s*:\s*([^;]+);/g)].map((m) =>
      (m[1] ?? '').trim(),
    );
    expect(tracking.length).toBeGreaterThan(0);
    for (const value of tracking) {
      const em = /^(-?[\d.]+)em$/.exec(value);
      expect(value === '0' || (em !== null && Number(em[1]) <= 0.01), value).toBe(true);
    }
    // The stamp presses in, then the postmark, then its lines draw: each once, with the tool's
    // motion tokens, and nothing goes past its place.
    expect(
      [...overlay.matchAll(/@keyframes ([\w-]+) \{ (.*) \}\n/g)].map((m) => [m[1], m[2]]),
    ).toEqual([
      [
        'pbd-press',
        'from { opacity: 0; transform: scale(1.06); } to { opacity: 1; transform: none; }',
      ],
      ['pbd-draw', 'from { stroke-dashoffset: 120; } to { stroke-dashoffset: 0; }'],
    ]);
    expect([...overlay.matchAll(/animation: ([^;]+);/g)].map((m) => m[1])).toEqual([
      'pbd-press var(--pb-dur-enter) var(--pb-ease) both',
      'pbd-draw var(--pb-dur-draw) var(--pb-ease-inout) calc(2 * var(--pb-dur-enter) + var(--pb-dur-slow)) both',
    ]);
    expect(overlay).toContain(
      '#pbd-title.go .pbd-marks > svg:last-child { animation-delay: calc(var(--pb-dur-enter) + var(--pb-dur-slow)); }',
    );
    expect(overlay).not.toMatch(/infinite|iteration-count|alternate/);
    // The words wait, hidden, for the title's face (or a second): no frame shows them in a
    // fallback face, so the title never rewraps once a recording has begun. The motion starts
    // two frames after they show. A click made while the card is up stays under it.
    expect(overlay).toContain('#pbd-title:not(.set) > p { visibility: hidden; }');
    expect(overlay).toMatch(
      /title\.classList\.add\('set'\);\s*globalThis\.requestAnimationFrame\(\(\) =>\s*globalThis\.requestAnimationFrame\(\(\) => title\.classList\.add\('go'\)\),\s*\);/,
    );
    expect(overlay).toContain('root.insertBefore(ripple, title);');
    expect(overlay).not.toContain('root.append(ripple)');
    // A faint pixel changes its opacity every 200ms, so Chromium's screencast keeps sending
    // frames and a still page is never recorded mid-fade. It cannot be seen: its colour is 0.2%
    // of the text colour, the same in both states, and it lies under the card.
    expect(overlay).toContain(
      '#pbd-beat { position: absolute; left: 0; top: 0; width: 1px; height: 1px; background: rgba(var(--pb-text-rgb), 0.002); opacity: 0.5; }',
    );
    expect(overlay).toContain('#pbd-beat.on { opacity: 0.6; }');
    expect(overlay).toContain("globalThis.setInterval(() => beat.classList.toggle('on'), 200);");
    expect(overlay).toContain('root.append(style, beat, ring, cursor, caption, title);');
    // The tokens it is handed hold for the overlay alone, and they define every one it reads.
    expect(overlay).toContain("${options.tokens.replaceAll(':root{', '#pbd-root{')}");
    const handed = `${lightTokensCss()}\n${motionTokensCss()}`;
    const defined = new Set([...handed.matchAll(/(--pb-[\w-]+):/g)].map((m) => m[1]));
    const read = new Set([...overlay.matchAll(/var\((--pb-[\w-]+)\)/g)].map((m) => m[1]));
    expect(read.size).toBeGreaterThan(10);
    for (const name of read) expect(defined.has(name), name).toBe(true);
    // The card and the caption bar reach the frame's right edge: the page shows no scrollbar.
    expect(overlay).toContain('html { scrollbar-width: none; }');
    // The two marks, parsed as SVG, each with ids of its own, at the sizes the layout gives.
    expect(overlay).toContain('for (const mark of [options.stamp, options.postmark])');
    expect(overlay).toContain("parseFromString(mark, 'image/svg+xml')");
    const recorder = readFileSync(join(site, 'scripts', 'record-demos.mjs'), 'utf8');
    for (const line of [
      'const tokens = `${lightTokensCss()}\\n${motionTokensCss()}`;',
      "stamp: standardStampInline(COVER.stamp.size, 'cover'),",
      "postmark: postmarkInline(COVER.postmark.width, 'cover'),",
      'cover: COVER,',
    ])
      expect(recorder).toContain(line);
  });

  it("lays the cover's postmark over the stamp's corner with its date clear of the stamp, both on their tile", () => {
    const { tile, stamp, postmark } = COVER;
    // The stamp's paper is the first rectangle under its perforations, in a box of 64 units; the
    // postmark's rings are its first two circles, in a box of 164 by 72.
    const paperRect = /<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(
      fileMarkSvg('stamp').split('</mask>')[1] ?? '',
    );
    const rings = [
      ...fileMarkSvg('postmark').matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/g),
    ].map((m) => m.slice(1).map(Number));
    const [x = 0, y = 0, width = 0] = paperRect?.slice(1).map(Number) ?? [];
    const [[cx = 0, cy = 0, outer = 0] = [], [, , inner = 0] = []] = rings;
    expect(width).toBeGreaterThan(0);
    expect(inner).toBeGreaterThan(0);
    const k = stamp.size / FILE_MARKS.stamp.width;
    const q = postmark.width / FILE_MARKS.postmark.width;
    const corner = { x: stamp.left + (x + width) * k, y: stamp.top + y * k };
    const ring = { x: postmark.left + cx * q, y: postmark.top + cy * q };
    // Over the corner: the corner of the stamp's paper lies inside the postmark's outer ring.
    expect(Math.hypot(ring.x - corner.x, ring.y - corner.y)).toBeLessThan(outer * q);
    // The date, inside the inner ring, is clear of the stamp, whose paper is the postmark's ink.
    expect(ring.x - inner * q).toBeGreaterThan(corner.x);
    // Both marks lie on their tile.
    for (const [left, top, right, bottom] of [
      [stamp.left, stamp.top, stamp.left + stamp.size, stamp.top + stamp.size],
      [
        postmark.left,
        postmark.top,
        postmark.left + postmark.width,
        postmark.top + FILE_MARKS.postmark.height * q,
      ],
    ] as const) {
      expect(Math.min(left, top)).toBeGreaterThanOrEqual(0);
      expect(right).toBeLessThanOrEqual(tile.width);
      expect(bottom).toBeLessThanOrEqual(tile.height);
    }
  });

  it("hands the cover the tool's motion tokens, read from the web app's stylesheet", () => {
    const tool = readFileSync(join(site, '..', 'web', 'src', 'styles.css'), 'utf8');
    const css = motionTokensCss();
    expect(css).toMatch(/^:root\{[^{}]*\}$/);
    for (const name of [
      '--pb-ease',
      '--pb-ease-inout',
      '--pb-dur-enter',
      '--pb-dur-slow',
      '--pb-dur-draw',
    ]) {
      const value = new RegExp(`\\n\\s*${name}:\\s*([^;]+);`).exec(tool)?.[1];
      expect(value, name).toBeDefined();
      expect(css).toContain(`${name}:${value ?? ''}`);
    }
    expect(() => motionTokensCss(':root { --pb-space-1: 4px; }')).toThrow(/no motion tokens/);
  });

  it('fails the build when the web app has no stamp to read', () => {
    expect(() => iconHrefIn('<html><head></head></html>')).toThrow(/0 tab icon links/);
    expect(() => iconHrefIn('<link rel="icon" href="favicon.ico" />')).toThrow(
      /not an SVG data URI/,
    );
    expect(() => stampInline(24, 'Two words')).toThrow(/cannot end an id/);
    // An icon drawn another way: a class, a size or a use of the id the site does not expect.
    const icon = stampSvg();
    expect(inlineFrom(icon, 24, 'header')).toBe(stampInline(24, 'header'));
    expect(() => inlineFrom(icon.replace("class='pb-mark'", "class='other'"), 24, 'x')).toThrow(
      /class='pb-mark' " 0 times, not 1/,
    );
    expect(() => inlineFrom(icon.replace("width='64'", "width='48'"), 24, 'x')).toThrow(
      /width='64' height='64' " 0 times, not 1/,
    );
    expect(() =>
      inlineFrom(icon.replace('</svg>', '<use href="#pb-mark-perforations"/></svg>'), 24, 'x'),
    ).toThrow(/"pb-mark-perforations" 3 times, not 2/);
  });

  it("sets the covers' two marks from the files the web project holds to their components, changed only in size, class and id", () => {
    // The files themselves, read here on their own (apps/web/src/components/marks/static-marks.test.tsx
    // holds each to its component).
    const marksDir = join(site, '..', 'web', 'src', 'components', 'marks');
    const stamp = readFileSync(join(marksDir, 'stamp-standard.svg'), 'utf8').trimEnd();
    const postmark = readFileSync(join(marksDir, 'postmark.svg'), 'utf8').trimEnd();
    expect([fileMarkSvg('stamp'), fileMarkSvg('postmark')]).toEqual([stamp, postmark]);
    expect(
      standardStampInline(48, 'cover')
        .replace(' class="mark" ', ' class="pb-mark" ')
        .replace(' width="48" height="48" ', ' width="64" height="64" ')
        .replaceAll('pb-mark-perforations-cover', 'pb-mark-perforations'),
    ).toBe(stamp);
    // The postmark keeps its proportion: 164 by 72 drawn 150 wide is 65.85 high.
    expect(
      postmarkInline(150, 'cover')
        .replace(' class="mark" ', ' class="pb-mark" ')
        .replace(' width="150" height="65.85" ', ' width="164" height="72" ')
        .replaceAll('pb-postmark-ring-cover', 'pb-postmark-ring'),
    ).toBe(postmark);
    // The standard drawing carries the "pb" outline the small drawing of the tab icon leaves out.
    expect(stamp).toContain('transform="translate(15.2 20.6)"');
    expect(WEB_ICON_SVG).not.toContain('translate(15.2 20.6)');
  });

  it('fails the build when a mark file is drawn another way', () => {
    const stamp = fileMarkSvg('stamp');
    expect(inlineFromFile(stamp, FILE_MARKS.stamp, 64, 'cover')).toBe(
      standardStampInline(64, 'cover'),
    );
    expect(() =>
      inlineFromFile(stamp.replace('class="pb-mark"', 'class="other"'), FILE_MARKS.stamp, 64, 'x'),
    ).toThrow(/class="pb-mark" " 0 times, not 1/);
    expect(() =>
      inlineFromFile(stamp.replace('width="64"', 'width="48"'), FILE_MARKS.stamp, 64, 'x'),
    ).toThrow(/width="64" height="64" " 0 times, not 1/);
    expect(() =>
      inlineFromFile(
        stamp.replace('</svg>', '<use href="#pb-mark-perforations"/></svg>'),
        FILE_MARKS.stamp,
        64,
        'x',
      ),
    ).toThrow(/"pb-mark-perforations" 3 times, not 2/);
    expect(() => postmarkInline(150, 'Two words')).toThrow(/cannot end an id/);
  });

  it("stops the recordings before they start when the cover's postmark is dated otherwise than their data", () => {
    // The postmark's file shows a date (its two centred lines, "30 JUN" and "2025"), which its
    // label names in words: the two read as one date.
    const svg = fileMarkSvg('postmark');
    const dated = postmarkDate();
    const [year = 0, month = 0, day = 0] = dated.split('-').map(Number);
    const words = new Date(Date.UTC(year, month - 1, day)).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    });
    expect(svg).toContain(`aria-label="Data as of ${words}."`);
    expect(postmarkDate(svg.replace('>30 JUN<', '>1 OCT<'))).toBe(`${year}-10-01`);
    expect(() => postmarkDate(svg.replace('>30 JUN<', '>30 JUNE<'))).toThrow(/shows no date/);
    // The recordings read the as-of date of the preview as it is built: the same date passes, any
    // other stops the run and says how to render the file again.
    expect(() => checkPostmarkDate(dated)).not.toThrow();
    expect(() => checkPostmarkDate('2031-09-30')).toThrow(
      new RegExp(`is dated ${dated}, and the data the recordings show is as of 2031-09-30`),
    );
    // record-demos.mjs checks it as soon as it has read that date, before it removes a recording
    // or speaks a caption.
    const recorder = readFileSync(join(site, 'scripts', 'record-demos.mjs'), 'utf8');
    const check = recorder.indexOf('\ncheckPostmarkDate(asOf);\n');
    expect(check).toBeGreaterThan(recorder.indexOf('\nconst asOf = previewAsOf();\n'));
    expect(check).toBeLessThan(recorder.indexOf('rmSync(OUT'));
    expect(check).toBeLessThan(recorder.indexOf('openNarration('));
  });
});

describe('the motion (docs/06 section 5)', () => {
  /** The custom properties of a stylesheet's first :root block. */
  function rootTokens(css: string): Map<string, string> {
    const root = /:root\s*\{([^}]*)\}/.exec(css.replace(/\/\*[\s\S]*?\*\//g, ''))?.[1] ?? '';
    return new Map(
      [...root.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [
        m[1] ?? '',
        (m[2] ?? '').trim().replace(/\s+/g, ' '),
      ]),
    );
  }

  it("uses the tool's motion tokens, name for name and value for value", () => {
    const tool = rootTokens(readFileSync(join(site, '..', 'web', 'src', 'styles.css'), 'utf8'));
    const ours = rootTokens(SITE_CSS);
    const names = [...tool.keys()].filter((name) => /^--pb-(ease|dur|stagger|rise)/.test(name));
    expect(names).toHaveLength(11);
    for (const name of names) expect(ours.get(name), name).toBe(tool.get(name));
  });

  it('switches every moving selector off, exactly as written, under reduced motion or a slow display', () => {
    // The tool's guard (apps/web/src/components/motion.test.ts), for this one stylesheet: a media
    // block adds no specificity, so only the same selector, later in the file, stops the motion.
    const rules: { selectors: string[]; body: string; reduced: boolean }[] = [];
    const preludes: string[] = [];
    let buffer = '';
    for (const ch of SITE_CSS) {
      if (ch === '{') {
        preludes.push(buffer.trim());
        buffer = '';
      } else if (ch === '}') {
        const prelude = preludes.pop();
        if (prelude !== undefined && !prelude.startsWith('@'))
          rules.push({
            selectors: prelude.split(',').map((part) => part.trim().replace(/\s+/g, ' ')),
            body: buffer,
            reduced: preludes.some((p) => p.startsWith('@media') && p.includes('reduced-motion')),
          });
        buffer = '';
      } else buffer += ch;
    }
    const query = SITE_CSS.match(/@media[^{]*prefers-reduced-motion[^{]*\{/g) ?? [];
    expect(query).toEqual(['@media (prefers-reduced-motion: reduce), (update: slow) {']);
    const stopped = new Set(
      rules
        .filter((r) => r.reduced && /(?:^|;)\s*transition\s*:\s*none\s*(?:;|$)/.test(r.body))
        .flatMap((r) => r.selectors),
    );
    const moving = rules.filter(
      (r) => !r.reduced && /(?:^|;)\s*(transition|animation(-name)?)\s*:(?!\s*none)/.test(r.body),
    );
    expect(moving.length).toBeGreaterThan(5);
    expect(moving.flatMap((r) => r.selectors).filter((s) => !stopped.has(s))).toEqual([]);
    // The site animates by transition alone: no keyframes, no loop.
    expect(SITE_CSS).not.toMatch(/(?:^|[;{\s])animation(-name)?\s*:/);
  });
});

describe('lengths and sizes', () => {
  it('reads as a person would say them', () => {
    expect(lengthText(58.4)).toBe('58 seconds');
    expect(lengthText(63)).toBe('1 min 3 s');
    expect(lengthText(120)).toBe('2 min');
    expect(sizeText(5_100_000)).toBe('4.9 MB');
    expect(sizeText(160_000)).toBe('156 KB');
  });
});

describe('the base case shot (scripts/capture-screens.mjs)', () => {
  type Status = 'ahead' | 'on_plan' | 'behind' | null;
  /** An underwriting answer with the parts the choice reads. Figures are decimal strings. */
  function answer(
    statuses: { ebitda: Status; revenue: Status; netDebt: Status; irr: Status },
    bridge: { planned: string; earned: string; plannedEbitda?: string; earnedEbitda?: string },
    extra: { form?: string | null; irrGap?: string | null; moicGap?: string | null } = {},
  ): UnderwritingAnswer {
    const row = (metric: string, status: Status) => ({
      metric,
      status,
      variancePct: status === null ? null : '0.1',
    });
    return {
      form: extra.form === undefined ? 'equity' : extra.form,
      comparison: {
        headline: statuses.ebitda,
        metrics: [
          row('ebitda', statuses.ebitda),
          row('revenue', statuses.revenue),
          row('net_debt', statuses.netDebt),
        ],
        returns: {
          irrStatus: statuses.irr,
          irrGap: extra.irrGap === undefined ? '0.01' : extra.irrGap,
          moicGap: extra.moicGap === undefined ? '0.05' : extra.moicGap,
        },
        valueCreation: {
          planned: { ebitdaGrowth: bridge.plannedEbitda ?? '60', total: bridge.planned },
          actual: { ebitdaGrowth: bridge.earnedEbitda ?? '20', total: bridge.earned },
        },
      },
    };
  }
  const onPlan = {
    ebitda: 'on_plan',
    revenue: 'behind',
    netDebt: 'behind',
    irr: 'on_plan',
  } as const;
  const allBehind = {
    ebitda: 'behind',
    revenue: 'behind',
    netDebt: 'behind',
    irr: 'behind',
  } as const;
  const mixed = {
    ebitda: 'behind',
    revenue: 'behind',
    netDebt: 'on_plan',
    irr: 'on_plan',
  } as const;

  it('shows a position whose EBITDA is ahead of or behind plan before one on plan, however far along', () => {
    // A tile on plan reads 0.0% against plan, which a visitor can take for a missing figure.
    const chosen = chooseBaseCase([
      { position: 'on plan, far along', read: answer(onPlan, { planned: '90', earned: '60' }) },
      { position: 'behind, less far', read: answer(mixed, { planned: '90', earned: '15' }) },
    ]);
    expect(chosen).toBe('behind, less far');
  });

  it('then prefers every tile with a figure, then tiles that show more than one status, then the furthest along', () => {
    const chosen = chooseBaseCase([
      { position: 'all behind', read: answer(allBehind, { planned: '90', earned: '20' }) },
      { position: 'mixed', read: answer(mixed, { planned: '90', earned: '16' }) },
      { position: 'mixed, less far', read: answer(mixed, { planned: '90', earned: '6' }) },
      {
        position: 'mixed, no IRR gap',
        read: answer(mixed, { planned: '90', earned: '80' }, { irrGap: null }),
      },
      {
        position: 'no net debt',
        read: answer({ ...mixed, netDebt: null }, { planned: '90', earned: '85' }),
      },
    ]);
    expect(chosen).toBe('mixed');
  });

  it('falls back to the furthest along when every EBITDA is on plan', () => {
    const chosen = chooseBaseCase([
      { position: 'near', read: answer(onPlan, { planned: '90', earned: '10' }) },
      { position: 'far', read: answer(onPlan, { planned: '90', earned: '50' }) },
    ]);
    expect(chosen).toBe('far');
  });

  it('leaves out a position with no comparison, no bridge or no EBITDA growth planned and earned', () => {
    const none = answer(mixed, { planned: '90', earned: '50' });
    expect(
      chooseBaseCase([
        { position: 'loan', read: { ...none, form: 'loan' } },
        { position: 'no comparison', read: { ...none, comparison: null } },
        {
          position: 'no headline',
          read: answer({ ...mixed, ebitda: null }, { planned: '90', earned: '50' }),
        },
        {
          position: 'no plan growth',
          read: answer(mixed, { planned: '90', earned: '50', plannedEbitda: '0' }),
        },
        {
          position: 'no growth yet',
          read: answer(mixed, { planned: '90', earned: '50', earnedEbitda: '-3' }),
        },
      ]),
    ).toBeUndefined();
  });
});
