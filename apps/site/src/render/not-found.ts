/**
 * The 404 page. A static host serves it at whatever address was not found, so it cannot rely on
 * a relative URL: it carries its own small stylesheet inline, loads nothing else, and its one link
 * goes to the site's base path (the root unless PB_SITE_BASE says otherwise at build time). Its tab
 * icon travels inside it too, as the data URI the web app's own icon link holds: without one the
 * browser asks for /favicon.ico, which is not there, and the host answers that with this page again.
 *
 * Its type is the product's own (decisions 0026 and 0036). A font file at an address would be one
 * more thing a host must serve from the right place, so the three faces the page uses travel
 * inside it, as data: the regular and the semibold Latin files of the sans and the Latin file of
 * the display face, from the web app (apps/web/src/app/fonts, declared for the tool and the site
 * in apps/web/src/app/fonts.css), about 66 KB before encoding.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stampIconHref } from '../../scripts/lib/stamp.mjs';
import { NOT_FOUND, SITE } from '../content/site.js';
import { html, trusted } from './html.js';
import { mark } from './mark.js';

const here = dirname(fileURLToPath(import.meta.url));
const REPO = join(here, '..', '..', '..', '..');
const FONTS = join(REPO, 'apps', 'web', 'src', 'app', 'fonts');

/** The first family of each of the brand's two stacks (config/brand.json): the bundled ones. */
function families(): { ui: string; display: string } {
  const brand = JSON.parse(readFileSync(join(REPO, 'config', 'brand.json'), 'utf8')) as {
    fonts: { ui: string[]; display: string[] };
  };
  return { ui: brand.fonts.ui[0] ?? 'sans-serif', display: brand.fonts.display[0] ?? 'serif' };
}

/**
 * The faces the page sets, as data: the sans for its text (400) and its button (600), and the
 * display face for the name and the heading (600, its one weight).
 */
function faces(): string {
  const { ui, display } = families();
  return [
    { family: ui, weight: 400, file: 'IBMPlexSans-Regular-Latin1.woff2' },
    { family: ui, weight: 600, file: 'IBMPlexSans-SemiBold-Latin1.woff2' },
    { family: display, weight: 600, file: 'CormorantGaramond-SemiBold-Latin.woff2' },
  ]
    .map(
      ({ family, weight, file }) =>
        `@font-face{font-family:'${family}';font-style:normal;font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${readFileSync(join(FONTS, file)).toString('base64')}) format('woff2')}`,
    )
    .join('\n');
}

const CSS = `
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;grid-template-rows:1fr auto;background:var(--pb-bg);color:var(--pb-text);font-family:var(--pb-font-ui);font-size:16px;line-height:1.6}
main{display:grid;place-items:center;padding:72px 16px 96px;text-align:center}
p.wordmark{display:inline-flex;align-items:center;gap:8px;margin:0 auto 32px;max-width:none;font-family:var(--pb-font-display);font-size:21px;font-weight:600;font-variant-numeric:lining-nums;letter-spacing:0;line-height:1;color:var(--pb-text)}
.mark{display:block;flex:none}
.wordmark>.mark{margin-inline:calc(24px / -8)}
h1{margin:0 0 12px;font-family:var(--pb-font-display);font-weight:600;font-variant-numeric:lining-nums;font-size:clamp(38px,7.2vw,58px);line-height:1.04;letter-spacing:-.005em;color:var(--pb-text);text-wrap:balance}
p{margin:0 auto 24px;max-width:46ch;color:var(--pb-muted)}
a.button{display:inline-flex;align-items:center;min-height:44px;padding:0 20px;border-radius:4px;background:var(--pb-primary);color:var(--pb-on-primary);font-weight:600;text-decoration:none}
a.button:hover{background:var(--pb-primary-hover)}
a:focus-visible{outline:2px solid var(--pb-accent);outline-offset:2px}
footer{padding:24px 16px 28px;border-top:1px solid var(--pb-border);color:var(--pb-muted);font-size:14px;text-align:center}
footer p{margin:0 auto;max-width:70ch;color:inherit}
`;

/** The base path without the slashes at either end, cut in loops (no pattern to backtrack). */
function withoutEdgeSlashes(path: string): string {
  let start = 0;
  let end = path.length;
  while (start < end && path[start] === '/') start += 1;
  while (end > start && path[end - 1] === '/') end -= 1;
  return path.slice(start, end);
}

export function renderNotFound(tokens: string, base: string): string {
  const home = `/${withoutEdgeSlashes(base)}/`.replace('//', '/');
  const body = html`<main>
      <div>
        <p class="wordmark">${mark(24, 'lost')}${SITE.name}</p>
        <h1>${NOT_FOUND.heading}</h1>
        <p>${NOT_FOUND.text}</p>
        <a class="button" href="${home}">${NOT_FOUND.action}</a>
      </div>
    </main>
    <footer>
      <p>${SITE.footer}</p>
    </footer>`;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${NOT_FOUND.title}</title>
    <meta name="robots" content="noindex" />
    <meta name="color-scheme" content="light dark" />
    <link rel="icon" type="image/svg+xml" href="${stampIconHref()}" />
    <style>${trusted(tokens).value}${faces()}${CSS}</style>
  </head>
  <body>
    ${body.value}
  </body>
</html>
`;
}
