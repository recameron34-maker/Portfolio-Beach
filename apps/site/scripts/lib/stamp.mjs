/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- plain JavaScript shared by the scripts and the site's render code; the shapes are written as JSDoc and read by tsc */
// The product's mark for the site: the stamp, taken from the one static copy there is, the web
// app's tab icon (decisions 0029 and 0030). That icon is a data URI in apps/web/index.html, which
// apps/web/src/components/marks/tab-icon.test.tsx holds to the Stamp component, so the site draws
// nothing of its own and keeps no second copy: it reads the icon and gives it back as the 404
// page's icon, as favicon.svg, and inline beside the name. The stamp keeps its own colours; the
// site reads no marks palette.
// The covers (the recordings' and the brochures', decision 0036) also set two larger marks the
// icon does not hold: the stamp's standard drawing, with "pb", and the postmark. Each is a static
// SVG file beside its component, rendered once from it and held to it by the web project's test
// (apps/web/src/components/marks/static-marks.test.tsx, decision 0030's second option); the site
// reads those files and draws nothing of them either.
// @ts-check
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const WEB_INDEX = resolve(here, '..', '..', '..', 'web', 'index.html');
const MARKS_DIR = resolve(here, '..', '..', '..', 'web', 'src', 'components', 'marks');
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

/** @typedef {{ file: string, width: number, height: number, id: string }} FileMark */

/**
 * The two marks the covers set, as the files beside their components hold them: the size each was
 * rendered at and the one id each uses twice (its fixed name in static-marks.test.tsx).
 * @type {{ stamp: FileMark, postmark: FileMark }}
 */
export const FILE_MARKS = {
  /** The stamp's standard drawing, with "pb": for 48px and up. */
  stamp: {
    file: join(MARKS_DIR, 'stamp-standard.svg'),
    width: 64,
    height: 64,
    id: 'pb-mark-perforations',
  },
  /** The postmark, dated with the as-of date of the data the recordings show, fresh. */
  postmark: {
    file: join(MARKS_DIR, 'postmark.svg'),
    width: 164,
    height: 72,
    id: 'pb-postmark-ring',
  },
};

/**
 * A mark's file, as written (its closing newline left off).
 * @param {keyof typeof FILE_MARKS} name
 */
export function fileMarkSvg(name) {
  return readFileSync(FILE_MARKS[name].file, 'utf8').trimEnd();
}

/**
 * A mark's file as the mark to set in a page: the same drawing at a width in pixels (its height
 * follows the drawing's proportion), with the site's class and an id of its own, so two on a page
 * never share one. Fails when the file is not drawn as the web project's test holds it (its
 * class, its size, its one id used twice), so a changed file cannot pass unseen.
 * @param {string} svg the file's text @param {FileMark} mark @param {number} width @param {string} slot
 */
export function inlineFromFile(svg, mark, width, slot) {
  if (!/^[a-z][a-z0-9-]*$/.test(slot)) throw new Error(`"${slot}" cannot end an id`);
  const height = Math.round(((width * mark.height) / mark.width) * 100) / 100;
  let out = swap(svg, ' class="pb-mark" ', ' class="mark" ', 1);
  out = swap(
    out,
    ` width="${mark.width}" height="${mark.height}" `,
    ` width="${width}" height="${height}" `,
    1,
  );
  return swap(out, mark.id, `${mark.id}-${slot}`, 2);
}

/**
 * The stamp's standard drawing to set in a page, at a size in pixels (48 and up): decoration, as
 * the file says aria-hidden and focusable false.
 * @param {number} size @param {string} slot where it sits, in lower-case letters, digits and hyphens
 */
export function standardStampInline(size, slot) {
  return inlineFromFile(fileMarkSvg('stamp'), FILE_MARKS.stamp, size, slot);
}

/**
 * The postmark to set in a page, at a width in pixels. It names its date for a screen reader
 * (role img and its label); where it is decoration, the page hides what holds it.
 * @param {number} width @param {string} slot where it sits, in lower-case letters, digits and hyphens
 */
export function postmarkInline(width, slot) {
  return inlineFromFile(fileMarkSvg('postmark'), FILE_MARKS.postmark, width, slot);
}
