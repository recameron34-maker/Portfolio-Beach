import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * What a phone needs to keep the portal on its home screen (decision 0041 D32): the page names a
 * manifest and an icon, the manifest names its icons, and each is there at the size it says. The
 * files are read as they are served: public/ is copied beside index.html by the build.
 */

const WEB = [resolve('apps/web'), resolve('.')].find((dir) => existsSync(join(dir, 'index.html')))!;
const served = (name: string): string => join(WEB, 'public', name);

/** The width and height a PNG says it has, from its first chunk. */
function sizeOf(name: string): string {
  const bytes = readFileSync(served(name));
  expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG');
  return `${String(bytes.readUInt32BE(16))}x${String(bytes.readUInt32BE(20))}`;
}

const page = new DOMParser().parseFromString(
  readFileSync(join(WEB, 'index.html'), 'utf8'),
  'text/html',
);
const named = (rel: string): string => {
  const href = page.querySelector(`link[rel="${rel}"]`)?.getAttribute('href') ?? '';
  expect(href.startsWith('/'), rel).toBe(true);
  return href.slice(1);
};

interface Manifest {
  start_url: string;
  scope: string;
  icons: { src: string; sizes: string; purpose?: string }[];
}

describe('the portal on a home screen', () => {
  const manifest = JSON.parse(readFileSync(served(named('manifest')), 'utf8')) as Manifest;

  it('has icons at the sizes the manifest says, one of them to be cut to a shape', () => {
    for (const { src, sizes } of manifest.icons) expect(sizeOf(src), src).toBe(sizes);
    expect(manifest.icons.map(({ sizes }) => sizes)).toEqual(
      expect.arrayContaining(['192x192', '512x512']),
    );
    expect(manifest.icons.some(({ purpose }) => purpose === 'maskable')).toBe(true);
    expect(sizeOf(named('apple-touch-icon'))).toBe('180x180');
  });

  it('opens where the portal is, wherever that is: under the private area as at the top of a site', () => {
    expect([manifest.start_url, manifest.scope]).toEqual(['./', './']);
  });

  it('is asked for with the sign-in, because the private area answers nobody without one', () => {
    expect(page.querySelector('link[rel="manifest"]')?.getAttribute('crossorigin')).toBe(
      'use-credentials',
    );
  });

  it('has the colour of the page behind it, as the brand says it', () => {
    const { bg } = (
      JSON.parse(readFileSync(join(WEB, '../../config/brand.json'), 'utf8')) as {
        colors: { ui: { bg: string } };
      }
    ).colors.ui;
    expect(page.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(bg);
    expect(manifest).toMatchObject({ background_color: bg, theme_color: bg });
  });

  it('marks what the demo leaves out', () => {
    expect(
      [...page.querySelectorAll('[data-keep]')].map(
        (el) => el.getAttribute('rel') ?? el.getAttribute('name'),
      ),
    ).toEqual(['manifest', 'apple-touch-icon', 'theme-color']);
  });
});
