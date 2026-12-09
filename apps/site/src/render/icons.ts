import { html, trusted } from './html.js';
import type { Markup } from './html.js';

/**
 * The site's own small line icons, drawn on a 24 unit grid with one stroke width. They are
 * decorative: every one sits beside the words it stands for and is hidden from assistive technology.
 */
const PATHS = {
  // Play.
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>',
  // An arrow to the right.
  arrow: '<path d="M5 12h13.5M13 6.5l5.5 5.5-5.5 5.5"/>',
  // Download.
  download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>',
  // A tick.
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  // The sun and the moon for the theme switch.
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3L7 7M17 17l1.7 1.7M5.3 18.7L7 17M17 7l1.7-1.7"/>',
  moon: '<path d="M20 14.2A8.3 8.3 0 019.8 4a8.3 8.3 0 1010.2 10.2z"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
} as const;

export type IconName = keyof typeof PATHS;

export function isIconName(name: string): name is IconName {
  return name in PATHS;
}

export function icon(name: IconName, size = 24): Markup {
  return html`<svg
    class="icon"
    viewBox="0 0 24 24"
    width="${size}"
    height="${size}"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    ${trusted(PATHS[name])}
  </svg>`;
}
