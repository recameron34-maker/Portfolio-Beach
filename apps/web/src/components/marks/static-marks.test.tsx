import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { generateDataset } from '@pb/synthetic';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { formatDate } from '../../lib/format.js';
import { MARK } from './palette.js';
import { Postmark } from './Postmark.js';
import { Stamp } from './Stamp.js';

/**
 * Two marks as static files (decision 0036, the covers): the stamp's standard drawing, with "pb",
 * and a postmark. The recordings' cover and the brochures' covers set them, and the website's
 * scripts cannot render a component (decision 0030, its second option), so each was rendered once
 * from its component into the SVG file beside it. This test renders each again the same way and
 * compares, as tab-icon.test.tsx does for the small stamp, so a file cannot drift from its
 * component. When a component changes, or the synthetic data's own as-of date (the date the
 * preview's dataset takes, PREVIEW_AS_OF below), the test fails and prints the new file: save it
 * in place of the old one, then make the covers again.
 */

/** This folder, whether the tests run from the repository root or from apps/web. */
const HERE = [resolve('apps/web/src/components/marks'), resolve('src/components/marks')].find(
  (dir) => existsSync(join(dir, 'Stamp.tsx')),
);

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * The as-of date of the data the recordings show, made as the preview makes its dataset: the small
 * synthetic profile with seed 42 and no date of its own (apps/web/scripts/build-preview.mjs), whose
 * as-of date the preview's pages, its rules and the recordings read. This is a copy of that call,
 * so a change there passes here; the recordings catch it, since they compare this file's date
 * with the preview's as it is built and stop when the two differ (checkPostmarkDate in
 * apps/site/scripts/lib/stamp.mjs).
 */
const PREVIEW_AS_OF = generateDataset({ profile: 'small', seed: 42 }).asOf;

interface StaticMark {
  /** The file beside this test. */
  file: string;
  /** Fixed, readable names for the ids the component takes from useId, in the order they appear. */
  ids: readonly string[];
  /** The mark as React renders it. */
  render: () => string;
}

const MARKS: readonly StaticMark[] = [
  {
    file: 'stamp-standard.svg',
    ids: ['pb-mark-perforations'],
    render: () => renderToStaticMarkup(<Stamp size={64} drawing="standard" />),
  },
  {
    // Fresh on its own date, so its cancellation lines are whole and a cover can draw them.
    file: 'postmark.svg',
    ids: ['pb-postmark-ring'],
    render: () =>
      renderToStaticMarkup(
        <Postmark
          asOf={PREVIEW_AS_OF}
          today={PREVIEW_AS_OF}
          label={`Data as of ${formatDate(PREVIEW_AS_OF)}.`}
          width={164}
          ink={MARK.ink}
        />,
      ),
  },
];

/** A mark as an SVG document of its own: its ids fixed, the namespace added, one closing newline. */
function asDocument(mark: StaticMark): string {
  let svg = mark.render();
  const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map(([, id = '']) => id);
  if (ids.length !== mark.ids.length)
    throw new Error(
      `${mark.file}: the mark has ${ids.length} ids and the file names ${mark.ids.length}`,
    );
  ids.forEach((id, i) => {
    svg = svg.replaceAll(id, mark.ids[i] ?? id);
  });
  if (!svg.startsWith('<svg '))
    throw new Error(`${mark.file}: the mark no longer starts with its svg element`);
  return `${svg.replace('<svg ', `<svg xmlns="${SVG_NS}" `)}\n`;
}

/** The committed file, or an empty string when it is missing, so the first run prints it too. */
function committed(file: string): string {
  if (HERE === undefined)
    throw new Error('the marks folder was not found from the working directory');
  const path = join(HERE, file);
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
}

/** The committed file, parsed. */
function parsed(file: string): Document {
  return new DOMParser().parseFromString(committed(file), 'image/svg+xml');
}

describe('the marks as static files', () => {
  it.each(MARKS.map((mark) => [mark.file, mark] as const))(
    '%s is the mark as its component draws it, made the same way again',
    (file, mark) => {
      const expected = asDocument(mark);
      expect(
        committed(file),
        `${file} is not the mark as it is drawn now; save this as the file:\n${expected}`,
      ).toBe(expected);
    },
  );

  it.each(MARKS.map((mark) => [mark.file, mark] as const))(
    '%s parses as an SVG document whose every reference resolves inside it',
    (file, mark) => {
      const doc = parsed(file);
      expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
      const root = doc.documentElement;
      expect([root.localName, root.namespaceURI, root.getAttribute('class')]).toEqual([
        'svg',
        SVG_NS,
        'pb-mark',
      ]);
      const refs = [...doc.querySelectorAll('[mask], [href]')].map(
        (el) =>
          /^(?:url\()?#([^)]+)\)?$/.exec(
            el.getAttribute('mask') ?? el.getAttribute('href') ?? '',
          )?.[1],
      );
      expect(refs).toEqual(mark.ids);
      for (const id of mark.ids) expect(doc.getElementById(id), id).not.toBeNull();
    },
  );

  it('holds the stamp\'s standard drawing: the "pb" outline, the horizon and three water lines, at 64px', () => {
    const root = parsed('stamp-standard.svg').documentElement;
    expect([root.getAttribute('width'), root.getAttribute('viewBox')]).toEqual(['64', '0 0 64 64']);
    expect(root.getAttribute('aria-hidden')).toBe('true');
    expect(root.querySelector('path[transform="translate(15.2 20.6)"]')).not.toBeNull();
    expect(root.querySelectorAll('path[stroke-linecap="round"]')).toHaveLength(3);
  });

  it("dates the postmark with the preview's as-of date, fresh, so its six lines are whole", () => {
    const root = parsed('postmark.svg').documentElement;
    expect([root.getAttribute('width'), root.getAttribute('height')]).toEqual(['164', '72']);
    const [year, , day] = PREVIEW_AS_OF.split('-');
    const month3 = new Date(`${PREVIEW_AS_OF}T12:00:00Z`)
      .toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })
      .toUpperCase();
    const texts = [...root.querySelectorAll('text')].map((t) => t.textContent);
    expect(texts.slice(1)).toEqual([`${Number(day)} ${month3}`, year]);
    expect(root.getAttribute('aria-label')).toBe(`Data as of ${formatDate(PREVIEW_AS_OF)}.`);
    const lines = root.querySelectorAll('.pb-postmark-line');
    expect(lines).toHaveLength(6);
    for (const line of lines) expect(line.getAttribute('stroke-dasharray')).toBeNull();
  });
});
