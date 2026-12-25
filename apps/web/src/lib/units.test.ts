import { existsSync, globSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createTheme } from '../app/theme.js';
import { inPx, inRem, scaled, scaledSheet } from './units.js';

const src = [resolve('apps/web/src'), resolve('src')].find((dir) =>
  existsSync(join(dir, 'styles.css')),
);
const styles = readFileSync(join(src ?? '', 'styles.css'), 'utf8');
/** What a length in rem measures at the standard text size, in a browser left as it came. */
const shown = (value: string): number => Number(/^([\d.]+)rem$/.exec(value)?.[1]) * 16;

describe('sizes follow the reader (decision 0045)', () => {
  it('shows the design a little larger than it is drawn: a body of 13px at 15', () => {
    expect(inRem(13)).toBe('0.9375rem');
    expect(shown(inRem(12))).toBeCloseTo(13.85, 1);
    expect(shown(inRem(224))).toBeCloseTo(258.5, 1);
  });

  it('turns every length of a value from 4px up, and leaves lines, shares and names alone', () => {
    expect(scaled('13px')).toBe('0.9375rem');
    expect(scaled('0 -8px 4px')).toBe(`0 -${inRem(8)} ${inRem(4)}`);
    expect(scaled('minmax(min(100%, 440px), 1fr)')).toBe(`minmax(min(100%, ${inRem(440)}), 1fr)`);
    expect(scaled('calc(100vw - var(--pb-space-6) * 2)')).toBe(
      'calc(100vw - var(--pb-space-6) * 2)',
    );
    for (const kept of ['1px solid var(--pb-border)', '2px', '3.5px', '0', '50%', '1.4em'])
      expect(scaled(kept)).toBe(kept);
    // Words inside a drawing: the drawing is made larger as a whole (components/charts/useWidth.ts).
    expect(scaled('calc(11 * 1px)')).toBe('calc(11 * 1px)');
  });

  it('reads a length without its nought, and takes no digits out of another one', () => {
    expect(scaled('.5px')).toBe('.5px');
    expect(scaled('0 -.5px 12.5px')).toBe(`0 -.5px ${inRem(12.5)}`);
    expect(scaled('-8px')).toBe(`-${inRem(8)}`);
  });

  it('leaves what a finger needs as it is: a hand does not grow with the words', () => {
    expect(scaled('44px')).toBe('44px');
    expect(scaled('43px')).toBe(inRem(43));
  });

  it('takes a whole stylesheet, and leaves the width of a screen as it is', () => {
    expect(
      scaledSheet(
        '@media (max-width: 760px) {\n  a {\n    font: 13px/20px x;\n    top: -1px;\n  }\n}',
      ),
    ).toBe(
      '@media (max-width: 760px) {\n  a {\n    font: 0.9375rem/1.4423rem x;\n    top: -1px;\n  }\n}',
    );
  });

  it('gives a script the px of a length it reads from the styles', () => {
    document.documentElement.style.fontSize = '16px';
    expect(inPx(inRem(150))).toBeCloseTo(173.1, 1);
    document.documentElement.style.fontSize = '20.8px';
    expect(inPx(' 10rem')).toBeCloseTo(208, 5);
    expect(inPx('150px')).toBe(150);
    expect(inPx('')).toBeNaN();
  });

  it('is settled after one pass, so the build may ask twice', () => {
    const once = scaled('0 12px 32px -12px rgba(1, 2, 3, 0.4), 0 2px 6px red');
    expect(scaled(once)).toBe(once);
  });

  it('shows no words smaller than 12.5px, labels at 13.8 and what is read at 15', () => {
    const size = (name: string): number =>
      shown(scaled(new RegExp(`--pb-text-${name}: ([^;]+);`).exec(styles)?.[1] ?? ''));
    expect(size('xs')).toBeGreaterThan(12.5);
    expect(size('sm')).toBeGreaterThan(13.8);
    expect(size('md')).toBeCloseTo(15, 5);
    expect(size('prose')).toBeGreaterThan(16);
    for (const file of globSync('**/*.css', { cwd: src ?? '' }))
      for (const [, value] of readFileSync(join(src ?? '', file), 'utf8').matchAll(
        /[^-]font-size: ([^;]+);/g,
      ))
        expect(value, file).toMatch(
          /^(?:var\(--pb-(?:text|drawn)-[a-z]+\)|inherit|calc\(100%|max\(calc\(16 \* 1px\), var\()/,
        );
  });

  it("gives the kit's own words the same measure", () => {
    const theme = createTheme();
    for (const [slot, value] of Object.entries(theme))
      if (/^(?:fontSize|lineHeight|spacing)/.test(slot) && value !== '0')
        expect(String(value), slot).toMatch(/^(?:[\d.]+rem|[1-3]px)$/);
    expect(shown(theme.fontSizeBase300)).toBeCloseTo(15, 5);
    expect(shown(theme.fontSizeBase200)).toBeGreaterThan(13.8);
    expect(shown(theme.fontSizeBase100)).toBeGreaterThan(12.5);
  });
});
