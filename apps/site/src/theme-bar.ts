/**
 * The colour of the browser's bar, kept with the page's own theme switch. The head writes one
 * theme-color tag per system setting, each the page background of that theme, and marks them
 * (render/head.ts). Once the reader picks a theme with the switch, every marked tag takes the
 * background of the theme picked, read from the stylesheet's own token, so the bar matches the
 * page whatever the system asks for. With no theme picked the tags stay as the head wrote them
 * and the system setting decides, as it does for the page. Only the marked tags change: a host
 * that wraps the page in its own document (the artifact build) keeps its own. No colour is
 * written here.
 */

/** The head's theme-color tags: the only ones this changes. */
export const BAR_TAGS = 'meta[name="theme-color"][data-theme-bar]';

/** The token the page's background is painted with (site.css, on body). */
export const PAGE_BACKGROUND = '--pb-bg';

/** What a theme-color tag needs to have here: its colour. */
export interface BarTag {
  content: string;
}

/**
 * Gives every tag the background of the theme picked. Nothing changes when no theme was picked
 * (the system setting decides) or when the stylesheet gives no colour.
 */
export function followTheme(
  tags: Iterable<BarTag>,
  picked: string | null,
  background: string,
): void {
  const colour = background.trim();
  if ((picked !== 'light' && picked !== 'dark') || colour === '') return;
  for (const tag of tags) tag.content = colour;
}
