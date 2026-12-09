/**
 * The browser-tab icon: the product's stamp, the web app's own tab icon as an SVG file
 * (scripts/lib/stamp.mjs), so the site, the demo and the tool show one mark.
 */
import { stampSvg } from '../../scripts/lib/stamp.mjs';

export function renderFavicon(): string {
  return stampSvg();
}
