// Renders the brochures: the HTML templates in brochures/ become Letter-size PDFs with Playwright's
// page.pdf() (print backgrounds on), in the site's style and with the screenshots the capture
// script took. Each brochure also gets a cover thumbnail and an entry in the manifest with its
// page count. Output: media/brochures/, which is committed (the host's build cannot run a browser).
//
//   node scripts/make-brochures.mjs [--pages <dir>] [--ui-font <family>]
//
// With --ui-font it only checks: it renders, measures and reports as usual, and writes nothing
// into media/brochures (the sheets as PNGs still go to --pages when that is given).
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchChromium } from './lib/browser.mjs';
import { MEDIA_DIR, SITE_DIR } from './lib/preview.mjs';
import { stampInline, standardStampInline } from './lib/stamp.mjs';
import { lightTokensCss } from './lib/tokens.mjs';

const OUT = join(MEDIA_DIR, 'brochures');
const TEMPLATES = join(SITE_DIR, 'brochures');
/** Letter at 96 CSS pixels to the inch. */
const PAGE = { width: 816, height: 1056 };
const COVER_SCALE = 1.5;
const log = (line) => process.stdout.write(`${line}\n`);
/** --pages <dir> also writes every sheet as a PNG, to look at a layout without opening the PDF. */
const pagesAt = process.argv.indexOf('--pages');
const pagesDir = pagesAt === -1 ? null : (process.argv[pagesAt + 1] ?? null);
/**
 * --ui-font <family> renders with another font in place of the bundled face, to see that every
 * sheet would still fit in a wider one. What it renders is not the brochure, so nothing of it is
 * written to the media folder, whether the sheets fit or not.
 */
const fontAt = process.argv.indexOf('--ui-font');
const uiFont = fontAt === -1 ? null : (process.argv[fontAt + 1] ?? null);
const write = uiFont === null;

/** The brochures, in the order the site lists them. `pages` is what each template must render to. */
const BROCHURES = [
  {
    name: 'product-overview',
    template: 'product-overview.html',
    file: 'portfolio-beach-product-overview.pdf',
    title: 'Product overview',
    description:
      'What Portfolio Beach is, who uses it, how the work flows and the areas built today, with the roadmap.',
    pages: 3,
  },
  {
    name: 'controls-and-security',
    template: 'controls-and-security.html',
    file: 'portfolio-beach-controls-and-security.pdf',
    title: 'Controls and security',
    description:
      'What the prototype enforces: roles and walls, the preparer never approves, the valuation lock, wire controls and human review of AI output.',
    pages: 2,
  },
  {
    name: 'analytics-and-monitoring',
    template: 'analytics-and-monitoring.html',
    file: 'portfolio-beach-analytics-and-monitoring.pdf',
    title: 'Analytics and monitoring',
    description:
      'The monitoring board, each deal quarter by quarter, the watchlist and the analytics tabs, with a page on value creation and entry metrics.',
    pages: 3,
  },
];

if (!existsSync(join(MEDIA_DIR, 'screens', 'manifest.json')))
  throw new Error(
    'the screenshots are not captured: media/screens/manifest.json is missing. Run "node scripts/capture-screens.mjs" first.',
  );

/** The pages of a PDF, counted from its page objects. */
function pageCount(pdf) {
  return (pdf.toString('latin1').match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;
}

const browser = await launchChromium();
const context = await browser.newContext({
  viewport: PAGE,
  deviceScaleFactor: COVER_SCALE,
  colorScheme: 'light',
});
const page = await context.newPage();
const tokens = lightTokensCss();
if (write) {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
}

const manifest = { brochures: [] };
let failed = false;
for (const brochure of BROCHURES) {
  const missing = [];
  page.removeAllListeners('requestfailed');
  page.on('requestfailed', (request) => missing.push(request.url()));
  await page.goto(pathToFileURL(join(TEMPLATES, brochure.template)).href);
  await page.addStyleTag({ content: tokens });
  // The product's mark before each name: the stamp the site shows (scripts/lib/stamp.mjs), each
  // with an id of its own in the document, and on the cover its standard drawing, with "pb" (the
  // file the web project holds to the Stamp component). brochure.css sets their sizes on paper:
  // 16 points drawn at a running head, 48 on the cover.
  const names = await page.locator('.wordmark').count();
  if (names === 0) throw new Error(`${brochure.template}: no .wordmark to set the stamp beside`);
  const onCover = await page.locator('.cover-head .wordmark').count();
  if (onCover !== 1)
    throw new Error(
      `${brochure.template}: ${onCover} names on the cover, where one takes the stamp`,
    );
  await page.evaluate(
    ({ stamps, cover }) => {
      const parser = new globalThis.DOMParser();
      globalThis.document.querySelectorAll('.wordmark').forEach((name, i) => {
        const svg = name.closest('.cover-head') === null ? stamps[i] : cover;
        const drawn = parser.parseFromString(svg, 'image/svg+xml').documentElement;
        name.prepend(globalThis.document.importNode(drawn, true));
      });
    },
    {
      stamps: Array.from({ length: names }, (_, i) => stampInline(16, `brochure-${i + 1}`)),
      cover: standardStampInline(64, 'brochure-cover'),
    },
  );
  if (uiFont !== null)
    await page.addStyleTag({
      content: `:root{--pb-font-ui:"${uiFont.replace(/["\\;{}]/g, '')}", sans-serif}`,
    });
  await page.evaluate(async () => {
    await globalThis.document.fonts.ready;
    await Promise.all(
      [...globalThis.document.images].map((image) =>
        image.complete ? null : new Promise((done) => image.addEventListener('load', done)),
      ),
    );
  });
  const broken = await page.evaluate(() =>
    [...globalThis.document.images].filter((i) => i.naturalWidth === 0).map((i) => i.src),
  );
  if (missing.length + broken.length > 0)
    throw new Error(`${brochure.template}: missing files: ${[...missing, ...broken].join(', ')}`);

  // A sheet whose content runs past its bottom edge would be cut off in print: fail instead.
  // `spare` is the room left above each sheet's footer, in CSS pixels.
  const spare = await page.evaluate(() =>
    [...globalThis.document.querySelectorAll('.page')].map((sheet) => {
      const foot = sheet.querySelector('.page-foot')?.getBoundingClientRect().top ?? Infinity;
      const lowest = Math.max(
        ...[...sheet.children]
          .filter((el) => !el.classList.contains('page-foot'))
          .map((el) => el.getBoundingClientRect().bottom),
      );
      return Math.round(foot - lowest);
    }),
  );
  const overflow = spare
    .map((room, i) => (room < 4 ? `page ${i + 1} overruns its footer by ${4 - room}px` : null))
    .filter((problem) => problem !== null);

  if (pagesDir !== null) {
    mkdirSync(pagesDir, { recursive: true });
    const sheets = page.locator('.page');
    for (let i = 0; i < (await sheets.count()); i += 1)
      await sheets.nth(i).screenshot({ path: join(pagesDir, `${brochure.name}-${i + 1}.png`) });
  }
  const cover = await page.locator('.page').first().screenshot({ type: 'png' });
  const coverWebp = await page.evaluate(async (source) => {
    const blob = await (await globalThis.fetch(`data:image/png;base64,${source}`)).blob();
    const bitmap = await globalThis.createImageBitmap(blob);
    const canvas = new globalThis.OffscreenCanvas(bitmap.width, bitmap.height);
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    const out = await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 });
    const bytes = new Uint8Array(await out.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000)
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return globalThis.btoa(binary);
  }, cover.toString('base64'));
  if (write) writeFileSync(join(OUT, `${brochure.name}.webp`), Buffer.from(coverWebp, 'base64'));

  await page.emulateMedia({ media: 'print' });
  const pdf = await page.pdf({
    format: 'Letter',
    printBackground: true,
    preferCSSPageSize: true,
    margin: { top: '0', right: '0', bottom: '0', left: '0' },
  });
  await page.emulateMedia({ media: 'screen' });
  if (write) writeFileSync(join(OUT, brochure.file), pdf);
  const pages = pageCount(pdf);
  const bytes = pdf.length;
  manifest.brochures.push({
    name: brochure.name,
    title: brochure.title,
    description: brochure.description,
    file: brochure.file,
    cover: `${brochure.name}.webp`,
    pages,
    bytes,
  });
  log(
    `${brochure.file}: ${pages} pages, ${(bytes / 1024 / 1024).toFixed(1)} MB (room left on each sheet: ${spare.join(', ')} px)`,
  );
  if (pages !== brochure.pages) {
    log(`FAIL ${brochure.template}: rendered ${pages} pages, expected ${brochure.pages}`);
    failed = true;
  }
  for (const problem of overflow) {
    log(`FAIL ${brochure.template}: ${problem}`);
    failed = true;
  }
}
if (write) writeFileSync(join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
await browser.close();
log(
  write
    ? `make-brochures: ${manifest.brochures.length} brochures in ${OUT}`
    : `make-brochures: ${manifest.brochures.length} brochures checked in "${uiFont}"; nothing written to ${OUT}`,
);
process.exit(failed ? 1 : 0);
