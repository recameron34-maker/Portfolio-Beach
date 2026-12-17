import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Stamp } from './Stamp.js';

/**
 * The browser tab's icon (decision 0029): the stamp's small drawing at 64px as an SVG data URI in
 * each page the web app serves, index.html and the live Team holdings page (decision 0034, slice
 * A6), so that no browser asks the host for a favicon. It was made once, by iconHref() below; this
 * test makes it again the same way, so the icon and the stamp cannot drift apart. When the stamp
 * changes, put the href it prints in every page.
 */

/** The web app's folder, whether the tests run from the repository root or from apps/web. */
const WEB = [resolve('apps/web'), resolve('.')].find((dir) => existsSync(join(dir, 'index.html')));
/** The pages the web app serves. */
const PAGES = ['index.html', 'team-holdings.html'];

const SVG_NS = 'http://www.w3.org/2000/svg';
const PREFIX = 'data:image/svg+xml,';

/** Fixed, readable names for the ids the stamp takes from useId, in the order they appear. */
const FIXED_IDS = ['pb-mark-perforations'];

/** The stamp as React renders it, with fixed ids and the namespace an SVG document of its own needs. */
function iconMarkup(): string {
  let svg = renderToStaticMarkup(<Stamp size={64} drawing="small" />);
  const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map(([, id = '']) => id);
  if (ids.length !== FIXED_IDS.length)
    throw new Error(`the stamp has ${ids.length} ids and the icon names ${FIXED_IDS.length}`);
  ids.forEach((id, i) => {
    svg = svg.replaceAll(id, FIXED_IDS[i] ?? id);
  });
  if (!svg.startsWith('<svg ')) throw new Error('the stamp no longer starts with its svg element');
  return svg.replace('<svg ', `<svg xmlns="${SVG_NS}" `);
}

/**
 * The markup as a data URI: its double quotes become single ones, so the URI sits in a double-quoted
 * attribute, then every character a URL may not hold is percent-encoded, keeping as they are the
 * three the markup uses most that a URL's path may hold (/ : =).
 */
function iconHref(): string {
  const encoded = encodeURIComponent(iconMarkup().replaceAll('"', "'"));
  return PREFIX + encoded.replace(/%2F|%3A|%3D/g, (code) => decodeURIComponent(code));
}

/** A page's tab icon: its link element's type and href. */
function iconIn(page: string): { type: string | null; href: string | null } {
  if (WEB === undefined) throw new Error('the web app was not found from the working directory');
  const doc = new DOMParser().parseFromString(readFileSync(join(WEB, page), 'utf8'), 'text/html');
  const icons = doc.querySelectorAll('link[rel="icon"]');
  expect(icons.length, `${page} has at most one tab icon`).toBeLessThanOrEqual(1);
  return {
    type: icons[0]?.getAttribute('type') ?? null,
    href: icons[0]?.getAttribute('href') ?? null,
  };
}

describe('the tab icon', () => {
  it.each(PAGES)('is the small stamp as Stamp draws it, made the same way again, in %s', (page) => {
    const expected = iconHref();
    const { type, href } = iconIn(page);
    expect(
      href,
      `${page}'s tab icon is not the stamp as it is drawn now; its href should be:\n${expected}\n`,
    ).toBe(expected);
    expect(type).toBe('image/svg+xml');
  });

  it('holds an SVG document that parses, whose every reference resolves inside it', () => {
    const href = iconIn('index.html').href ?? '';
    expect(href.startsWith(PREFIX)).toBe(true);
    // Nothing in the URI a URL's path may not hold, and no quote that would end the attribute.
    expect(href.slice(PREFIX.length)).toMatch(/^[A-Za-z0-9\-_.!~*'()%/:=]+$/);
    const svg = decodeURIComponent(href.slice(PREFIX.length));
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
    const root = doc.documentElement;
    expect([root.localName, root.namespaceURI]).toEqual(['svg', SVG_NS]);
    expect([root.getAttribute('width'), root.getAttribute('viewBox')]).toEqual(['64', '0 0 64 64']);
    // The small drawing: the standard one carries the "pb" outline.
    expect(doc.querySelector('path[transform="translate(15.2 20.6)"]')).toBeNull();
    const refs = [...doc.querySelectorAll('[mask], [clip-path], [fill^="url("]')].map(
      (el) =>
        /^url\(#(.+)\)$/.exec(
          el.getAttribute('mask') ?? el.getAttribute('clip-path') ?? el.getAttribute('fill') ?? '',
        )?.[1],
    );
    expect(refs).toEqual(FIXED_IDS);
    for (const id of FIXED_IDS) expect(doc.getElementById(id), id).not.toBeNull();
  });
});
