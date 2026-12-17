/**
 * What the site build adds to the landing page's head, in place of "<!--pb:head-->" in index.html
 * (vite.config.ts): the tab icon, a preload for each face the opening is set in, the colour of the
 * browser's bar in each theme, and the title and description a link preview shows. The private
 * preview's fragment keeps nothing of the head but its stylesheets (src/render/artifact.ts), so
 * that build adds none of it.
 */
import { tokenSets } from '../../scripts/lib/tokens.mjs';
import { SITE } from '../content/site.js';
import { html } from './html.js';
import type { Markup } from './html.js';

/**
 * The faces the opening is set in: the regular of its text and the display face of its title and
 * of the name in the header (decision 0036). The stylesheet names them only once it is parsed, so
 * without a preload the first paint uses the fallback face and the opening rewraps when they
 * arrive. The medium face (the section links, the labels) and the semibold (the buttons) load on
 * their own: preloading the medium as well measured no better.
 */
const OPENING_FACES = ['IBMPlexSans-Regular-Latin1', 'CormorantGaramond-SemiBold-Latin'] as const;

/**
 * The built files of those faces among the files of a build, by the names Vite gives them
 * ("assets/<face>-<hash>.woff2"). Fails when one is missing: the stylesheet no longer sets it.
 */
export function openingFonts(files: readonly string[]): string[] {
  return OPENING_FACES.map((face) => {
    const file = files.find(
      (name) => name.startsWith(`assets/${face}-`) && name.endsWith('.woff2'),
    );
    if (file === undefined)
      throw new Error(`the build holds no file for the face ${face}, which the head preloads`);
    return file;
  });
}

/**
 * The tags, for the built files of the faces to preload (none when serving in development). The
 * colours of the browser's bar are the page background of each theme, by the system setting; a
 * meta tag cannot see the page's own theme switch, so once the reader picks a theme the script
 * gives both tags the background of the theme picked (src/theme-bar.ts, which changes only the
 * tags marked here). The link preview repeats the page's own title and description, and names no
 * image and no address: both would have to be absolute, and the site's address is not settled.
 */
export function siteHead(fonts: readonly string[]): string {
  const { light, dark } = tokenSets();
  const system = (scheme: string): string => `(prefers-color-scheme: ${scheme})`;
  const bar = (colour: string, scheme: string): Markup =>
    html`<meta name="theme-color" content="${colour}" media="${system(scheme)}" data-theme-bar />`;
  const preview = (property: string, content: string): Markup =>
    html`<meta property="og:${property}" content="${content}" />`;
  return [
    html`<link rel="icon" href="favicon.svg" type="image/svg+xml" />`,
    ...fonts.map(
      (file) =>
        html`<link rel="preload" href="./${file}" as="font" type="font/woff2" crossorigin />`,
    ),
    bar(light.bg, 'light'),
    bar(dark.bg, 'dark'),
    preview('type', 'website'),
    preview('site_name', SITE.name),
    preview('title', SITE.name),
    preview('description', SITE.description),
  ]
    .map((tag) => tag.value)
    .join('\n    ');
}
