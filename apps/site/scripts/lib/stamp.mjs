/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- plain JavaScript shared by the scripts and the site's render code; the shapes are written as JSDoc and read by tsc */
// The product's mark for the site: the stamp, taken from the one static copy there is, the web
// app's tab icon (decisions 0029 and 0030). That icon is a data URI in apps/web/index.html, which
// apps/web/src/components/marks/tab-icon.test.tsx holds to the Stamp component, so the site draws
// nothing of its own and keeps no second copy: it reads the icon and gives it back as the 404
// page's icon, as favicon.svg, and inline beside the name. The stamp keeps its own colours; the
// site reads no marks palette.
// @ts-check
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const WEB_INDEX = resolve(here, '..', '..', '..', 'web', 'index.html');
const PREFIX = 'data:image/svg+xml,';
/** The one id the icon carries (FIXED_IDS in tab-icon.test.tsx). */
const MASK_ID = 'pb-mark-perforations';

/**
 * The href of a page's one tab icon. Fails when the page has no icon link, has more than one, or
 * the icon is not an SVG data URI: the site would otherwise be built with no mark.
 * @param {string} page the text of an HTML page
 */
export function iconHrefIn(page) {
  const links = page.match(/<link\b[^>]*\brel="icon"[^>]*>/g) ?? [];
  if (links.length !== 1)
    throw new Error(`the web app's index.html has ${links.length} tab icon links, not one`);
  const href = /\bhref="([^"]*)"/.exec(links[0] ?? '')?.[1] ?? '';
  if (!href.startsWith(`${PREFIX}%3Csvg`))
    throw new Error(`the web app's tab icon is not an SVG data URI ("${PREFIX}%3Csvg...")`);
  return href;
}

/** The web app's tab icon href, as written: the 404 page's icon. */
export function stampIconHref() {
  return iconHrefIn(readFileSync(WEB_INDEX, 'utf8'));
}

/** The stamp as an SVG document, the icon decoded: favicon.svg. */
export function stampSvg() {
  return decodeURIComponent(stampIconHref().slice(PREFIX.length));
}

/**
 * Replaces a piece of the stamp that must be there a known number of times, or fails.
 * @param {string} svg @param {string} from @param {string} to @param {number} times
 */
function swap(svg, from, to, times) {
  const parts = svg.split(from);
  if (parts.length - 1 !== times)
    throw new Error(`the stamp holds "${from}" ${parts.length - 1} times, not ${times}`);
  return parts.join(to);
}

/**
 * A decoded tab icon as the stamp to set in a page: fails when the icon is not drawn as the web
 * app's is (its class, its size, its one id used twice), so a changed icon cannot pass unseen.
 * @param {string} icon @param {number} size @param {string} slot
 */
export function inlineFrom(icon, size, slot) {
  if (!/^[a-z][a-z0-9-]*$/.test(slot)) throw new Error(`"${slot}" cannot end an id`);
  let svg = swap(icon, " class='pb-mark' ", " class='mark' ", 1);
  svg = swap(svg, " width='64' height='64' ", ` width='${size}' height='${size}' `, 1);
  return swap(svg, MASK_ID, `${MASK_ID}-${slot}`, 2);
}

/**
 * The stamp to set in a page, beside the name: the same drawing at a size in pixels, with the
 * site's class and an id of its own, so two on one page never share one. Decoration: the icon
 * already says aria-hidden and focusable false.
 * @param {number} size @param {string} slot where it sits, in lower-case letters, digits and hyphens
 */
export function stampInline(size, slot) {
  return inlineFrom(stampSvg(), size, slot);
}
