/**
 * The landing page, rendered to static markup at build time. Every media URL is relative
 * ("media/..."), so the built folder works from any base path and on any static host.
 */
import {
  BROCHURES,
  CONTROLS,
  DEMO,
  HERO,
  NAV,
  OVERVIEW,
  SITE,
  TOUR,
  VIDEOS,
} from '../content/site.js';
import type { Feature, RoadmapStatus } from '../content/site.js';
import { html } from './html.js';
import type { Markup } from './html.js';
import { icon, isIconName } from './icons.js';
import { lengthText, sizeText } from './media.js';
import type { Brochure, DemoVideo, Media } from './media.js';
import { mark } from './mark.js';

function namedIcon(name: string, size = 24): Markup {
  if (!isIconName(name)) throw new Error(`the site has no icon named ${name}`);
  return icon(name, size);
}

/** Keeps a hyphenated term on one line: a break after its hyphen reads badly ("SHA-" then "256"). */
function unbroken(text: string, term: string): Markup {
  const at = text.indexOf(term);
  if (at === -1) return html`${text}`;
  return html`${text.slice(0, at)}<span class="nowrap">${term}</span>${text.slice(
      at + term.length,
    )}`;
}

/** What a build may change about the page. */
export interface PageOptions {
  /**
   * Where "Open the demo" goes. The site's own build copies the demo in and links to it
   * (SITE.demoHref); a build without the demo passes the address it was given, or null to leave
   * the action out.
   */
  demoHref?: string | null;
}

/** "Open the demo": always in a new tab, so the site stays open behind it. */
function demoLink(href: string, label: string, classes: string, withArrow: boolean): Markup {
  return html`<a class="${classes}" href="${href}" target="_blank" rel="noopener"
    >${label}${withArrow ? icon('arrow', 18) : null}<span class="visually-hidden">
      ${SITE.newTab}</span
    ></a
  >`;
}

function eyebrow(text: string): Markup {
  return html`<p class="eyebrow">${text}</p>`;
}

/**
 * A quiet table of two columns, as the tool sets one: a name, and what is said about it. Every
 * part also names its role, because on a phone each row stacks, and a browser may drop the role
 * of a table part whose display a stylesheet changes.
 */
function ledger(
  label: string,
  columns: readonly [string, string],
  rows: readonly { name: string; text: string }[],
): Markup {
  return html`<table class="ledger" role="table" aria-label="${label}">
    <thead role="rowgroup">
      <tr role="row">
        <th role="columnheader" scope="col">${columns[0]}</th>
        <th role="columnheader" scope="col">${columns[1]}</th>
      </tr>
    </thead>
    <tbody role="rowgroup">
      ${rows.map(
        (row) =>
          html`<tr role="row">
            <th role="rowheader" scope="row">${row.name}</th>
            <td role="cell">${row.text}</td>
          </tr>`,
      )}
    </tbody>
  </table>`;
}

/**
 * A screenshot from the media folder at two widths, and smaller ones where the manifest has them.
 * A click opens the large one. The eager one is the opening's picture: it is fetched first.
 */
function screenshot(
  media: Media,
  name: string,
  alt: string,
  options: { sizes: string; eager?: boolean },
): Markup {
  const shot = media.screens.get(name);
  if (shot === undefined)
    throw new Error(
      `the screenshot "${name}" is not in media/screens/manifest.json: run scripts/capture-screens.mjs`,
    );
  const base = 'media/screens';
  const widths = [
    ...(shot.smaller ?? []),
    { width: shot.width, file: shot.file },
    { width: shot.width * 2, file: shot.file2x },
  ];
  const eager = options.eager === true;
  return html`<a
    class="shot"
    href="${base}/${shot.file2x}"
    data-lightbox
    aria-label="Enlarge the screenshot: ${alt}"
  >
    <img
      src="${base}/${shot.file}"
      srcset="${widths.map((w) => `${base}/${w.file} ${w.width}w`).join(', ')}"
      sizes="${options.sizes}"
      width="${shot.width}"
      height="${shot.height}"
      alt="${alt}"
      loading="${eager ? 'eager' : 'lazy'}"
      ${eager ? html`fetchpriority="high"` : null}
      decoding="async"
    />
  </a>`;
}

function header(demoHref: string | null): Markup {
  return html`<header class="site-header" data-header>
    <div class="container site-header-inner">
      <a class="wordmark" href="#top">${mark()}<span>${SITE.name}</span></a>
      <button
        class="icon-button menu-toggle"
        type="button"
        aria-expanded="false"
        aria-controls="site-nav"
        data-menu-toggle
      >
        <span class="visually-hidden">Menu</span>
        <span class="menu-open">${icon('menu', 22)}</span>
        <span class="menu-close">${icon('close', 22)}</span>
      </button>
      <nav class="site-nav" id="site-nav" aria-label="Sections">
        <ul>
          ${NAV.map((item) => html`<li><a href="${item.href}">${item.label}</a></li>`)}
        </ul>
      </nav>
      <div class="site-header-actions">
        <button class="icon-button theme-toggle" type="button" data-theme-toggle hidden>
          <span class="visually-hidden" data-theme-label>Switch to the dark theme</span>
          <span class="theme-sun">${icon('sun', 20)}</span>
          <span class="theme-moon">${icon('moon', 20)}</span>
        </button>
        ${demoHref === null ? null : demoLink(demoHref, HERO.primary, 'button button-small', false)}
      </div>
    </div>
  </header>`;
}

/**
 * The opening, in one centred column: the notice, the name, what it is, the two actions and the
 * note. Then the product itself in a plain frame, standing on a band of panel grey that starts
 * behind it.
 */
function hero(media: Media, demoHref: string | null): Markup {
  const shot = OVERVIEW.heroShot;
  return html`<section class="hero" id="top" aria-labelledby="hero-title">
    <div class="container hero-inner">
      <p class="chip">
        <span class="chip-mark">${SITE.notice}</span>
        <span>${SITE.noticeDetail}</span>
      </p>
      <h1 id="hero-title">${HERO.title}</h1>
      <p class="hero-lead">${unbroken(HERO.lead, 'co-investment')}</p>
      <div class="actions">
        ${demoHref === null ? null : demoLink(demoHref, HERO.primary, 'button', true)}
        <a class="button button-quiet" href="#videos">${icon('play', 18)}${HERO.secondary}</a>
      </div>
      <p class="hero-note">${HERO.note}</p>
    </div>
    <div class="hero-band">
      <figure class="container lead-shot" data-reveal>
        ${screenshot(media, shot.name, shot.alt, {
          sizes: '(min-width: 1240px) 1180px, 94vw',
          eager: true,
        })}
        <figcaption>${shot.caption}</figcaption>
      </figure>
    </div>
  </section>`;
}

function overview(): Markup {
  const { together, roles, flow } = OVERVIEW;
  return html`<section
    class="band band-plain overview"
    id="overview"
    aria-labelledby="overview-title"
  >
    <div class="container">
      <div class="section-head" data-reveal>
        ${eyebrow(OVERVIEW.eyebrow)}
        <h2 id="overview-title">${OVERVIEW.title}</h2>
        <p class="lead">${OVERVIEW.lead}</p>
      </div>

      <div class="together" data-reveal>
        <h3 class="visually-hidden">${together.title}</h3>
        <div class="together-list">
          <p class="together-label">${together.fromLabel}</p>
          <ul class="points">
            ${together.from.map((item) => html`<li>${item}</li>`)}
          </ul>
        </div>
        <div class="together-list">
          <p class="together-label">${together.toLabel}</p>
          <ul class="points">
            ${together.to.map((item) => html`<li>${item}</li>`)}
          </ul>
        </div>
        <p class="notice">${together.boundary}</p>
      </div>

      <div class="subsection" data-reveal>
        <h3 class="subhead">${roles.title}</h3>
        ${ledger(roles.title, roles.columns, roles.items)}
        <p class="fine">${roles.also}</p>
      </div>

      <div class="subsection" data-reveal>
        <h3 class="subhead">${flow.title}</h3>
        <ol class="flow">
          ${flow.steps.map(
            (step, i) =>
              html`<li class="flow-step">
                <span class="flow-mark" aria-hidden="true">${i + 1}</span>
                <h4>${step.name}</h4>
                <p>${step.text}</p>
              </li>`,
          )}
        </ol>
      </div>
    </div>
  </section>`;
}

function feature(media: Media, item: Feature, index: number): Markup {
  return html`<article
    class="feature ${index % 2 === 1 ? 'feature-flip' : ''}"
    id="tour-${item.id}"
    data-reveal
  >
    <div class="feature-text">
      <p class="feature-kicker">
        <span class="feature-number" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
        ${item.kicker}
      </p>
      <h3>${item.title}</h3>
      <p>${unbroken(item.body, 'SHA-256')}</p>
      <ul class="points">
        ${item.points.map((point) => html`<li>${point}</li>`)}
      </ul>
    </div>
    <div class="feature-media">
      <figure class="feature-shot">
        ${screenshot(media, item.shot, item.alt, { sizes: '(min-width: 1000px) 680px, 94vw' })}
        <figcaption>${item.caption}</figcaption>
      </figure>
      ${
        item.more === undefined
          ? null
          : html`<div class="feature-more">
              ${item.more.map(
                (extra, at, all) =>
                  html`<figure class="feature-shot">
                    ${screenshot(media, extra.shot, extra.alt, {
                      // With an odd number the first takes the whole row (site.css).
                      sizes:
                        at === 0 && all.length % 2 === 1
                          ? '(min-width: 1000px) 680px, 94vw'
                          : '(min-width: 1000px) 330px, 46vw',
                    })}
                    <figcaption>${extra.caption}</figcaption>
                  </figure>`,
              )}
            </div>`
      }
    </div>
  </article>`;
}

const inProgress = (status: RoadmapStatus): boolean => status === 'In progress';

function tour(media: Media): Markup {
  const { roadmap } = TOUR;
  const features: readonly Feature[] = TOUR.features;
  return html`<section class="band band-surface tour" id="tour" aria-labelledby="tour-title">
    <div class="container">
      <div class="section-head" data-reveal>
        ${eyebrow(TOUR.eyebrow)}
        <h2 id="tour-title">${TOUR.title}</h2>
        <p class="lead">${TOUR.lead}</p>
        <nav class="tour-nav" aria-label="${TOUR.jumpLabel}">
          <ol>
            ${features.map(
              (item, i) =>
                html`<li>
                  <a href="#tour-${item.id}"
                    ><span aria-hidden="true">${String(i + 1).padStart(2, '0')}</span
                    >${item.short}</a
                  >
                </li>`,
            )}
          </ol>
        </nav>
      </div>
      <div class="features">${features.map((item, i) => feature(media, item, i))}</div>

      <div class="roadmap" data-reveal>
        <div class="roadmap-head">
          <h3 class="subhead">${roadmap.title}</h3>
          <p>${roadmap.lead}</p>
        </div>
        <ul class="roadmap-list">
          ${roadmap.items.map(
            (item) =>
              html`<li>
                <span class="status ${inProgress(item.status) ? 'status-progress' : ''}"
                  >${item.status}</span
                >
                <h4>${item.name}</h4>
                <p>${item.text}</p>
              </li>`,
          )}
        </ul>
      </div>
    </div>
  </section>`;
}

function controls(): Markup {
  return html`<section
    class="band band-deep controls"
    id="controls"
    aria-labelledby="controls-title"
  >
    <div class="container">
      <div class="section-head" data-reveal>
        ${eyebrow(CONTROLS.eyebrow)}
        <h2 id="controls-title">${CONTROLS.title}</h2>
        <p class="lead">${CONTROLS.lead}</p>
      </div>
      <ul class="control-grid">
        ${CONTROLS.items.map(
          (item) =>
            html`<li class="control" data-reveal>
              <span class="control-icon">${namedIcon(item.icon)}</span>
              <h3>${item.name}</h3>
              <p>${item.text}</p>
            </li>`,
        )}
      </ul>
      <p class="boundary" data-reveal>${CONTROLS.boundary}</p>
    </div>
  </section>`;
}

/**
 * One recording. `wide` gives it the full row with its text beside it: the first one, and the
 * last one when it would otherwise sit alone in a row of two (then mirrored, text first).
 */
function video(item: DemoVideo, wide: boolean, mirrored: boolean): Markup {
  const base = 'media/videos';
  return html`<article
    class="video ${wide ? 'video-featured' : ''} ${mirrored ? 'video-flip' : ''}"
    data-reveal
  >
    <div class="video-frame">
      <video
        controls
        playsinline
        preload="none"
        poster="${base}/${item.poster}"
        width="${item.width}"
        height="${item.height}"
        aria-label="Demo video: ${item.title}"
        data-video
      >
        <source src="${base}/${item.file}" type="video/webm" />
        <a href="${base}/${item.file}">Download the recording of ${item.title} (WebM)</a>
      </video>
    </div>
    <div class="video-text">
      <h3>${item.title}</h3>
      <p>${item.summary}</p>
      <p class="meta">
        ${lengthText(item.seconds)} · ${sizeText(item.bytes)} ·
        ${item.narrated === true ? VIDEOS.narratedMeta : VIDEOS.silentMeta}
      </p>
      <p class="video-unsupported" data-video-unsupported hidden>${VIDEOS.unsupported}</p>
      <details class="steps">
        <summary>${VIDEOS.stepsLabel}</summary>
        <ol>
          ${item.steps.map((step) => html`<li>${unbroken(step.text, 'SHA-256')}</li>`)}
        </ol>
      </details>
    </div>
  </article>`;
}

/**
 * What the lead says about sound: that a voice reads the captions when every recording has a
 * voice track, that there is none when no recording has one, and nothing when they differ (each
 * recording says which it is beside its length).
 */
function soundNote(items: readonly DemoVideo[]): string {
  if (items.length > 0 && items.every((item) => item.narrated === true)) return VIDEOS.narrated;
  if (items.every((item) => item.narrated !== true)) return VIDEOS.silent;
  return '';
}

function videos(media: Media): Markup {
  return html`<section class="band band-plain videos" id="videos" aria-labelledby="videos-title">
    <div class="container">
      <div class="section-head" data-reveal>
        ${eyebrow(VIDEOS.eyebrow)}
        <h2 id="videos-title">${VIDEOS.title}</h2>
        <p class="lead">${VIDEOS.lead} ${soundNote(media.videos)}</p>
      </div>
      <div class="video-grid">
        ${media.videos.map((item, i) => {
          // After the first, the recordings pair up; an odd one out closes the section at full width.
          const alone = i > 0 && i === media.videos.length - 1 && i % 2 === 1;
          return video(item, i === 0 || alone, alone);
        })}
      </div>
    </div>
  </section>`;
}

function brochure(item: Brochure): Markup {
  const base = 'media/brochures';
  return html`<article class="brochure" data-reveal>
    <a
      class="brochure-cover"
      href="${base}/${item.file}"
      aria-label="Open the brochure: ${item.title} (PDF)"
    >
      <img
        src="${base}/${item.cover}"
        width="612"
        height="792"
        alt="The cover page of the brochure ${item.title}"
        loading="lazy"
        decoding="async"
      />
    </a>
    <div class="brochure-text">
      <h3>${item.title}</h3>
      <p>${item.description}</p>
      <p class="meta">${item.pages} pages · PDF · ${sizeText(item.bytes)}</p>
      <a class="button button-quiet button-small" href="${base}/${item.file}" download
        >${icon('download', 18)}${BROCHURES.download}<span class="visually-hidden"
          >: ${item.title}</span
        ></a
      >
    </div>
  </article>`;
}

function brochures(media: Media): Markup {
  return html`<section
    class="band band-surface brochures"
    id="brochures"
    aria-labelledby="brochures-title"
  >
    <div class="container">
      <div class="section-head" data-reveal>
        ${eyebrow(BROCHURES.eyebrow)}
        <h2 id="brochures-title">${BROCHURES.title}</h2>
        <p class="lead">${BROCHURES.lead}</p>
      </div>
      <div class="brochure-grid">${media.brochures.map(brochure)}</div>
    </div>
  </section>`;
}

function demo(demoHref: string | null): Markup {
  return html`<section class="band band-plain demo" id="demo" aria-labelledby="demo-title">
    <div class="container demo-inner" data-reveal>
      <div class="demo-text">
        ${eyebrow(DEMO.eyebrow)}
        <h2 id="demo-title">${DEMO.title}</h2>
        <p class="lead">${DEMO.lead}</p>
        ${
          demoHref === null
            ? html`<p class="fine">${DEMO.unlinked}</p>`
            : demoLink(demoHref, DEMO.action, 'button', true)
        }
      </div>
      <div class="demo-card">
        <ul class="ticks">
          ${DEMO.points.map((point) => html`<li>${icon('check', 18)}<span>${point}</span></li>`)}
        </ul>
        <p class="fine">${DEMO.note}</p>
      </div>
    </div>
  </section>`;
}

function footer(): Markup {
  return html`<footer class="site-footer">
    <div class="container site-footer-inner">
      <p class="wordmark wordmark-footer">${mark()}<span>${SITE.name}</span></p>
      <p class="footer-notice">${SITE.footer}</p>
    </div>
  </footer>`;
}

/** The lightbox a screenshot opens in. Filled by src/main.ts; without script the link opens the image itself. */
function lightbox(): Markup {
  return html`<dialog class="lightbox" data-lightbox-dialog aria-label="Screenshot, enlarged">
    <form method="dialog">
      <button class="icon-button lightbox-close" type="submit">
        <span class="visually-hidden">Close the screenshot</span>${icon('close', 22)}
      </button>
    </form>
    <img alt="" data-lightbox-image />
  </dialog>`;
}

export function renderPage(media: Media, options: PageOptions = {}): string {
  const demoHref = options.demoHref === undefined ? SITE.demoHref : options.demoHref;
  return html`<a class="skip-link" href="#main">Skip to the content</a>
    ${header(demoHref)}
    <main id="main">
      ${hero(media, demoHref)} ${overview()} ${tour(media)} ${controls()} ${videos(media)}
      ${brochures(media)} ${demo(demoHref)}
    </main>
    ${footer()} ${lightbox()}`.value;
}
