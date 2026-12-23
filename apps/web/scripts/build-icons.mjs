// Draws the icons a phone shows when somebody keeps the portal on its home screen: the standard
// stamp (src/components/marks/stamp-standard.svg) on the brand's ground, at the sizes that
// public/app.webmanifest and index.html name. The files are committed; run this again when the
// stamp or the ground changes.
//   node scripts/build-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const at = (path) => new URL(path, import.meta.url);
const stamp = readFileSync(at('../src/components/marks/stamp-standard.svg'), 'utf8');
const ground = JSON.parse(readFileSync(at('../../../config/brand.json'), 'utf8')).colors.ui.bg;

/** How much of the icon the stamp takes. A phone may cut a maskable one to a circle of 80%. */
const ICONS = [
  { file: 'icon-180.png', size: 180, share: 0.86 },
  { file: 'icon-192.png', size: 192, share: 0.94 },
  { file: 'icon-512.png', size: 512, share: 0.94 },
  { file: 'icon-maskable-512.png', size: 512, share: 0.7 },
];

const browser = await chromium.launch(
  process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
);
try {
  const page = await browser.newPage();
  for (const { file, size, share } of ICONS) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<style>html,body{height:100%;margin:0}body{display:grid;place-items:center;background:${ground}}` +
        `svg{width:${String(share * 100)}%;height:${String(share * 100)}%}</style>${stamp}`,
    );
    writeFileSync(at(`../public/${file}`), await page.screenshot({ type: 'png' }));
    process.stdout.write(`icons: ${file}, ${String(size)} px\n`);
  }
} finally {
  await browser.close();
}
