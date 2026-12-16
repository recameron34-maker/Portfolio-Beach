import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import brand from '../../../../config/brand.json';

/** The web app's src folder, whether the tests run from the repository root or from apps/web. */
const SRC = [resolve('apps/web/src'), resolve('src')].find((dir) =>
  existsSync(join(dir, 'styles.css')),
);
if (SRC === undefined)
  throw new Error('the web source folder was not found from the working directory');
const FONTS = join(SRC, 'app', 'fonts');
const FONTS_CSS = readFileSync(join(SRC, 'app', 'fonts.css'), 'utf8');

/** Every stylesheet of the app, by its path under src. */
function stylesheets(dir: string = SRC ?? ''): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return stylesheets(path);
    return name.endsWith('.css') ? [path] : [];
  });
}

/** A stylesheet without its comments, so a rule named in a comment is not read as a rule. */
function rules(path: string): string {
  return readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
}

function sha256(file: string): string {
  return createHash('sha256')
    .update(readFileSync(join(FONTS, file)))
    .digest('hex');
}

/** The @font-face blocks of fonts.css that declare one family. */
function faces(family: string): string[] {
  return [...rules(join(SRC ?? '', 'app', 'fonts.css')).matchAll(/@font-face\s*\{([^}]*)\}/g)]
    .map((m) => m[1] ?? '')
    .filter((body) => body.includes(`font-family: '${family}'`));
}

describe('the display face (decision 0036)', () => {
  const display = brand.fonts.display[0] ?? '';

  it('is the first family of the display stack, with a serif behind it and not the sans', () => {
    expect(display).toBe('Cormorant Garamond');
    expect(brand.fonts.display.at(-1)).toBe('serif');
    expect(brand.fonts.display).not.toContain(brand.fonts.ui[0]);
  });

  it('is bundled as the two files of the recorded package, byte for byte, with its licence', () => {
    // @fontsource/cormorant-garamond 5.3.0: its Latin and Latin Extended files of weight 600 and
    // its licence. A file from another version, or a file that was changed, fails here.
    const recorded: Record<string, [bytes: number, sha256: string]> = {
      'CormorantGaramond-SemiBold-Latin.woff2': [
        23396,
        'ae062b6d5ae308e7edf61b28b07b9984bbb6e961b1f34d9b2c2f4389c33f21ea',
      ],
      'CormorantGaramond-SemiBold-LatinExt.woff2': [
        20304,
        '4993f7f4feb5e31d94f54e3b11428337a06f0c8c8d9ffef331aabd7e6a81b4c8',
      ],
      'LICENSE-CormorantGaramond.txt': [
        4504,
        '732f37009943e7f4378cf37113c9bcc4716af002a8583511aa91ed5d37683e73',
      ],
    };
    for (const [file, [bytes, hash]] of Object.entries(recorded)) {
      expect(statSync(join(FONTS, file)).size, file).toBe(bytes);
      expect(sha256(file), file).toBe(hash);
    }
    // The folder holds no other file of the face: one weight, two ranges.
    expect(
      readdirSync(FONTS)
        .filter((name) => name.startsWith('CormorantGaramond'))
        .sort(),
    ).toEqual([
      'CormorantGaramond-SemiBold-Latin.woff2',
      'CormorantGaramond-SemiBold-LatinExt.woff2',
    ]);
  });

  it('keeps its name under a licence that reserves none', () => {
    const licence = readFileSync(join(FONTS, 'LICENSE-CormorantGaramond.txt'), 'utf8');
    expect(licence).toContain('Copyright 2015 The Cormorant Project Authors');
    expect(licence).toContain('SIL OPEN FONT LICENSE Version 1.1');
    // The licence defines the term; the copyright line, where a name would be reserved, names none.
    expect(licence.split('\n')[0]).not.toMatch(/Reserved Font Name/i);
  });

  it('is declared in weight 600 only, each file with its range, swapped in, with no local source', () => {
    const declared = faces(display);
    expect(declared).toHaveLength(2);
    const files = declared.map((body) => /url\('\.\/fonts\/([^']+)'\)/.exec(body)?.[1]);
    expect(files).toEqual([
      'CormorantGaramond-SemiBold-Latin.woff2',
      'CormorantGaramond-SemiBold-LatinExt.woff2',
    ]);
    for (const body of declared) {
      expect(body).toMatch(/font-weight:\s*600;/);
      expect(body).toMatch(/font-style:\s*normal;/);
      expect(body).toMatch(/font-display:\s*swap;/);
      expect(body).toMatch(/unicode-range:/);
      expect(body).not.toMatch(/local\(/);
    }
    // The basic Latin letters and digits are in the first file, the extended letters in the second.
    expect(declared[0]).toMatch(/unicode-range:\s*U\+0000-00FF,/);
    expect(declared[1]).toMatch(/unicode-range:\s*U\+0100-02BA,/);
  });

  it('is named by no stylesheet but fonts.css, which every other reads through the tokens', () => {
    expect(FONTS_CSS).toContain(`font-family: '${display}'`);
    const others = stylesheets().filter((path) => !path.endsWith(join('app', 'fonts.css')));
    expect(others.length).toBeGreaterThan(10);
    for (const path of others) {
      const css = rules(path);
      expect(css, relative(SRC ?? '', path)).not.toMatch(
        /Cormorant|Georgia|(?<!sans-)\bserif\b|IBM Plex/,
      );
      for (const [, value] of css.matchAll(/font-family\s*:\s*([^;]+);/g))
        expect(value?.trim(), relative(SRC ?? '', path)).toMatch(
          /^(var\(--pb-font-(ui|display|mono)\)|inherit)$/,
        );
    }
  });

  it('is set in two places only: the name beside the stamp and the greeting under the postcard', () => {
    // Decision 0026 took a serif title off every page, because the app read as generated. The
    // face came back for the brand's own words and nothing else: no page title, no section
    // title, no dialog, no figure, no table, no label and no button reads the display stack.
    const set: string[] = [];
    for (const path of stylesheets()) {
      for (const [, selector, body] of rules(path).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (!(body ?? '').includes('--pb-font-display')) continue;
        expect(body, selector).toMatch(/font-family:\s*var\(--pb-font-display\);/);
        set.push((selector ?? '').trim());
        // One weight, and lining figures: the face's own figures are old-style, where a 1 reads
        // as a capital I. No capitals and no tracking: at most a slight tightening.
        expect(body, selector).toMatch(/font-weight:\s*600;/);
        expect(body, selector).toMatch(/font-variant-numeric:\s*lining-nums;/);
        expect(body, selector).not.toMatch(/text-transform/);
        const spacing = /letter-spacing:\s*([^;]+);/.exec(body ?? '')?.[1]?.trim() ?? '0';
        expect(['0', '-0.005em'], selector).toContain(spacing);
      }
    }
    expect(set.sort()).toEqual(['.pb-signin-postcard-caption', '.pb-wordmark-name']);
  });

  it('sets the name at 19/24 with no letter spacing, and the greeting at 22/28', () => {
    const styles = rules(join(SRC ?? '', 'styles.css'));
    const root = /:root\s*\{([^}]*)\}/.exec(styles)?.[1] ?? '';
    const value = (name: string): string | undefined =>
      new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(root)?.[1]?.trim();
    expect([value('--pb-text-name'), value('--pb-text-name-lh')]).toEqual(['19px', '24px']);
    expect([value('--pb-text-greeting'), value('--pb-text-greeting-lh')]).toEqual(['22px', '28px']);
    const body = (selector: string): string =>
      new RegExp(`(?:^|\\})\\s*\\${selector}\\s*\\{([^}]*)\\}`).exec(styles)?.[1] ?? '';
    const name = body('.pb-wordmark-name');
    expect(name).toMatch(/font-size:\s*var\(--pb-text-name\);/);
    expect(name).toMatch(/line-height:\s*var\(--pb-text-name-lh\);/);
    expect(name).toMatch(/letter-spacing:\s*0;/);
    const greeting = body('.pb-signin-postcard-caption');
    expect(greeting).toMatch(/font-size:\s*var\(--pb-text-greeting\);/);
    expect(greeting).toMatch(/line-height:\s*var\(--pb-text-greeting-lh\);/);
    expect(greeting).toMatch(/letter-spacing:\s*-0\.005em;/);
  });
});
